import { and, asc, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import {
  items,
  maintenanceLogs,
  maintenancePlans,
  type MaintenanceIntervalUnit,
  type MaintenanceTriggerType,
} from "@/server/db/schema/inventory";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import { writeAudit } from "../audit";
import { requirePropertyAccess } from "../authorization";
import { getItem } from "./items";

export type IntervalUnit = MaintenanceIntervalUnit;
export type TriggerType = MaintenanceTriggerType;
export type MaintenancePlan = typeof maintenancePlans.$inferSelect;
export type MaintenanceLog = typeof maintenanceLogs.$inferSelect;
export type DueState = "overdue" | "upcoming" | "active" | "none";
export type PlanFilter = "all" | "overdue" | "upcoming" | "active";

export interface MaintenancePlanView extends MaintenancePlan {
  itemName: string;
  dueState: DueState;
}

export interface MaintenanceLogView {
  id: string;
  planId: string | null;
  planName: string | null;
  itemId: string;
  itemName: string;
  performedOn: string;
  costCents: number | null;
  notes: string | null;
  performedBy: string | null;
  createdAt: Date;
}

export interface CreatePlanInput {
  itemId: string;
  name: string;
  triggerType?: TriggerType | string;
  instructions?: string | null;
  partsNeeded?: string[] | null;
  provider?: string | null;
  contact?: string | null;
  intervalValue?: number;
  intervalUnit?: IntervalUnit | string;
  estimatedCostCents?: number | null;
  externalId?: string | null;
}

export interface UpdatePlanInput {
  name?: string;
  triggerType?: TriggerType | string;
  instructions?: string | null;
  partsNeeded?: string[] | null;
  provider?: string | null;
  contact?: string | null;
  intervalValue?: number;
  intervalUnit?: IntervalUnit | string;
  estimatedCostCents?: number | null;
  isActive?: boolean;
  externalId?: string | null;
}

export interface TemplatePlanRule {
  name: string;
  description: string;
  triggerType: TriggerType | string;
  intervalValue: number | null;
  intervalUnit: IntervalUnit | string | null;
}

export interface LogMaintenanceInput {
  performedOn: Date | string;
  costCents?: number | null;
  notes?: string | null;
}

const TIME_INTERVAL_UNITS: readonly IntervalUnit[] = ["days", "weeks", "months", "years"];
const MILEAGE_INTERVAL_UNITS: readonly IntervalUnit[] = ["miles", "kilometers"];
const TRIGGER_TYPES: readonly TriggerType[] = ["time", "mileage", "manual"];
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function toDateParts(value: Date | string): DateParts {
  if (typeof value === "string") {
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (dateOnly) {
      const year = Number(dateOnly[1]);
      const month = Number(dateOnly[2]) - 1;
      const day = Number(dateOnly[3]);
      const check = new Date(Date.UTC(year, month, day));
      if (
        check.getUTCFullYear() !== year ||
        check.getUTCMonth() !== month ||
        check.getUTCDate() !== day
      ) {
        throw new ValidationError("Enter a date like 2026-01-31.", {
          performedOn: ["That date doesn't look right."],
        });
      }
      return { year, month, day };
    }
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError("Enter a date like 2026-01-31.", {
      performedOn: ["That date doesn't look right."],
    });
  }
  return { year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate() };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

function addCalendarMonths(parts: DateParts, months: number): Date {
  const totalMonths = parts.year * 12 + parts.month + months;
  const year = Math.floor(totalMonths / 12);
  const month = ((totalMonths % 12) + 12) % 12;
  const day = Math.min(parts.day, daysInMonth(year, month));
  return new Date(year, month, day);
}

function parseIntervalValue(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(numeric) || numeric <= 0 || numeric > 100000) {
    throw new ValidationError("Enter how often this comes around.", {
      intervalValue: ["Use a whole number of one or more."],
    });
  }
  return numeric;
}

function parseTimeIntervalUnit(value: unknown): IntervalUnit {
  if (typeof value === "string" && (TIME_INTERVAL_UNITS as readonly string[]).includes(value)) {
    return value as IntervalUnit;
  }
  throw new ValidationError("Choose days, weeks, months, or years.", {
    intervalUnit: ["Choose days, weeks, months, or years."],
  });
}

function parseMileageIntervalUnit(value: unknown): IntervalUnit {
  if (typeof value === "string" && (MILEAGE_INTERVAL_UNITS as readonly string[]).includes(value)) {
    return value as IntervalUnit;
  }
  throw new ValidationError("Choose miles or kilometers.", {
    intervalUnit: ["Choose miles or kilometers."],
  });
}

function parseTriggerType(value: unknown): TriggerType {
  if (typeof value === "string" && (TRIGGER_TYPES as readonly string[]).includes(value)) {
    return value as TriggerType;
  }
  throw new ValidationError("Choose time, mileage, or manual for this alert.", {
    triggerType: ["Choose time, mileage, or manual."],
  });
}

export function formatDueDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Calendar arithmetic for the next due date. Month and year intervals clamp to
 * the last day of the target month (Jan 31 + 1 month = Feb 28), and the first
 * due date is based on creation when the plan has never been performed.
 */
export function computeNextDue(
  plan: {
    intervalValue: number;
    intervalUnit: IntervalUnit | string;
    lastPerformedOn: Date | string | null;
    createdAt: Date | string;
  },
  _now?: Date,
): Date {
  void _now;
  const intervalValue = parseIntervalValue(plan.intervalValue);
  const intervalUnit = parseTimeIntervalUnit(plan.intervalUnit);
  const base = toDateParts(plan.lastPerformedOn ?? plan.createdAt);

  switch (intervalUnit) {
    case "days": {
      const baseDate = new Date(base.year, base.month, base.day);
      return new Date(baseDate.getTime() + intervalValue * DAY_MS);
    }
    case "weeks": {
      const baseDate = new Date(base.year, base.month, base.day);
      return new Date(baseDate.getTime() + intervalValue * 7 * DAY_MS);
    }
    case "months":
      return addCalendarMonths(base, intervalValue);
    case "years":
      return addCalendarMonths(base, intervalValue * 12);
    case "miles":
    case "kilometers":
      throw new ValidationError("Mileage intervals don't use calendar due dates.", {
        intervalUnit: ["Use a time interval like days, weeks, months, or years."],
      });
  }
}

export function todayDateOnly(now: Date = new Date()): string {
  return startOfUtcDay(now).toISOString().slice(0, 10);
}

export function addDaysDateOnly(dateOnly: string, days: number): string {
  const [year, month, day] = dateOnly.split("-").map(Number);
  const base = new Date(Date.UTC(year!, (month ?? 1) - 1, day ?? 1));
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function classifyDueState(
  nextDueOn: string | null | undefined,
  today: string,
  upcomingDays: number = config.MAINTENANCE_UPCOMING_DAYS,
): DueState {
  if (!nextDueOn) return "none";
  if (nextDueOn < today) return "overdue";
  if (nextDueOn <= addDaysDateOnly(today, upcomingDays)) return "upcoming";
  return "active";
}

function normalizeName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) {
    throw new ValidationError("Give this plan a name.", {
      name: ["A plan name is required."],
    });
  }
  if (name.length > 200) {
    throw new ValidationError("That name is a little too long.", {
      name: ["Keep the name under 200 characters."],
    });
  }
  return name;
}

function cleanOptional(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}

function parseCostCents(value: unknown, field: string): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > 1_000_000_000_000) {
    throw new ValidationError("Enter a valid amount.", {
      [field]: ["Amounts must be whole cents, zero or more."],
    });
  }
  return numeric;
}

function parseDateOnly(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new ValidationError("Enter a date like 2026-01-31.", {
        performedOn: ["That date doesn't look right."],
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
    performedOn: ["Use a date in YYYY-MM-DD form."],
  });
}

function normalizePartsNeeded(value: unknown): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) {
    throw new ValidationError("Parts must be a list.");
  }
  const cleaned: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string") continue;
    const part = raw.trim();
    if (part && !cleaned.includes(part)) cleaned.push(part);
  }
  return cleaned.length > 0 ? cleaned : null;
}

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

async function getRawPlan(planId: string): Promise<MaintenancePlan> {
  if (!planId || !isUuid(planId)) {
    throw new NotFoundError("We couldn't find that maintenance plan.");
  }
  const rows = await db
    .select()
    .from(maintenancePlans)
    .where(eq(maintenancePlans.id, planId))
    .limit(1);
  const plan = rows[0];
  if (!plan || plan.archivedAt) {
    throw new NotFoundError("We couldn't find that maintenance plan.");
  }
  return plan;
}

async function assertItemInProperty(propertyId: string, itemId: string): Promise<void> {
  if (!itemId || !isUuid(itemId)) {
    throw new NotFoundError("We couldn't find that item at this property.");
  }
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        eq(items.id, itemId),
        eq(items.propertyId, propertyId),
        isNull(items.archivedAt),
      ),
    )
    .limit(1);
  if (!rows[0]) {
    throw new NotFoundError("We couldn't find that item at this property.");
  }
}

function toPlanView(plan: MaintenancePlan, itemName: string, today: string): MaintenancePlanView {
  return {
    ...plan,
    itemName,
    dueState: !plan.isActive
      ? "none"
      : plan.triggerType === "time"
        ? classifyDueState(plan.nextDueOn, today)
        : "active",
  };
}

export async function listPlans(
  actor: Actor,
  propertyId: string,
  filter: PlanFilter = "all",
  itemId?: string,
): Promise<MaintenancePlanView[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const today = todayDateOnly();
  const upcomingLimit = addDaysDateOnly(today, config.MAINTENANCE_UPCOMING_DAYS);
  const conditions: SQL[] = [
    eq(maintenancePlans.propertyId, propertyId),
    isNull(maintenancePlans.archivedAt),
  ];

  if (filter === "active") {
    conditions.push(
      eq(maintenancePlans.isActive, true),
      sql`(${maintenancePlans.nextDueOn} is null or ${maintenancePlans.nextDueOn} > ${upcomingLimit}::date)`,
    );
  } else if (filter === "overdue") {
    conditions.push(
      eq(maintenancePlans.isActive, true),
      sql`${maintenancePlans.nextDueOn} is not null`,
      sql`${maintenancePlans.nextDueOn} < ${today}::date`,
    );
  } else if (filter === "upcoming") {
    conditions.push(
      eq(maintenancePlans.isActive, true),
      sql`${maintenancePlans.nextDueOn} is not null`,
      sql`${maintenancePlans.nextDueOn} >= ${today}::date`,
      sql`${maintenancePlans.nextDueOn} <= ${upcomingLimit}::date`,
    );
  }
  if (itemId) conditions.push(eq(maintenancePlans.itemId, itemId));

  const rows = await db
    .select({
      plan: maintenancePlans,
      itemName: items.name,
    })
    .from(maintenancePlans)
    .innerJoin(items, eq(maintenancePlans.itemId, items.id))
    .where(and(...conditions, isNull(items.archivedAt)))
    .orderBy(
      sql`${maintenancePlans.nextDueOn} asc nulls last`,
      asc(maintenancePlans.name),
    );

  return rows.map((row) => toPlanView(row.plan, row.itemName, today));
}

export async function getPlan(actor: Actor, planId: string): Promise<MaintenancePlanView> {
  const plan = await getRawPlan(planId);
  await requirePropertyAccess(actor, plan.propertyId, "viewer", "read");
  const [item] = await db
    .select({ name: items.name })
    .from(items)
    .where(eq(items.id, plan.itemId))
    .limit(1);
  return toPlanView(plan, item?.name ?? "Unknown item", todayDateOnly());
}

export async function createPlan(
  actor: Actor,
  propertyId: string,
  input: CreatePlanInput,
): Promise<MaintenancePlan> {
  await requirePropertyAccess(actor, propertyId, "editor", "write");
  await assertItemInProperty(propertyId, input.itemId);

  const name = normalizeName(input.name);
  const triggerType = input.triggerType === undefined ? "time" : parseTriggerType(input.triggerType);
  let intervalValue: number | null = null;
  let intervalUnit: IntervalUnit | null = null;
  let nextDueOn: string | null = null;

  if (triggerType === "time" || triggerType === "mileage") {
    intervalValue = parseIntervalValue(input.intervalValue);
    intervalUnit =
      triggerType === "time"
        ? parseTimeIntervalUnit(input.intervalUnit)
        : parseMileageIntervalUnit(input.intervalUnit);
    if (triggerType === "time") {
      const now = new Date();
      nextDueOn = formatDueDate(
        computeNextDue({
          intervalValue,
          intervalUnit,
          lastPerformedOn: null,
          createdAt: now,
        }),
      );
    }
  }

  const inserted = await db
    .insert(maintenancePlans)
    .values({
      propertyId,
      itemId: input.itemId,
      name,
      triggerType,
      instructions: cleanOptional(input.instructions),
      partsNeeded: normalizePartsNeeded(input.partsNeeded),
      provider: cleanOptional(input.provider),
      contact: cleanOptional(input.contact),
      intervalValue,
      intervalUnit,
      nextDueOn,
      estimatedCostCents:
        input.estimatedCostCents === undefined || input.estimatedCostCents === null
          ? null
          : parseCostCents(input.estimatedCostCents, "estimatedCostCents"),
      externalId: cleanOptional(input.externalId),
      isActive: true,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning();
  const plan = inserted[0];
  if (!plan) throw new Error("Maintenance plan insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "maintenance_plan.create",
    entityType: "maintenance_plan",
    entityId: plan.id,
    diff: {
      itemId: plan.itemId,
      name: plan.name,
      triggerType: plan.triggerType,
      intervalValue: plan.intervalValue,
      intervalUnit: plan.intervalUnit,
      nextDueOn: plan.nextDueOn,
    },
  });

  return plan;
}

/**
 * Materializes a template's default maintenance rules as per-item plan rows.
 * Each rule becomes an independent row linked to the new item, so editing or
 * disabling it later never mutates the template defaults.
 */
export async function createPlansFromTemplateRules(
  actor: Actor,
  propertyId: string,
  itemId: string,
  rules: TemplatePlanRule[],
): Promise<MaintenancePlan[]> {
  const created: MaintenancePlan[] = [];
  for (const rule of rules) {
    const plan = await createPlan(actor, propertyId, {
      itemId,
      name: rule.name,
      instructions: rule.description,
      triggerType: rule.triggerType,
      intervalValue: rule.intervalValue ?? undefined,
      intervalUnit: rule.intervalUnit ?? undefined,
    });
    created.push(plan);
  }
  return created;
}

/** Lists every maintenance alert linked to one item, scoped and authorized. */
export async function listItemMaintenanceAlerts(
  actor: Actor,
  itemId: string,
): Promise<MaintenancePlanView[]> {
  const item = await getItem(actor, itemId);
  return listPlans(actor, item.propertyId, "all", itemId);
}

export async function updatePlan(
  actor: Actor,
  planId: string,
  input: UpdatePlanInput,
): Promise<MaintenancePlan> {
  const existing = await getRawPlan(planId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const updates: Partial<typeof maintenancePlans.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.name !== undefined) {
    const name = normalizeName(input.name);
    if (name !== existing.name) {
      updates.name = name;
      diff.name = { from: existing.name, to: name };
    }
  }
  if (input.instructions !== undefined) {
    const instructions = cleanOptional(input.instructions);
    if (instructions !== existing.instructions) {
      updates.instructions = instructions;
      diff.instructions = { from: existing.instructions, to: instructions };
    }
  }
  if (input.partsNeeded !== undefined) {
    const partsNeeded = normalizePartsNeeded(input.partsNeeded);
    if (JSON.stringify(partsNeeded) !== JSON.stringify(existing.partsNeeded)) {
      updates.partsNeeded = partsNeeded;
      diff.partsNeeded = { from: existing.partsNeeded, to: partsNeeded };
    }
  }
  if (input.provider !== undefined) {
    const provider = cleanOptional(input.provider);
    if (provider !== existing.provider) {
      updates.provider = provider;
      diff.provider = { from: existing.provider, to: provider };
    }
  }
  if (input.contact !== undefined) {
    const contact = cleanOptional(input.contact);
    if (contact !== existing.contact) {
      updates.contact = contact;
      diff.contact = { from: existing.contact, to: contact };
    }
  }
  if (input.estimatedCostCents !== undefined) {
    const estimatedCostCents =
      input.estimatedCostCents === null
        ? null
        : parseCostCents(input.estimatedCostCents, "estimatedCostCents");
    if (estimatedCostCents !== existing.estimatedCostCents) {
      updates.estimatedCostCents = estimatedCostCents;
      diff.estimatedCostCents = { from: existing.estimatedCostCents, to: estimatedCostCents };
    }
  }
  if (input.externalId !== undefined) {
    const externalId = cleanOptional(input.externalId);
    if (externalId !== existing.externalId) {
      updates.externalId = externalId;
      diff.externalId = { from: existing.externalId, to: externalId };
    }
  }
  if (input.isActive !== undefined && input.isActive !== existing.isActive) {
    updates.isActive = input.isActive;
    diff.isActive = { from: existing.isActive, to: input.isActive };
  }

  const existingTrigger = existing.triggerType;
  const targetTrigger =
    input.triggerType !== undefined ? parseTriggerType(input.triggerType) : existingTrigger;
  if (targetTrigger !== existingTrigger) {
    updates.triggerType = targetTrigger;
    diff.triggerType = { from: existingTrigger, to: targetTrigger };
  }

  let intervalChanged = targetTrigger !== existingTrigger;
  let intervalValue: number | null = existing.intervalValue;
  let intervalUnit: IntervalUnit | null = existing.intervalUnit;

  if (targetTrigger === "manual") {
    intervalValue = null;
    intervalUnit = null;
    if (existing.intervalValue !== null) {
      updates.intervalValue = null;
      diff.intervalValue = { from: existing.intervalValue, to: null };
      intervalChanged = true;
    }
    if (existing.intervalUnit !== null) {
      updates.intervalUnit = null;
      diff.intervalUnit = { from: existing.intervalUnit, to: null };
      intervalChanged = true;
    }
    if (existing.nextDueOn !== null) {
      updates.nextDueOn = null;
      diff.nextDueOn = { from: existing.nextDueOn, to: null };
    }
  } else {
    if (input.intervalValue !== undefined) {
      intervalValue = parseIntervalValue(input.intervalValue);
      if (intervalValue !== existing.intervalValue) {
        updates.intervalValue = intervalValue;
        diff.intervalValue = { from: existing.intervalValue, to: intervalValue };
        intervalChanged = true;
      }
    } else if (existingTrigger !== targetTrigger) {
      throw new ValidationError("Choose an interval for this alert.", {
        intervalValue: ["Enter how often this comes around."],
      });
    }

    if (input.intervalUnit !== undefined) {
      intervalUnit =
        targetTrigger === "time"
          ? parseTimeIntervalUnit(input.intervalUnit)
          : parseMileageIntervalUnit(input.intervalUnit);
      if (intervalUnit !== existing.intervalUnit) {
        updates.intervalUnit = intervalUnit;
        diff.intervalUnit = { from: existing.intervalUnit, to: intervalUnit };
        intervalChanged = true;
      }
    } else if (existingTrigger !== targetTrigger) {
      throw new ValidationError(
        targetTrigger === "time"
          ? "Choose days, weeks, months, or years."
          : "Choose miles or kilometers.",
        { intervalUnit: ["Choose a unit for this alert."] },
      );
    }

    if (targetTrigger === "time") {
      if (intervalChanged && intervalValue && intervalUnit) {
        const nextDueOn = formatDueDate(
          computeNextDue({
            intervalValue,
            intervalUnit,
            lastPerformedOn: existing.lastPerformedOn,
            createdAt: existing.createdAt,
          }),
        );
        if (nextDueOn !== existing.nextDueOn) {
          updates.nextDueOn = nextDueOn;
          diff.nextDueOn = { from: existing.nextDueOn, to: nextDueOn };
        }
      }
    } else if (existing.nextDueOn !== null) {
      updates.nextDueOn = null;
      diff.nextDueOn = { from: existing.nextDueOn, to: null };
    }
  }

  if (Object.keys(updates).length === 0) return existing;

  updates.updatedAt = new Date();
  updates.updatedBy = actor.userId;

  const updatedRows = await db
    .update(maintenancePlans)
    .set(updates)
    .where(eq(maintenancePlans.id, planId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that maintenance plan.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "maintenance_plan.update",
    entityType: "maintenance_plan",
    entityId: planId,
    diff,
  });

  return updated;
}

export async function archivePlan(actor: Actor, planId: string): Promise<void> {
  const existing = await getRawPlan(planId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const now = new Date();
  await db
    .update(maintenancePlans)
    .set({ archivedAt: now, isActive: false, updatedAt: now, updatedBy: actor.userId })
    .where(eq(maintenancePlans.id, planId));

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "maintenance_plan.archive",
    entityType: "maintenance_plan",
    entityId: planId,
    diff: { name: existing.name, archived: true },
  });
}

/**
 * Logs a completion and advances the plan's last/next due dates in a single
 * transaction so a plan can never drift out of sync with its log.
 */
export async function logMaintenance(
  actor: Actor,
  planId: string,
  input: LogMaintenanceInput,
): Promise<{ log: MaintenanceLog; plan: MaintenancePlan }> {
  const existing = await getRawPlan(planId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const performedOn = parseDateOnly(input.performedOn);
  const costCents =
    input.costCents === undefined || input.costCents === null
      ? null
      : parseCostCents(input.costCents, "costCents");
  const notes = cleanOptional(input.notes);
  let nextDueOn: string | null = existing.nextDueOn;
  if (existing.triggerType === "time") {
    if (!existing.intervalValue || !existing.intervalUnit) {
      throw new ValidationError("Set an interval for this plan first.");
    }
    nextDueOn = formatDueDate(
      computeNextDue({
        intervalValue: existing.intervalValue,
        intervalUnit: existing.intervalUnit,
        lastPerformedOn: performedOn,
        createdAt: existing.createdAt,
      }),
    );
  }

  const now = new Date();
  const result = await db.transaction(async (tx) => {
    const insertedLogs = await tx
      .insert(maintenanceLogs)
      .values({
        planId: existing.id,
        propertyId: existing.propertyId,
        itemId: existing.itemId,
        performedOn,
        performedBy: actor.userId,
        costCents,
        notes,
      })
      .returning();
    const log = insertedLogs[0];
    if (!log) throw new Error("Maintenance log insert returned no row");

    const updatedPlans = await tx
      .update(maintenancePlans)
      .set({
        lastPerformedOn: performedOn,
        nextDueOn,
        updatedAt: now,
        updatedBy: actor.userId,
      })
      .where(eq(maintenancePlans.id, existing.id))
      .returning();
    const plan = updatedPlans[0];
    if (!plan) throw new NotFoundError("We couldn't find that maintenance plan.");

    return { log, plan };
  });

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "maintenance_log.create",
    entityType: "maintenance_log",
    entityId: result.log.id,
    diff: { planId: existing.id, performedOn, costCents, notes },
  });
  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "maintenance_plan.update",
    entityType: "maintenance_plan",
    entityId: existing.id,
    diff: {
      lastPerformedOn: { from: existing.lastPerformedOn, to: performedOn },
      nextDueOn: { from: existing.nextDueOn, to: nextDueOn },
    },
  });

  return result;
}

export async function listLogs(actor: Actor, planId: string): Promise<MaintenanceLog[]> {
  const plan = await getRawPlan(planId);
  await requirePropertyAccess(actor, plan.propertyId, "viewer", "read");
  return db
    .select()
    .from(maintenanceLogs)
    .where(eq(maintenanceLogs.planId, planId))
    .orderBy(desc(maintenanceLogs.performedOn), desc(maintenanceLogs.createdAt));
}

export async function listRecentLogs(
  actor: Actor,
  propertyId: string,
  options: { itemId?: string; limit?: number } = {},
): Promise<MaintenanceLogView[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  const conditions: SQL[] = [eq(maintenanceLogs.propertyId, propertyId)];
  if (options.itemId) conditions.push(eq(maintenanceLogs.itemId, options.itemId));

  const rows = await db
    .select({
      id: maintenanceLogs.id,
      planId: maintenanceLogs.planId,
      planName: maintenancePlans.name,
      itemId: maintenanceLogs.itemId,
      itemName: items.name,
      performedOn: maintenanceLogs.performedOn,
      costCents: maintenanceLogs.costCents,
      notes: maintenanceLogs.notes,
      performedBy: maintenanceLogs.performedBy,
      createdAt: maintenanceLogs.createdAt,
    })
    .from(maintenanceLogs)
    .innerJoin(items, eq(maintenanceLogs.itemId, items.id))
    .leftJoin(maintenancePlans, eq(maintenanceLogs.planId, maintenancePlans.id))
    .where(and(...conditions))
    .orderBy(desc(maintenanceLogs.performedOn), desc(maintenanceLogs.createdAt))
    .limit(Math.min(Math.max(options.limit ?? 50, 1), 200));

  return rows.map((row) => ({
    ...row,
    planName: row.planName ?? null,
    costCents: row.costCents ?? null,
    notes: row.notes ?? null,
    performedBy: row.performedBy ?? null,
  }));
}
