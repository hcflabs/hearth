import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents, type AuditEntityType } from "@/server/db/schema/audit";
import { properties } from "@/server/db/schema/properties";
import { user } from "@/server/db/schema/auth";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError } from "@/server/http/errors";
import { assertScopes } from "@/server/auth/scopes";
import { loadRecordForActor } from "./recordAccess";

export interface AuditActor {
  userId: string;
}

export interface AuditInput {
  propertyId: string | null;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  diff?: unknown;
}

export async function writeAudit(actor: AuditActor, input: AuditInput): Promise<void> {
  await db.insert(auditEvents).values({
    propertyId: input.propertyId,
    actorId: actor.userId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    diff: input.diff ?? null,
  });
}

export interface AdminAuditQuery {
  actorId?: string;
  entityType?: string;
  action?: string;
  from?: Date | string;
  to?: Date | string;
  propertyId?: string;
  limit?: number;
  offset?: number;
}

export interface AdminAuditView {
  id: string;
  propertyId: string | null;
  propertyName: string | null;
  actorId: string;
  actorName: string | null;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  diff: unknown;
  createdAt: Date;
}

export interface AdminAuditPage {
  events: AdminAuditView[];
  total: number;
  limit: number;
  offset: number;
}

function parseDate(value: Date | string | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function queryAuditEvents(query: AdminAuditQuery): Promise<AdminAuditPage> {
  const conditions: SQL[] = [];
  if (query.actorId?.trim()) conditions.push(eq(auditEvents.actorId, query.actorId.trim()));
  if (query.entityType?.trim()) {
    conditions.push(eq(auditEvents.entityType, query.entityType.trim() as AuditEntityType));
  }
  if (query.action?.trim()) {
    const escaped = query.action.trim().replace(/[%_]/g, (char) => `\\${char}`);
    conditions.push(ilike(auditEvents.action, `%${escaped}%`));
  }
  if (query.propertyId?.trim()) conditions.push(eq(auditEvents.propertyId, query.propertyId.trim()));
  const from = parseDate(query.from);
  const to = parseDate(query.to);
  if (from) conditions.push(gte(auditEvents.createdAt, from));
  if (to) conditions.push(lte(auditEvents.createdAt, to));

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
  const offset = Math.max(query.offset ?? 0, 0);

  const rows = await db
    .select({
      id: auditEvents.id,
      propertyId: auditEvents.propertyId,
      propertyName: properties.name,
      actorId: auditEvents.actorId,
      actorName: user.name,
      action: auditEvents.action,
      entityType: auditEvents.entityType,
      entityId: auditEvents.entityId,
      diff: auditEvents.diff,
      createdAt: auditEvents.createdAt,
    })
    .from(auditEvents)
    .leftJoin(properties, eq(auditEvents.propertyId, properties.id))
    .leftJoin(user, eq(auditEvents.actorId, user.id))
    .where(where)
    .orderBy(desc(auditEvents.createdAt))
    .limit(limit)
    .offset(offset);

  const countRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(auditEvents)
    .where(where);
  const total = countRows[0]?.n ?? 0;

  return {
    events: rows.map((row) => ({
      ...row,
      propertyName: row.propertyName ?? null,
      actorName: row.actorName ?? null,
    })),
    total,
    limit,
    offset,
  };
}

/**
 * Filters the audit trail for /admin/audit. App admins only. Returns the newest
 * events first with a total count for pagination.
 */
export async function listAuditEvents(
  actor: Actor,
  query: AdminAuditQuery = {},
): Promise<AdminAuditPage> {
  assertScopes(actor, ["read:audit"]);
  if (!actor.isAdmin) {
    throw new ForbiddenError("Only app admins can read the audit log.");
  }
  return queryAuditEvents(query);
}

/**
 * Reads a single property's audit trail. Unlike listAuditEvents this does not
 * require an app admin: callers with read access to the property may see its
 * events, and token property binding is enforced by the record access loader.
 */
export async function listPropertyAuditEvents(
  actor: Actor,
  propertyId: string,
  query: AdminAuditQuery = {},
): Promise<AdminAuditPage> {
  await loadRecordForActor(actor, "property", propertyId, "read", {
    requiredScopes: ["read:audit"],
    allowArchivedProperty: actor.isAdmin,
  });
  return queryAuditEvents({ ...query, propertyId });
}

export interface RecordAuditHistoryTarget {
  entityType: AuditEntityType;
  entityId: string;
}

export interface RecordAuditHistoryEvent {
  id: string;
  action: string;
  actorName: string | null;
  createdAt: Date;
}

/**
 * Resolves display names for user ids. Callers must already have authorized
 * access to the records that reference these users.
 */
export async function resolveUserNames(
  userIds: readonly (string | null | undefined)[],
  options: { excludeBanned?: boolean } = {},
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      userIds.filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  if (ids.length === 0) return new Map();
  const conditions: SQL[] = [inArray(user.id, ids)];
  if (options.excludeBanned) conditions.push(eq(user.banned, false));
  const rows = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(and(...conditions));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/**
 * Entity-scoped audit history shared by detail pages. Callers must be able to
 * read the property; actor names are resolved in one batch and no emails leave
 * the server.
 */
export async function listRecordAuditHistory(
  actor: Actor,
  propertyId: string,
  targets: readonly RecordAuditHistoryTarget[],
  options: { limit?: number } = {},
): Promise<RecordAuditHistoryEvent[]> {
  await loadRecordForActor(actor, "property", propertyId, "read", {
    requiredScopes: ["read:audit"],
    allowArchivedProperty: actor.isAdmin,
  });
  const uniqueTargets = targets.filter((target) => target.entityId);
  if (uniqueTargets.length === 0) return [];
  const targetConditions = uniqueTargets.map((target) =>
    and(eq(auditEvents.entityType, target.entityType), eq(auditEvents.entityId, target.entityId)),
  );
  const rows = await db
    .select({
      id: auditEvents.id,
      action: auditEvents.action,
      actorId: auditEvents.actorId,
      createdAt: auditEvents.createdAt,
    })
    .from(auditEvents)
    .where(and(eq(auditEvents.propertyId, propertyId), or(...targetConditions)))
    .orderBy(desc(auditEvents.createdAt))
    .limit(Math.min(Math.max(options.limit ?? 50, 1), 200));
  const actorNames = await resolveUserNames(rows.map((row) => row.actorId));
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    actorName: actorNames.get(row.actorId) ?? null,
    createdAt: row.createdAt,
  }));
}
