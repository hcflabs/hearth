import { and, asc, desc, eq, gte, inArray, isNull, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import {
  metricReadings,
  metrics,
  type MetricAggregation,
  type MetricKind,
} from "@/server/db/schema/metrics";
import type { Actor } from "@/server/auth/types";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import { writeAudit } from "./audit";
import { requirePropertyAccess } from "./authorization";

export type Metric = typeof metrics.$inferSelect;
export type MetricReading = typeof metricReadings.$inferSelect;

export type Aggregation = MetricAggregation;
export type SeriesBucket = "day" | "week" | "month";

export interface MetricView {
  id: string;
  propertyId: string;
  name: string;
  description: string | null;
  kind: MetricKind;
  unit: string;
  category: string | null;
  aggregation: Aggregation;
  targetValue: number | null;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  latestValue: number | null;
  latestRecordedOn: string | null;
  targetDelta: number | null;
}

export interface ReadingView {
  id: string;
  metricId: string;
  propertyId: string;
  value: number;
  recordedOn: string;
  notes: string | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SeriesPoint {
  bucketStart: string;
  value: number | null;
}

export interface CreateMetricInput {
  name: string;
  description?: string | null;
  kind: MetricKind | string;
  unit: string;
  category?: string | null;
  aggregation: Aggregation | string;
  targetValue?: number | null;
  isActive?: boolean;
}

export type UpdateMetricInput = Partial<CreateMetricInput>;

export interface AddReadingInput {
  value: number | string;
  recordedOn: Date | string;
  notes?: string | null;
}

export interface ListReadingsQuery {
  from?: Date | string | null;
  to?: Date | string | null;
}

export interface UpdateReadingInput {
  value?: number | string;
  recordedOn?: Date | string;
  notes?: string | null;
}

export interface SeriesQuery {
  from: Date | string;
  to: Date | string;
  bucket: SeriesBucket | string;
}

const METRIC_KINDS: readonly MetricKind[] = ["measurement", "currency", "count", "ratio"];
const AGGREGATIONS: readonly Aggregation[] = ["sum", "avg", "last", "max", "min"];
const BUCKETS: readonly SeriesBucket[] = ["day", "week", "month"];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_VALUE = 1_000_000_000_000;
const MAX_SERIES_BUCKETS = 5000;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function parseMetricKind(value: unknown): MetricKind {
  if (typeof value === "string" && (METRIC_KINDS as readonly string[]).includes(value)) {
    return value as MetricKind;
  }
  throw new ValidationError("Choose a valid metric kind.", {
    kind: ["Choose measurement, currency, count, or ratio."],
  });
}

function parseAggregation(value: unknown): Aggregation {
  if (typeof value === "string" && (AGGREGATIONS as readonly string[]).includes(value)) {
    return value as Aggregation;
  }
  throw new ValidationError("Choose a valid aggregation.", {
    aggregation: ["Choose sum, avg, last, max, or min."],
  });
}

function parseBucket(value: unknown): SeriesBucket {
  if (typeof value === "string" && (BUCKETS as readonly string[]).includes(value)) {
    return value as SeriesBucket;
  }
  throw new ValidationError("Choose a valid bucket.", {
    bucket: ["Choose day, week, or month."],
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

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parseMetricValue(value: unknown, field: string, kind?: MetricKind): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || Math.abs(numeric) > MAX_VALUE) {
    throw new ValidationError("Enter a valid number.", {
      [field]: ["Use a finite number within a reasonable range."],
    });
  }
  return kind === "currency" ? roundCurrency(numeric) : numeric;
}

function parseOptionalTargetValue(value: unknown, kind: MetricKind): number | null {
  if (value === undefined || value === null) return null;
  return parseMetricValue(value, "targetValue", kind);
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
  if (value === undefined || value === null || value === "") return null;
  return parseDateOnly(value, field);
}

function parseNumeric(value: string | number | null): number | null {
  if (value === null) return null;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00Z`);
}

function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Truncates a YYYY-MM-DD date to the start of its bucket. Weeks start on
 * Monday, matching Postgres date_trunc('week', ...).
 */
export function bucketStartFor(dateOnly: string, bucket: SeriesBucket): string {
  if (bucket === "day") return dateOnly;
  if (bucket === "month") return `${dateOnly.slice(0, 7)}-01`;
  const date = toUtcDate(dateOnly);
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return toDateOnly(date);
}

function nextBucketStart(bucketStart: string, bucket: SeriesBucket): string {
  const date = toUtcDate(bucketStart);
  if (bucket === "day") {
    date.setUTCDate(date.getUTCDate() + 1);
  } else if (bucket === "week") {
    date.setUTCDate(date.getUTCDate() + 7);
  } else {
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  return toDateOnly(date);
}

/**
 * Applies the metric's aggregation to a set of reading values. Empty sets
 * return null. `last` expects values ordered oldest-first and returns the
 * newest value; getMetricSeries orders readings by recordedOn before calling.
 */
export function aggregateReadings(
  values: number[],
  aggregation: Aggregation,
): number | null {
  if (values.length === 0) return null;
  switch (aggregation) {
    case "sum":
      return values.reduce((total, value) => total + value, 0);
    case "avg":
      return values.reduce((total, value) => total + value, 0) / values.length;
    case "last":
      return values[values.length - 1]!;
    case "max":
      return values.reduce((best, value) => (value > best ? value : best), values[0]!);
    case "min":
      return values.reduce((best, value) => (value < best ? value : best), values[0]!);
    default:
      throw new ValidationError("Choose a valid aggregation.", {
        aggregation: ["Choose sum, avg, last, max, or min."],
      });
  }
}

function toReadingView(row: MetricReading): ReadingView {
  return {
    id: row.id,
    metricId: row.metricId,
    propertyId: row.propertyId,
    value: parseNumeric(row.value) ?? 0,
    recordedOn: row.recordedOn,
    notes: row.notes,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toMetricView(
  row: Metric,
  latest: { value: string | number; recordedOn: string } | null = null,
): MetricView {
  const targetValue = parseNumeric(row.targetValue);
  const latestValue = latest ? parseNumeric(latest.value) : null;
  const rawDelta =
    latestValue !== null && targetValue !== null ? latestValue - targetValue : null;
  const targetDelta =
    rawDelta === null ? null : row.kind === "currency" ? roundCurrency(rawDelta) : rawDelta;

  return {
    id: row.id,
    propertyId: row.propertyId,
    name: row.name,
    description: row.description,
    kind: row.kind,
    unit: row.unit,
    category: row.category,
    aggregation: row.aggregation,
    targetValue,
    isActive: row.isActive,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.archivedAt,
    latestValue,
    latestRecordedOn: latest?.recordedOn ?? null,
    targetDelta,
  };
}

async function getRawMetric(metricId: string): Promise<Metric> {
  if (!metricId || !isUuid(metricId)) {
    throw new NotFoundError("We couldn't find that metric.");
  }
  const rows = await db.select().from(metrics).where(eq(metrics.id, metricId)).limit(1);
  const metric = rows[0];
  if (!metric || metric.archivedAt) {
    throw new NotFoundError("We couldn't find that metric.");
  }
  return metric;
}

async function latestReadingsFor(
  metricIds: string[],
): Promise<Map<string, { value: string; recordedOn: string }>> {
  if (metricIds.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([metricReadings.metricId], {
      metricId: metricReadings.metricId,
      value: metricReadings.value,
      recordedOn: metricReadings.recordedOn,
    })
    .from(metricReadings)
    .where(inArray(metricReadings.metricId, metricIds))
    .orderBy(
      metricReadings.metricId,
      desc(metricReadings.recordedOn),
      desc(metricReadings.createdAt),
    );
  return new Map(rows.map((row) => [row.metricId, { value: row.value, recordedOn: row.recordedOn }]));
}

export interface MetricListResult {
  metrics: MetricView[];
  total: number;
}

/**
 * Lists metrics across one or more already-authorized property IDs. Callers
 * are responsible for authorizing every ID; this helper performs no access
 * checks so global views can aggregate in a single query.
 */
export async function listMetricsForProperties(
  propertyIds: string[],
  limit?: number,
): Promise<MetricListResult> {
  if (propertyIds.length === 0) return { metrics: [], total: 0 };

  const where = and(inArray(metrics.propertyId, propertyIds), isNull(metrics.archivedAt));
  const countRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(metrics)
    .where(where);
  const total = countRows[0]?.n ?? 0;

  const baseQuery = db
    .select()
    .from(metrics)
    .where(where)
    .orderBy(desc(metrics.createdAt), asc(metrics.id));
  const rows = limit === undefined ? await baseQuery : await baseQuery.limit(limit);

  const latestByMetric = await latestReadingsFor(rows.map((row) => row.id));
  return {
    metrics: rows.map((row) => toMetricView(row, latestByMetric.get(row.id) ?? null)),
    total,
  };
}

export async function listMetrics(actor: Actor, propertyId: string): Promise<MetricView[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  const result = await listMetricsForProperties([propertyId]);
  return result.metrics;
}

export async function getMetric(actor: Actor, metricId: string): Promise<MetricView> {
  const metric = await getRawMetric(metricId);
  await requirePropertyAccess(actor, metric.propertyId, "viewer", "read");
  const latestByMetric = await latestReadingsFor([metric.id]);
  return toMetricView(metric, latestByMetric.get(metric.id) ?? null);
}

export async function createMetric(
  actor: Actor,
  propertyId: string,
  input: CreateMetricInput,
): Promise<MetricView> {
  await requirePropertyAccess(actor, propertyId, "editor", "write");

  const name = normalizeRequiredText(input.name, "name", "Give this metric a name.", 200);
  const kind = parseMetricKind(input.kind);
  const unit = normalizeRequiredText(input.unit, "unit", "Add a unit for this metric.", 50);
  const aggregation = parseAggregation(input.aggregation);
  const description = cleanOptional(input.description, "description", 5000);
  const category = cleanOptional(input.category, "category", 120);
  const targetValue = parseOptionalTargetValue(input.targetValue, kind);
  const isActive = input.isActive === undefined ? true : Boolean(input.isActive);

  const inserted = await db
    .insert(metrics)
    .values({
      propertyId,
      name,
      description,
      kind,
      unit,
      category,
      aggregation,
      targetValue: targetValue === null ? null : String(targetValue),
      isActive,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning();
  const metric = inserted[0];
  if (!metric) throw new Error("Metric insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "metric.create",
    entityType: "metric",
    entityId: metric.id,
    diff: { name: metric.name, kind: metric.kind, aggregation: metric.aggregation, targetValue },
  });

  return toMetricView(metric);
}

export async function updateMetric(
  actor: Actor,
  metricId: string,
  input: UpdateMetricInput,
): Promise<MetricView> {
  const existing = await getRawMetric(metricId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const updates: Partial<typeof metrics.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  let kind = existing.kind;
  if (input.kind !== undefined) {
    const nextKind = parseMetricKind(input.kind);
    if (nextKind !== existing.kind) {
      updates.kind = nextKind;
      diff.kind = { from: existing.kind, to: nextKind };
      kind = nextKind;
    }
  }

  if (input.name !== undefined) {
    const name = normalizeRequiredText(input.name, "name", "Give this metric a name.", 200);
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
  if (input.unit !== undefined) {
    const unit = normalizeRequiredText(input.unit, "unit", "Add a unit for this metric.", 50);
    if (unit !== existing.unit) {
      updates.unit = unit;
      diff.unit = { from: existing.unit, to: unit };
    }
  }
  if (input.category !== undefined) {
    const category = cleanOptional(input.category, "category", 120);
    if (category !== existing.category) {
      updates.category = category;
      diff.category = { from: existing.category, to: category };
    }
  }
  if (input.aggregation !== undefined) {
    const aggregation = parseAggregation(input.aggregation);
    if (aggregation !== existing.aggregation) {
      updates.aggregation = aggregation;
      diff.aggregation = { from: existing.aggregation, to: aggregation };
    }
  }
  if (input.targetValue !== undefined) {
    const targetValue = parseOptionalTargetValue(input.targetValue, kind);
    const existingTarget = parseNumeric(existing.targetValue);
    if (targetValue !== existingTarget) {
      updates.targetValue = targetValue === null ? null : String(targetValue);
      diff.targetValue = { from: existingTarget, to: targetValue };
    }
  }
  if (input.isActive !== undefined) {
    const isActive = Boolean(input.isActive);
    if (isActive !== existing.isActive) {
      updates.isActive = isActive;
      diff.isActive = { from: existing.isActive, to: isActive };
    }
  }

  if (Object.keys(updates).length === 0) return toMetricView(existing);

  updates.updatedAt = new Date();
  updates.updatedBy = actor.userId;

  const updatedRows = await db
    .update(metrics)
    .set(updates)
    .where(eq(metrics.id, metricId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that metric.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "metric.update",
    entityType: "metric",
    entityId: metricId,
    diff,
  });

  const latestByMetric = await latestReadingsFor([metricId]);
  return toMetricView(updated, latestByMetric.get(metricId) ?? null);
}

export async function archiveMetric(actor: Actor, metricId: string): Promise<MetricView> {
  const existing = await getRawMetric(metricId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const now = new Date();
  const updatedRows = await db
    .update(metrics)
    .set({ archivedAt: now, updatedAt: now, updatedBy: actor.userId })
    .where(eq(metrics.id, metricId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that metric.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "metric.archive",
    entityType: "metric",
    entityId: metricId,
    diff: { name: existing.name, archived: true },
  });

  return toMetricView(updated);
}

export async function addReading(
  actor: Actor,
  metricId: string,
  input: AddReadingInput,
): Promise<ReadingView> {
  const metric = await getRawMetric(metricId);
  await requirePropertyAccess(actor, metric.propertyId, "editor", "write");

  const value = parseMetricValue(input.value, "value", metric.kind);
  const recordedOn = parseDateOnly(input.recordedOn, "recordedOn");
  const notes = cleanOptional(input.notes, "notes", 2000);

  const inserted = await db
    .insert(metricReadings)
    .values({
      metricId: metric.id,
      propertyId: metric.propertyId,
      value: String(value),
      recordedOn,
      notes,
      createdBy: actor.userId,
    })
    .returning();
  const reading = inserted[0];
  if (!reading) throw new Error("Reading insert returned no row");

  await writeAudit(actor, {
    propertyId: metric.propertyId,
    action: "metric_reading.create",
    entityType: "metric",
    entityId: metric.id,
    diff: { readingId: reading.id, value, recordedOn },
  });

  return toReadingView(reading);
}

export async function updateReading(
  actor: Actor,
  metricId: string,
  readingId: string,
  input: UpdateReadingInput,
): Promise<ReadingView> {
  const metric = await getRawMetric(metricId);
  await requirePropertyAccess(actor, metric.propertyId, "editor", "write");

  if (!readingId || !isUuid(readingId)) {
    throw new NotFoundError("We couldn't find that reading.");
  }
  const existingRows = await db
    .select()
    .from(metricReadings)
    .where(
      and(
        eq(metricReadings.id, readingId),
        eq(metricReadings.metricId, metric.id),
        eq(metricReadings.propertyId, metric.propertyId),
      ),
    )
    .limit(1);
  const existing = existingRows[0];
  if (!existing) throw new NotFoundError("We couldn't find that reading.");

  const updates: Partial<typeof metricReadings.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.value !== undefined) {
    const value = parseMetricValue(input.value, "value", metric.kind);
    const previous = parseNumeric(existing.value);
    if (value !== previous) {
      updates.value = String(value);
      diff.value = { from: previous, to: value };
    }
  }
  if (input.recordedOn !== undefined) {
    const recordedOn = parseDateOnly(input.recordedOn, "recordedOn");
    if (recordedOn !== existing.recordedOn) {
      updates.recordedOn = recordedOn;
      diff.recordedOn = { from: existing.recordedOn, to: recordedOn };
    }
  }
  if (input.notes !== undefined) {
    const notes = cleanOptional(input.notes, "notes", 2000);
    if (notes !== existing.notes) {
      updates.notes = notes;
      diff.notes = { from: existing.notes, to: notes };
    }
  }

  if (Object.keys(updates).length === 0) return toReadingView(existing);

  updates.updatedAt = new Date();
  const updatedRows = await db
    .update(metricReadings)
    .set(updates)
    .where(eq(metricReadings.id, readingId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that reading.");

  await writeAudit(actor, {
    propertyId: metric.propertyId,
    action: "metric_reading.update",
    entityType: "metric",
    entityId: metric.id,
    diff: { readingId, ...diff },
  });

  return toReadingView(updated);
}

export async function deleteReading(
  actor: Actor,
  metricId: string,
  readingId: string,
): Promise<ReadingView> {
  const metric = await getRawMetric(metricId);
  await requirePropertyAccess(actor, metric.propertyId, "editor", "write");

  if (!readingId || !isUuid(readingId)) {
    throw new NotFoundError("We couldn't find that reading.");
  }
  const deletedRows = await db
    .delete(metricReadings)
    .where(
      and(
        eq(metricReadings.id, readingId),
        eq(metricReadings.metricId, metric.id),
        eq(metricReadings.propertyId, metric.propertyId),
      ),
    )
    .returning();
  const deleted = deletedRows[0];
  if (!deleted) throw new NotFoundError("We couldn't find that reading.");

  await writeAudit(actor, {
    propertyId: metric.propertyId,
    action: "metric_reading.delete",
    entityType: "metric",
    entityId: metric.id,
    diff: { readingId, removed: toReadingView(deleted) },
  });

  return toReadingView(deleted);
}

export async function listReadings(
  actor: Actor,
  metricId: string,
  query: ListReadingsQuery = {},
): Promise<ReadingView[]> {
  const metric = await getRawMetric(metricId);
  await requirePropertyAccess(actor, metric.propertyId, "viewer", "read");

  const from = parseOptionalDateOnly(query.from, "from");
  const to = parseOptionalDateOnly(query.to, "to");
  if (from && to && from > to) {
    throw new ValidationError("The start date must be on or before the end date.", {
      to: ["Pick an end date on or after the start date."],
    });
  }

  const conditions: SQL[] = [
    eq(metricReadings.metricId, metric.id),
    eq(metricReadings.propertyId, metric.propertyId),
  ];
  if (from) conditions.push(gte(metricReadings.recordedOn, from));
  if (to) conditions.push(lte(metricReadings.recordedOn, to));

  const rows = await db
    .select()
    .from(metricReadings)
    .where(and(...conditions))
    .orderBy(desc(metricReadings.recordedOn), desc(metricReadings.createdAt));

  return rows.map(toReadingView);
}

export async function getMetricSeries(
  actor: Actor,
  metricId: string,
  query: SeriesQuery,
): Promise<SeriesPoint[]> {
  const metric = await getRawMetric(metricId);
  await requirePropertyAccess(actor, metric.propertyId, "viewer", "read");

  const from = parseDateOnly(query.from, "from");
  const to = parseDateOnly(query.to, "to");
  if (from > to) {
    throw new ValidationError("The start date must be on or before the end date.", {
      to: ["Pick an end date on or after the start date."],
    });
  }
  const bucket = parseBucket(query.bucket);

  const rows = await db
    .select()
    .from(metricReadings)
    .where(
      and(
        eq(metricReadings.metricId, metric.id),
        eq(metricReadings.propertyId, metric.propertyId),
        gte(metricReadings.recordedOn, from),
        lte(metricReadings.recordedOn, to),
      ),
    )
    .orderBy(asc(metricReadings.recordedOn), asc(metricReadings.createdAt));

  const valuesByBucket = new Map<string, number[]>();
  for (const row of rows) {
    const key = bucketStartFor(row.recordedOn, bucket);
    const value = parseNumeric(row.value);
    if (value === null) continue;
    const list = valuesByBucket.get(key) ?? [];
    list.push(value);
    valuesByBucket.set(key, list);
  }

  const series: SeriesPoint[] = [];
  let cursor = bucketStartFor(from, bucket);
  while (cursor <= to) {
    if (series.length >= MAX_SERIES_BUCKETS) {
      throw new ValidationError("That date range is too large for this bucket size.", {
        bucket: ["Choose a larger bucket or a shorter range."],
      });
    }
    const values = valuesByBucket.get(cursor) ?? [];
    const aggregated = aggregateReadings(values, metric.aggregation);
    series.push({
      bucketStart: cursor,
      value:
        aggregated === null
          ? null
          : metric.kind === "currency"
            ? roundCurrency(aggregated)
            : aggregated,
    });
    cursor = nextBucketStart(cursor, bucket);
  }

  return series;
}
