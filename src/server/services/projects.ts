import { isUuid } from "@/server/validation/uuid";
import { and, asc, desc, eq, getTableColumns, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { attachments } from "@/server/db/schema/attachments";
import { user } from "@/server/db/schema/auth";
import {
  projectExpenses,
  projects,
  tasks,
  type ProjectPriority,
  type ProjectStatus,
  type TaskStatus,
} from "@/server/db/schema/projects";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import { roomChanges, roomProjects, rooms } from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import { resolveUserNames, writeAudit } from "./audit";
import { loadRecordForActor } from "./recordAccess";
import { getEffectiveRole, roleAtLeast } from "./authorization";
import { assertScopes } from "@/server/auth/scopes";
import { resolveReadableProperties } from "./properties";

export type Project = typeof projects.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type ProjectExpense = typeof projectExpenses.$inferSelect;

export interface ProjectSummary {
  budgetCents: number;
  actualCents: number;
  remainingCents: number;
  percentUsed: number;
  overBudget: boolean;
}

export type ProjectView = Omit<Project, "budgetCents"> &
  ProjectSummary & {
    propertyName: string | null;
    propertySlug: string | null;
    currency: string | null;
    roomNames: string[];
  };

export interface ListProjectsQuery {
  status?: ProjectStatus | string | null;
  priority?: ProjectPriority | string | null;
  search?: string | null;
  includeArchived?: boolean;
  /** Optional narrower place filter (authorized multi-property wrappers). */
  propertyId?: string;
  /** Optional room filter joined through room_projects / room_changes. */
  roomId?: string | null;
}

export interface CreateProjectInput {
  name: string;
  description?: string | null;
  status?: ProjectStatus | string;
  priority?: ProjectPriority | string;
  budgetCents?: number | null;
  startDate?: Date | string | null;
  targetDate?: Date | string | null;
  tags?: string[] | null;
  externalId?: string | null;
}

export type UpdateProjectInput = Partial<CreateProjectInput>;

export interface CreateTaskInput {
  title: string;
  description?: string | null;
  status?: TaskStatus | string;
  assigneeId?: string | null;
  dueDate?: Date | string | null;
  estimatedCostCents?: number | null;
  sortOrder?: number;
}

export type UpdateTaskInput = Partial<CreateTaskInput>;

export interface CreateExpenseInput {
  description: string;
  amountCents: number;
  incurredOn: Date | string;
  category?: string | null;
  taskId?: string | null;
  attachmentId?: string | null;
}

const PROJECT_STATUSES: readonly ProjectStatus[] = [
  "planned",
  "active",
  "on_hold",
  "completed",
  "cancelled",
];
const PROJECT_PRIORITIES: readonly ProjectPriority[] = ["low", "medium", "high", "urgent"];
const TASK_STATUSES: readonly TaskStatus[] = ["todo", "in_progress", "blocked", "done"];



function parseProjectStatus(value: unknown): ProjectStatus {
  if (typeof value === "string" && (PROJECT_STATUSES as readonly string[]).includes(value)) {
    return value as ProjectStatus;
  }
  throw new ValidationError("Choose a valid project status.", {
    status: ["Choose planned, active, on hold, completed, or cancelled."],
  });
}

function parseProjectPriority(value: unknown): ProjectPriority {
  if (typeof value === "string" && (PROJECT_PRIORITIES as readonly string[]).includes(value)) {
    return value as ProjectPriority;
  }
  throw new ValidationError("Choose a valid priority.", {
    priority: ["Choose low, medium, high, or urgent."],
  });
}

function parseTaskStatus(value: unknown): TaskStatus {
  if (typeof value === "string" && (TASK_STATUSES as readonly string[]).includes(value)) {
    return value as TaskStatus;
  }
  throw new ValidationError("Choose a valid task status.", {
    status: ["Choose todo, in progress, blocked, or done."],
  });
}

function normalizeRequiredText(
  value: unknown,
  field: string,
  message: string,
  max: number,
): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    throw new ValidationError(message, { [field]: [message] });
  }
  if (text.length > max) {
    throw new ValidationError("That value is a little too long.", {
      [field]: [`Keep it under ${max} characters.`],
    });
  }
  return text;
}

function cleanOptional(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (trimmed.length > max) {
    throw new ValidationError("That value is a little too long.", {
      [field]: [`Keep it under ${max} characters.`],
    });
  }
  return trimmed ? trimmed : null;
}

function parseMoneyCents(value: unknown, field: string): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > 1_000_000_000_000) {
    throw new ValidationError("Enter a valid amount.", {
      [field]: ["Amounts must be whole cents, zero or more."],
    });
  }
  return numeric;
}

function parseOptionalMoneyCents(value: unknown, field: string): number | null {
  if (value === undefined || value === null) return null;
  return parseMoneyCents(value, field);
}

function parseDateOnly(value: unknown, field: string): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new ValidationError("Enter a date like 2026-01-31.", {
        [field]: ["That date doesn't look right."],
      });
    }
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) {
      return value;
    }
  }
  throw new ValidationError("Enter a date like 2026-01-31.", {
    [field]: ["Use a date in YYYY-MM-DD form."],
  });
}

function parseOptionalDateOnly(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  return parseDateOnly(value, field);
}

function normalizeTags(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new ValidationError("Tags must be a list.", { tags: ["Tags must be a list."] });
  }
  const cleaned: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string") continue;
    const tag = raw.trim();
    if (tag && !cleaned.includes(tag)) cleaned.push(tag);
  }
  return cleaned;
}

function parseSortOrder(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > 1_000_000) {
    throw new ValidationError("Sort order must be a whole number.", {
      sortOrder: ["Use a whole number of zero or more."],
    });
  }
  return numeric;
}

async function assertAssigneeHasAccess(propertyId: string, assigneeId: string): Promise<void> {
  const rows = await db
    .select({ id: user.id, role: user.role, banned: user.banned })
    .from(user)
    .where(eq(user.id, assigneeId))
    .limit(1);
  const assignee = rows[0];
  if (!assignee || assignee.banned) {
    throw new ValidationError("Choose someone with access to this property.", {
      assigneeId: ["That person doesn't have access to this property."],
    });
  }
  if (assignee.role === "admin") return;

  const membership = await db
    .select({ id: propertyMembers.id })
    .from(propertyMembers)
    .where(
      and(eq(propertyMembers.propertyId, propertyId), eq(propertyMembers.userId, assigneeId)),
    )
    .limit(1);
  if (!membership[0]) {
    throw new ValidationError("Choose someone with access to this property.", {
      assigneeId: ["That person doesn't have access to this property."],
    });
  }
}

async function assertAttachmentInProperty(
  propertyId: string,
  attachmentId: string,
): Promise<void> {
  if (!isUuid(attachmentId)) {
    throw new NotFoundError("We couldn't find that attachment at this property.");
  }
  const rows = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(and(eq(attachments.id, attachmentId), eq(attachments.propertyId, propertyId)))
    .limit(1);
  if (!rows[0]) {
    throw new NotFoundError("We couldn't find that attachment at this property.");
  }
}

async function assertTaskInProject(project: Project, taskId: string): Promise<void> {
  if (!isUuid(taskId)) {
    throw new NotFoundError("We couldn't find that task on this project.");
  }
  const rows = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.id, taskId),
        eq(tasks.projectId, project.id),
        eq(tasks.propertyId, project.propertyId),
        isNull(tasks.archivedAt),
      ),
    )
    .limit(1);
  if (!rows[0]) {
    throw new NotFoundError("We couldn't find that task on this project.");
  }
}

function buildSummary(budgetCents: number, actualCents: number): ProjectSummary {
  const remainingCents = budgetCents - actualCents;
  const percentUsed =
    budgetCents > 0
      ? Math.round((actualCents / budgetCents) * 10000) / 100
      : actualCents > 0
        ? 100
        : 0;
  return {
    budgetCents,
    actualCents,
    remainingCents,
    percentUsed,
    overBudget: actualCents > budgetCents,
  };
}

async function sumProjectExpenses(projectId: string): Promise<number> {
  const rows = await db
    .select({
      total: sql<string>`coalesce(sum(${projectExpenses.amountCents}), 0)::bigint`,
    })
    .from(projectExpenses)
    .where(eq(projectExpenses.projectId, projectId));
  const total = Number(rows[0]?.total ?? 0);
  return Number.isFinite(total) ? total : 0;
}

export interface ProjectListResult {
  projects: ProjectView[];
  total: number;
  /** Counts by property for the place filter popover. */
  propertyCounts: Record<string, number>;
}

/**
 * Lists projects across one or more already-authorized property IDs. Callers
 * are responsible for authorizing every ID; this helper performs no access
 * checks so global views can aggregate in a single query.
 */
export async function listProjectsForProperties(
  propertyIds: string[],
  query: ListProjectsQuery = {},
  limit?: number,
): Promise<ProjectListResult> {
  if (propertyIds.length === 0) return { projects: [], total: 0, propertyCounts: {} };

  const conditions: SQL[] = [inArray(projects.propertyId, propertyIds)];
  if (!query.includeArchived) conditions.push(isNull(projects.archivedAt));
  if (query.status) conditions.push(eq(projects.status, parseProjectStatus(query.status)));
  if (query.priority) {
    conditions.push(eq(projects.priority, parseProjectPriority(query.priority)));
  }
  const search = query.search?.trim();
  if (search) {
    const escaped = search.replace(/[%_]/g, (char) => `\\${char}`);
    const searchFilter = or(
      ilike(projects.name, `%${escaped}%`),
      ilike(projects.description, `%${escaped}%`),
    );
    if (searchFilter) conditions.push(searchFilter);
  }
  if (query.roomId) {
    if (!isUuid(query.roomId)) {
      conditions.push(sql`false`);
    } else {
      conditions.push(sql`(
        EXISTS (
          SELECT 1 FROM room_projects rp
          INNER JOIN rooms r
            ON r.id = rp.room_id
           AND r.property_id = rp.property_id
           AND r.archived_at IS NULL
          WHERE rp.project_id = ${projects.id}
            AND rp.property_id = ${projects.propertyId}
            AND rp.room_id = ${query.roomId}
        )
        OR EXISTS (
          SELECT 1 FROM room_changes rc
          INNER JOIN rooms r
            ON r.id = rc.room_id
           AND r.property_id = rc.property_id
           AND r.archived_at IS NULL
          WHERE rc.project_id = ${projects.id}
            AND rc.property_id = ${projects.propertyId}
            AND rc.room_id = ${query.roomId}
            AND rc.archived_at IS NULL
        )
      )`);
    }
  }

  const where = and(...conditions);
  const countRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(projects)
    .where(where);
  const total = countRows[0]?.n ?? 0;

  const countByProperty = await db
    .select({ propertyId: projects.propertyId, n: sql<number>`count(*)::int` })
    .from(projects)
    .where(where)
    .groupBy(projects.propertyId);
  const propertyCounts: Record<string, number> = {};
  for (const row of countByProperty) {
    propertyCounts[row.propertyId] = row.n;
  }

  const baseQuery = db
    .select({
      ...getTableColumns(projects),
      propertyName: properties.name,
      propertySlug: properties.slug,
      currency: properties.currency,
      roomNames: sql<string[]>`coalesce((
        SELECT ARRAY(
          SELECT DISTINCT rm.name FROM (
            SELECT rp.room_id AS room_id
            FROM room_projects rp
            WHERE rp.project_id = ${projects.id}
              AND rp.property_id = ${projects.propertyId}
            UNION
            SELECT rc.room_id AS room_id
            FROM room_changes rc
            WHERE rc.project_id = ${projects.id}
              AND rc.property_id = ${projects.propertyId}
              AND rc.archived_at IS NULL
          ) linked
          INNER JOIN rooms rm
            ON rm.id = linked.room_id
           AND rm.property_id = ${projects.propertyId}
           AND rm.archived_at IS NULL
          ORDER BY rm.name
        )
      ), '{}'::text[])`,
    })
    .from(projects)
    .leftJoin(properties, eq(projects.propertyId, properties.id))
    .where(where)
    .orderBy(desc(projects.createdAt), asc(projects.id));
  const rows = limit === undefined ? await baseQuery : await baseQuery.limit(limit);

  if (rows.length === 0) return { projects: [], total, propertyCounts };

  const totals = await db
    .select({
      projectId: projectExpenses.projectId,
      total: sql<string>`coalesce(sum(${projectExpenses.amountCents}), 0)::bigint`,
    })
    .from(projectExpenses)
    .where(
      inArray(
        projectExpenses.projectId,
        rows.map((row) => row.id),
      ),
    )
    .groupBy(projectExpenses.projectId);
  const totalsByProject = new Map(totals.map((row) => [row.projectId, Number(row.total) || 0]));

  return {
    projects: rows.map((row) => {
      const { propertyName, propertySlug, currency, roomNames, ...project } = row;
      return {
        ...project,
        ...buildSummary(project.budgetCents ?? 0, totalsByProject.get(project.id) ?? 0),
        propertyName: propertyName ?? null,
        propertySlug: propertySlug ?? null,
        currency: currency ?? null,
        roomNames: Array.isArray(roomNames) ? roomNames : [],
      };
    }),
    total,
    propertyCounts,
  };
}

export async function listProjects(
  actor: Actor,
  propertyId: string,
  query: ListProjectsQuery = {},
): Promise<ProjectView[]> {
  await loadRecordForActor(actor, "property", propertyId, "read", {
    requiredScopes: ["read:project"],
  });
  const result = await listProjectsForProperties([propertyId], query);
  return result.projects;
}

/**
 * Unified list entry point: every project the actor can read across their
 * places, optionally narrowed by `propertyId` (place) and/or `roomId` (room).
 * Unknown or inaccessible ids match nothing; combined filters use AND.
 */
export async function listProjectsForActor(
  actor: Actor,
  query: ListProjectsQuery = {},
): Promise<ProjectListResult> {
  assertScopes(actor, ["read:project"]);
  const accessible = await resolveReadableProperties(actor);
  let propertyIds = accessible.map((property) => property.id);
  if (query.propertyId) {
    propertyIds = propertyIds.filter((id) => id === query.propertyId);
  }
  if (propertyIds.length === 0) return { projects: [], total: 0, propertyCounts: {} };
  return listProjectsForProperties(propertyIds, query);
}

/**
 * Loads an active project and enforces read access without assembling the
 * joined detail view. Route-level checks (such as the request proxy) use this
 * so they stay as cheap as possible.
 */
export async function getProjectAccess(actor: Actor, projectId: string): Promise<Project> {
  return loadRecordForActor(actor, "project", projectId, "read");
}

export async function getProject(actor: Actor, projectId: string): Promise<ProjectView> {
  const project = await getProjectAccess(actor, projectId);
  const actualCents = await sumProjectExpenses(project.id);
  const propertyRows = await db
    .select({ name: properties.name, slug: properties.slug, currency: properties.currency })
    .from(properties)
    .where(eq(properties.id, project.propertyId))
    .limit(1);
  const property = propertyRows[0];
  const roomNames = new Set<string>();
  const linkedProjects = await db
    .select({ name: rooms.name })
    .from(roomProjects)
    .innerJoin(rooms, eq(roomProjects.roomId, rooms.id))
    .where(
      and(
        eq(roomProjects.projectId, project.id),
        eq(roomProjects.propertyId, project.propertyId),
        eq(rooms.propertyId, project.propertyId),
        isNull(rooms.archivedAt),
      ),
    );
  for (const row of linkedProjects) roomNames.add(row.name);
  const linkedChanges = await db
    .select({ name: rooms.name })
    .from(roomChanges)
    .innerJoin(rooms, eq(roomChanges.roomId, rooms.id))
    .where(
      and(
        eq(roomChanges.projectId, project.id),
        eq(roomChanges.propertyId, project.propertyId),
        eq(rooms.propertyId, project.propertyId),
        isNull(roomChanges.archivedAt),
        isNull(rooms.archivedAt),
      ),
    );
  for (const row of linkedChanges) roomNames.add(row.name);
  return {
    ...project,
    ...buildSummary(project.budgetCents ?? 0, actualCents),
    propertyName: property?.name ?? null,
    propertySlug: property?.slug ?? null,
    currency: property?.currency ?? null,
    roomNames: [...roomNames].sort((a, b) => a.localeCompare(b)),
  };
}

export async function createProject(
  actor: Actor,
  propertyId: string,
  input: CreateProjectInput,
): Promise<Project> {
  await loadRecordForActor(actor, "property", propertyId, "write", {
    requiredScopes: ["write:project"],
  });

  const name = normalizeRequiredText(input.name, "name", "Give this project a name.", 200);
  const status = input.status === undefined ? "planned" : parseProjectStatus(input.status);
  const priority = input.priority === undefined ? "medium" : parseProjectPriority(input.priority);
  const description = cleanOptional(input.description, "description", 5000);
  const budgetCents = parseOptionalMoneyCents(input.budgetCents, "budgetCents");
  const startDate = parseOptionalDateOnly(input.startDate, "startDate");
  const targetDate = parseOptionalDateOnly(input.targetDate, "targetDate");
  if (startDate && targetDate && startDate > targetDate) {
    throw new ValidationError("Target date must be on or after the start date.", {
      targetDate: ["Pick a target date on or after the start date."],
    });
  }
  const tags = normalizeTags(input.tags);
  const externalId = cleanOptional(input.externalId, "externalId", 200);

  const now = new Date();
  const inserted = await db
    .insert(projects)
    .values({
      propertyId,
      name,
      description,
      status,
      priority,
      budgetCents,
      startDate,
      targetDate,
      tags,
      externalId,
      completedAt: status === "completed" ? now : null,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning();
  const project = inserted[0];
  if (!project) throw new Error("Project insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "project.create",
    entityType: "project",
    entityId: project.id,
    diff: { name: project.name, status: project.status, priority: project.priority, budgetCents },
  });

  return project;
}

export async function updateProject(
  actor: Actor,
  projectId: string,
  input: UpdateProjectInput,
): Promise<Project> {
  const existing = await loadRecordForActor(actor, "project", projectId, "write");

  const updates: Partial<typeof projects.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.name !== undefined) {
    const name = normalizeRequiredText(input.name, "name", "Give this project a name.", 200);
    if (name !== existing.name) {
      updates.name = name;
      diff.name = { from: existing.name, to: name };
    }
  }
  if (input.description !== undefined) {
    const description = cleanOptional(input.description, "description", 5000);
    if (description !== existing.description) {
      updates.description = description;
      diff.description = { from: existing.description, to: description };
    }
  }
  if (input.status !== undefined) {
    const status = parseProjectStatus(input.status);
    if (status !== existing.status) {
      updates.status = status;
      diff.status = { from: existing.status, to: status };
      if (status === "completed") {
        if (!existing.completedAt) {
          const completedAt = new Date();
          updates.completedAt = completedAt;
          diff.completedAt = { from: existing.completedAt, to: completedAt };
        }
      } else if (existing.completedAt) {
        updates.completedAt = null;
        diff.completedAt = { from: existing.completedAt, to: null };
      }
    }
  }
  if (input.priority !== undefined) {
    const priority = parseProjectPriority(input.priority);
    if (priority !== existing.priority) {
      updates.priority = priority;
      diff.priority = { from: existing.priority, to: priority };
    }
  }
  if (input.budgetCents !== undefined) {
    const budgetCents = parseOptionalMoneyCents(input.budgetCents, "budgetCents");
    if (budgetCents !== existing.budgetCents) {
      updates.budgetCents = budgetCents;
      diff.budgetCents = { from: existing.budgetCents, to: budgetCents };
    }
  }
  if (input.startDate !== undefined) {
    const startDate = parseOptionalDateOnly(input.startDate, "startDate");
    if (startDate !== existing.startDate) {
      updates.startDate = startDate;
      diff.startDate = { from: existing.startDate, to: startDate };
    }
  }
  if (input.targetDate !== undefined) {
    const targetDate = parseOptionalDateOnly(input.targetDate, "targetDate");
    if (targetDate !== existing.targetDate) {
      updates.targetDate = targetDate;
      diff.targetDate = { from: existing.targetDate, to: targetDate };
    }
  }
  const startDate =
    updates.startDate !== undefined ? (updates.startDate ?? null) : existing.startDate;
  const targetDate =
    updates.targetDate !== undefined ? (updates.targetDate ?? null) : existing.targetDate;
  if (startDate && targetDate && startDate > targetDate) {
    throw new ValidationError("Target date must be on or after the start date.", {
      targetDate: ["Pick a target date on or after the start date."],
    });
  }
  if (input.tags !== undefined) {
    const tags = normalizeTags(input.tags);
    if (JSON.stringify(tags) !== JSON.stringify(existing.tags)) {
      updates.tags = tags;
      diff.tags = { from: existing.tags, to: tags };
    }
  }
  if (input.externalId !== undefined) {
    const externalId = cleanOptional(input.externalId, "externalId", 200);
    if (externalId !== existing.externalId) {
      updates.externalId = externalId;
      diff.externalId = { from: existing.externalId, to: externalId };
    }
  }

  if (Object.keys(updates).length === 0) return existing;

  updates.updatedAt = new Date();
  updates.updatedBy = actor.userId;

  const updatedRows = await db
    .update(projects)
    .set(updates)
    .where(eq(projects.id, projectId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that project.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "project.update",
    entityType: "project",
    entityId: projectId,
    diff,
  });

  return updated;
}

export async function archiveProject(actor: Actor, projectId: string): Promise<Project> {
  const existing = await loadRecordForActor(actor, "project", projectId, "write");

  const now = new Date();
  const updatedRows = await db
    .update(projects)
    .set({ archivedAt: now, updatedAt: now, updatedBy: actor.userId })
    .where(eq(projects.id, projectId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that project.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "project.archive",
    entityType: "project",
    entityId: projectId,
    diff: { name: existing.name, archived: true },
  });

  return updated;
}

export async function getProjectSummary(
  actor: Actor,
  projectId: string,
): Promise<ProjectSummary> {
  const project = await loadRecordForActor(actor, "project", projectId, "read");
  const actualCents = await sumProjectExpenses(project.id);
  return buildSummary(project.budgetCents ?? 0, actualCents);
}

export async function listTasks(actor: Actor, projectId: string): Promise<Task[]> {
  await loadRecordForActor(actor, "project", projectId, "read", {
    requiredScopes: ["read:task"],
  });

  return db
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), isNull(tasks.archivedAt)))
    .orderBy(asc(tasks.sortOrder), asc(tasks.createdAt));
}

export async function getTask(actor: Actor, taskId: string): Promise<Task> {
  return loadRecordForActor(actor, "task", taskId, "read");
}

export interface ProjectAssigneeOption {
  id: string;
  name: string;
}

async function listActivePropertyAssigneeOptions(
  propertyId: string,
): Promise<ProjectAssigneeOption[]> {
  const memberRows = await db
    .select({ id: user.id, name: user.name, banned: user.banned })
    .from(propertyMembers)
    .innerJoin(user, eq(propertyMembers.userId, user.id))
    .where(eq(propertyMembers.propertyId, propertyId))
    .orderBy(asc(user.name));
  const adminRows = await db
    .select({ id: user.id, name: user.name, banned: user.banned })
    .from(user)
    .where(eq(user.role, "admin"))
    .orderBy(asc(user.name));

  const options = new Map<string, ProjectAssigneeOption>();
  for (const row of [...memberRows, ...adminRows]) {
    if (row.banned) continue;
    if (!options.has(row.id)) options.set(row.id, { id: row.id, name: row.name });
  }
  return [...options.values()];
}

/**
 * Assignee choices for the task form. Only callers who can edit the project
 * receive options; viewers get an empty list. Emails are intentionally omitted
 * because the task board only displays names.
 */
export async function listProjectAssignees(
  actor: Actor,
  projectId: string,
): Promise<ProjectAssigneeOption[]> {
  const project = await loadRecordForActor(actor, "project", projectId, "read", {
    requiredScopes: ["read:project", "read:property_member", "read:user"],
  });
  const role = await getEffectiveRole(actor, project.propertyId);
  if (!role || (role !== "admin" && !roleAtLeast(role, "editor"))) return [];
  return listActivePropertyAssigneeOptions(project.propertyId);
}

/** Resolves display names for assigned task users without exposing emails. */
export async function resolveTaskAssigneeNames(
  actor: Actor,
  projectId: string,
  assigneeIds: readonly (string | null | undefined)[],
): Promise<Map<string, string>> {
  await loadRecordForActor(actor, "project", projectId, "read", {
    requiredScopes: ["read:project", "read:task", "read:user"],
  });
  return resolveUserNames(assigneeIds, { excludeBanned: true });
}

export async function createTask(
  actor: Actor,
  projectId: string,
  input: CreateTaskInput,
): Promise<Task> {
  const project = await loadRecordForActor(actor, "project", projectId, "write", {
    requiredScopes: ["write:task"],
  });

  const title = normalizeRequiredText(input.title, "title", "Give this task a name.", 200);
  const status = input.status === undefined ? "todo" : parseTaskStatus(input.status);
  const description = cleanOptional(input.description, "description", 5000);
  const assigneeId = cleanOptional(input.assigneeId, "assigneeId", 200);
  if (assigneeId) await assertAssigneeHasAccess(project.propertyId, assigneeId);
  const dueDate = parseOptionalDateOnly(input.dueDate, "dueDate");
  const estimatedCostCents = parseOptionalMoneyCents(
    input.estimatedCostCents,
    "estimatedCostCents",
  );
  const sortOrder = input.sortOrder === undefined ? 0 : parseSortOrder(input.sortOrder);

  const inserted = await db
    .insert(tasks)
    .values({
      projectId: project.id,
      propertyId: project.propertyId,
      title,
      description,
      status,
      assigneeId,
      dueDate,
      estimatedCostCents,
      sortOrder,
      completedAt: status === "done" ? new Date() : null,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning();
  const task = inserted[0];
  if (!task) throw new Error("Task insert returned no row");

  await writeAudit(actor, {
    propertyId: project.propertyId,
    action: "task.create",
    entityType: "task",
    entityId: task.id,
    diff: { projectId: task.projectId, title: task.title, status: task.status },
  });

  return task;
}

export async function updateTask(
  actor: Actor,
  taskId: string,
  input: UpdateTaskInput,
): Promise<Task> {
  const existing = await loadRecordForActor(actor, "task", taskId, "write");

  const updates: Partial<typeof tasks.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.title !== undefined) {
    const title = normalizeRequiredText(input.title, "title", "Give this task a name.", 200);
    if (title !== existing.title) {
      updates.title = title;
      diff.title = { from: existing.title, to: title };
    }
  }
  if (input.description !== undefined) {
    const description = cleanOptional(input.description, "description", 5000);
    if (description !== existing.description) {
      updates.description = description;
      diff.description = { from: existing.description, to: description };
    }
  }
  if (input.status !== undefined) {
    const status = parseTaskStatus(input.status);
    if (status !== existing.status) {
      updates.status = status;
      diff.status = { from: existing.status, to: status };
      if (status === "done") {
        if (!existing.completedAt) {
          const completedAt = new Date();
          updates.completedAt = completedAt;
          diff.completedAt = { from: existing.completedAt, to: completedAt };
        }
      } else if (existing.completedAt) {
        updates.completedAt = null;
        diff.completedAt = { from: existing.completedAt, to: null };
      }
    }
  }
  if (input.assigneeId !== undefined) {
    const assigneeId = cleanOptional(input.assigneeId, "assigneeId", 200);
    if (assigneeId) await assertAssigneeHasAccess(existing.propertyId, assigneeId);
    if (assigneeId !== existing.assigneeId) {
      updates.assigneeId = assigneeId;
      diff.assigneeId = { from: existing.assigneeId, to: assigneeId };
    }
  }
  if (input.dueDate !== undefined) {
    const dueDate = parseOptionalDateOnly(input.dueDate, "dueDate");
    if (dueDate !== existing.dueDate) {
      updates.dueDate = dueDate;
      diff.dueDate = { from: existing.dueDate, to: dueDate };
    }
  }
  if (input.estimatedCostCents !== undefined) {
    const estimatedCostCents = parseOptionalMoneyCents(
      input.estimatedCostCents,
      "estimatedCostCents",
    );
    if (estimatedCostCents !== existing.estimatedCostCents) {
      updates.estimatedCostCents = estimatedCostCents;
      diff.estimatedCostCents = {
        from: existing.estimatedCostCents,
        to: estimatedCostCents,
      };
    }
  }
  if (input.sortOrder !== undefined) {
    const sortOrder = parseSortOrder(input.sortOrder);
    if (sortOrder !== existing.sortOrder) {
      updates.sortOrder = sortOrder;
      diff.sortOrder = { from: existing.sortOrder, to: sortOrder };
    }
  }

  if (Object.keys(updates).length === 0) return existing;

  updates.updatedAt = new Date();
  updates.updatedBy = actor.userId;

  const updatedRows = await db
    .update(tasks)
    .set(updates)
    .where(eq(tasks.id, taskId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that task.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "task.update",
    entityType: "task",
    entityId: taskId,
    diff,
  });

  return updated;
}

export async function archiveTask(actor: Actor, taskId: string): Promise<Task> {
  const existing = await loadRecordForActor(actor, "task", taskId, "write");

  const now = new Date();
  const updatedRows = await db
    .update(tasks)
    .set({ archivedAt: now, updatedAt: now, updatedBy: actor.userId })
    .where(eq(tasks.id, taskId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that task.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "task.archive",
    entityType: "task",
    entityId: taskId,
    diff: { title: existing.title, archived: true },
  });

  return updated;
}

export async function createExpense(
  actor: Actor,
  projectId: string,
  input: CreateExpenseInput,
): Promise<ProjectExpense> {
  const project = await loadRecordForActor(actor, "project", projectId, "write", {
    requiredScopes: ["write:expense"],
  });

  const description = normalizeRequiredText(
    input.description,
    "description",
    "Describe this expense.",
    1000,
  );
  const amountCents = parseMoneyCents(input.amountCents, "amountCents");
  const incurredOn = parseDateOnly(input.incurredOn, "incurredOn");
  const category = cleanOptional(input.category, "category", 120);
  const taskId = cleanOptional(input.taskId, "taskId", 100);
  if (taskId) await assertTaskInProject(project, taskId);
  const attachmentId = cleanOptional(input.attachmentId, "attachmentId", 100);
  if (attachmentId) await assertAttachmentInProperty(project.propertyId, attachmentId);

  const inserted = await db
    .insert(projectExpenses)
    .values({
      projectId: project.id,
      propertyId: project.propertyId,
      taskId,
      description,
      amountCents,
      incurredOn,
      category,
      attachmentId,
      createdBy: actor.userId,
    })
    .returning();
  const expense = inserted[0];
  if (!expense) throw new Error("Expense insert returned no row");

  await writeAudit(actor, {
    propertyId: project.propertyId,
    action: "project_expense.create",
    entityType: "project_expense",
    entityId: expense.id,
    diff: {
      projectId: expense.projectId,
      description: expense.description,
      amountCents: expense.amountCents,
      incurredOn: expense.incurredOn,
    },
  });

  return expense;
}

export async function listExpenses(
  actor: Actor,
  projectId: string,
): Promise<ProjectExpense[]> {
  await loadRecordForActor(actor, "project", projectId, "read", {
    requiredScopes: ["read:expense"],
  });

  return db
    .select()
    .from(projectExpenses)
    .where(eq(projectExpenses.projectId, projectId))
    .orderBy(desc(projectExpenses.incurredOn), desc(projectExpenses.createdAt));
}
