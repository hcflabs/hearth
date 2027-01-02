import { ZipArchive } from "archiver";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { attachments } from "@/server/db/schema/attachments";
import { auditEvents } from "@/server/db/schema/audit";
import { datasetRows, datasets, type DatasetColumn } from "@/server/db/schema/datasets";
import {
  itemCategories,
  itemFieldDefinitions,
  itemLinks,
  itemLoans,
  items,
  locations,
  maintenanceLogs,
  maintenancePlans,
  type ItemCondition,
  type ItemFieldType,
  type ItemRelation,
  type ItemStatus,
  type MaintenanceIntervalUnit,
  type MaintenanceTriggerType,
} from "@/server/db/schema/inventory";
import {
  metricReadings,
  metrics,
  type MetricAggregation,
  type MetricKind,
} from "@/server/db/schema/metrics";
import {
  projectExpenses,
  projects,
  tasks,
  type ProjectPriority,
  type ProjectStatus,
  type TaskStatus,
} from "@/server/db/schema/projects";
import {
  properties,
  type PropertyKind,
} from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { ValidationError } from "@/server/http/errors";
import { readStoredFile } from "@/server/storage/files";
import { parseColumns, validateDatasetRow } from "@/server/validation/datasets";
import { loadRecordForActor } from "../recordAccess";
import type { ApiTokenScope } from "@/server/auth/scopes";
import { writeAudit } from "../audit";
import { getProperty } from "../properties";

export const BUNDLE_SCHEMA_VERSION = 1 as const;

export type BundleRecord = Record<string, unknown>;

export interface Bundle {
  schemaVersion: 1;
  exportedAt: string;
  property: BundleRecord;
  locations: BundleRecord[];
  categories: BundleRecord[];
  items: BundleRecord[];
  itemLoans: BundleRecord[];
  itemLinks: BundleRecord[];
  itemFieldDefinitions: BundleRecord[];
  maintenancePlans: BundleRecord[];
  maintenanceLogs: BundleRecord[];
  projects: BundleRecord[];
  tasks: BundleRecord[];
  expenses: BundleRecord[];
  metrics: BundleRecord[];
  readings: BundleRecord[];
  datasets: BundleRecord[];
  datasetRows: BundleRecord[];
  attachments: BundleRecord[];
}

export interface ExportBundleOptions {
  includeAttachmentsZip?: boolean;
}

export interface ImportBundleOptions {
  updateProperty?: boolean;
  onConflict?: "skip" | "update";
}

export interface BundleCounts {
  inserted: number;
  updated: number;
  skipped: number;
}

export interface ImportBundleResult {
  counts: Record<string, BundleCounts>;
}

const SECTION_KEYS = [
  "locations",
  "categories",
  "items",
  "itemLoans",
  "itemLinks",
  "itemFieldDefinitions",
  "maintenancePlans",
  "maintenanceLogs",
  "projects",
  "tasks",
  "expenses",
  "metrics",
  "readings",
  "datasets",
  "datasetRows",
  "attachments",
] as const;

const BUNDLE_READ_SCOPES: readonly ApiTokenScope[] = [
  "read:property",
  "read:location",
  "read:category",
  "read:item",
  "read:loan",
  "read:item_link",
  "read:field_definition",
  "read:maintenance_plan",
  "read:maintenance_log",
  "read:project",
  "read:task",
  "read:expense",
  "read:metric",
  "read:metric_reading",
  "read:dataset",
  "read:dataset_row",
  "read:attachment",
];

const BUNDLE_WRITE_SCOPES: readonly ApiTokenScope[] = [
  "write:property",
  "write:location",
  "write:category",
  "write:item",
  "write:loan",
  "write:item_link",
  "write:field_definition",
  "write:maintenance_plan",
  "write:maintenance_log",
  "write:project",
  "write:task",
  "write:expense",
  "write:metric",
  "write:metric_reading",
  "write:dataset",
  "write:dataset_row",
  "write:attachment",
];

const PROPERTY_KINDS: readonly PropertyKind[] = [
  "primary_residence",
  "rental",
  "secondary",
  "land",
  "storage",
  "vehicle",
  "other",
];

const ITEM_CONDITIONS: readonly ItemCondition[] = ["new", "good", "fair", "poor", "unknown"];
const ITEM_STATUSES: readonly ItemStatus[] = ["owned", "loaned", "sold", "disposed", "lost"];
const FIELD_TYPES: readonly ItemFieldType[] = ["text", "number", "date", "boolean", "select"];
const ITEM_RELATIONS: readonly ItemRelation[] = [
  "accessory_of",
  "component_of",
  "spare_for",
  "related",
];
const INTERVAL_UNITS: readonly MaintenanceIntervalUnit[] = [
  "days",
  "weeks",
  "months",
  "years",
  "miles",
  "kilometers",
];
const TRIGGER_TYPES: readonly MaintenanceTriggerType[] = ["time", "mileage", "manual"];
const PROJECT_STATUSES: readonly ProjectStatus[] = [
  "planned",
  "active",
  "on_hold",
  "completed",
  "cancelled",
];
const PROJECT_PRIORITIES: readonly ProjectPriority[] = ["low", "medium", "high", "urgent"];
const TASK_STATUSES: readonly TaskStatus[] = ["todo", "in_progress", "blocked", "done"];
const METRIC_KINDS: readonly MetricKind[] = ["measurement", "currency", "count", "ratio"];
const AGGREGATIONS: readonly MetricAggregation[] = ["sum", "avg", "last", "max", "min"];

function jsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Makes an attachment storage key safe to use as a zip entry path. Traversal
 * segments, absolute prefixes, backslashes, control characters, and anything
 * outside `[A-Za-z0-9._-]` are stripped so the result always stays under
 * `uploads/`. Returns null when nothing safe remains.
 */
export function sanitizeAttachmentPath(storageKey: string): string | null {
  if (typeof storageKey !== "string") return null;
  const cleaned = storageKey.replace(/\\/g, "/").replace(/[\u0000-\u001f\u007f]/g, "");
  const segments = cleaned
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment && segment !== "." && segment !== "..");
  const safe: string[] = [];
  for (const segment of segments) {
    const part = segment.replace(/[^A-Za-z0-9._-]/g, "_");
    if (!part || part === "." || part === "..") continue;
    safe.push(part);
  }
  if (safe.length === 0) return null;
  const joined = safe.join("/");
  return joined.length > 280 ? joined.slice(-280) : joined;
}

async function buildAttachmentZip(
  bundle: Bundle,
): Promise<{ stream: NodeJS.ReadableStream; manifest: Bundle }> {
  const archive = new ZipArchive({ zlib: { level: 9 } });
  const files: { name: string; data: Buffer }[] = [];
  const usedPaths = new Set<string>();
  const manifestAttachments: BundleRecord[] = [];

  for (const attachment of bundle.attachments) {
    const storageKey = typeof attachment.storageKey === "string" ? attachment.storageKey : "";
    const safeKey = sanitizeAttachmentPath(storageKey);
    let archivePath: string | null = null;

    if (safeKey && !usedPaths.has(safeKey)) {
      try {
        const data = await readStoredFile(storageKey);
        files.push({ name: safeKey, data });
        usedPaths.add(safeKey);
        archivePath = `uploads/${safeKey}`;
      } catch {
        // Missing or unsafe-on-disk files are listed in the manifest without a
        // binary entry instead of failing the whole export.
      }
    }

    manifestAttachments.push({ ...attachment, archivePath });
  }

  const manifest: Bundle = { ...bundle, attachments: manifestAttachments };
  archive.append(JSON.stringify(manifest, null, 2), { name: "manifest.json" });
  for (const file of files) {
    archive.append(file.data, { name: `uploads/${file.name}` });
  }
  void archive.finalize();

  return { stream: archive as unknown as NodeJS.ReadableStream, manifest };
}

function countRows(bundle: Bundle): number {
  return SECTION_KEYS.reduce((total, key) => total + bundle[key].length, 0);
}

/**
 * Exports every property-scoped table as a versioned JSON bundle. Property
 * access is required; secrets, password hashes, tokens, and audit diffs are
 * never included. When `includeAttachmentsZip` is set, attachment binaries are
 * streamed into a zip alongside a manifest with sanitized relative paths.
 */
export async function exportBundle(
  actor: Actor,
  propertyId: string,
  options: ExportBundleOptions = {},
): Promise<{ bundle: Bundle; zip?: NodeJS.ReadableStream }> {
  await loadRecordForActor(actor, "property", propertyId, "read", {
    requiredScopes: BUNDLE_READ_SCOPES,
  });
  const property = await getProperty(actor, propertyId);

  const [
    locationRows,
    categoryRows,
    itemRows,
    loanRows,
    linkRows,
    fieldDefinitionRows,
    planRows,
    logRows,
    projectRows,
    taskRows,
    expenseRows,
    metricRows,
    readingRows,
    datasetRowsList,
    datasetRowRows,
    attachmentRows,
  ] = await Promise.all([
    db
      .select()
      .from(locations)
      .where(eq(locations.propertyId, propertyId))
      .orderBy(asc(locations.sortOrder), asc(locations.createdAt), asc(locations.id)),
    db
      .select()
      .from(itemCategories)
      .where(eq(itemCategories.propertyId, propertyId))
      .orderBy(asc(itemCategories.sortOrder), asc(itemCategories.createdAt), asc(itemCategories.id)),
    db
      .select()
      .from(items)
      .where(and(eq(items.propertyId, propertyId), isNull(items.archivedAt)))
      .orderBy(asc(items.createdAt), asc(items.id)),
    db
      .select()
      .from(itemLoans)
      .where(eq(itemLoans.propertyId, propertyId))
      .orderBy(asc(itemLoans.loanedOn), asc(itemLoans.id)),
    db
      .select()
      .from(itemLinks)
      .where(eq(itemLinks.propertyId, propertyId))
      .orderBy(asc(itemLinks.createdAt), asc(itemLinks.id)),
    db
      .select()
      .from(itemFieldDefinitions)
      .where(eq(itemFieldDefinitions.propertyId, propertyId))
      .orderBy(asc(itemFieldDefinitions.sortOrder), asc(itemFieldDefinitions.id)),
    db
      .select()
      .from(maintenancePlans)
      .where(and(eq(maintenancePlans.propertyId, propertyId), isNull(maintenancePlans.archivedAt)))
      .orderBy(asc(maintenancePlans.createdAt), asc(maintenancePlans.id)),
    db
      .select()
      .from(maintenanceLogs)
      .where(eq(maintenanceLogs.propertyId, propertyId))
      .orderBy(asc(maintenanceLogs.performedOn), asc(maintenanceLogs.id)),
    db
      .select()
      .from(projects)
      .where(and(eq(projects.propertyId, propertyId), isNull(projects.archivedAt)))
      .orderBy(asc(projects.createdAt), asc(projects.id)),
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.propertyId, propertyId), isNull(tasks.archivedAt)))
      .orderBy(asc(tasks.createdAt), asc(tasks.id)),
    db
      .select()
      .from(projectExpenses)
      .where(eq(projectExpenses.propertyId, propertyId))
      .orderBy(asc(projectExpenses.incurredOn), asc(projectExpenses.id)),
    db
      .select()
      .from(metrics)
      .where(and(eq(metrics.propertyId, propertyId), isNull(metrics.archivedAt)))
      .orderBy(asc(metrics.createdAt), asc(metrics.id)),
    db
      .select()
      .from(metricReadings)
      .where(eq(metricReadings.propertyId, propertyId))
      .orderBy(asc(metricReadings.recordedOn), asc(metricReadings.id)),
    db
      .select()
      .from(datasets)
      .where(and(eq(datasets.propertyId, propertyId), isNull(datasets.archivedAt)))
      .orderBy(asc(datasets.createdAt), asc(datasets.id)),
    db
      .select()
      .from(datasetRows)
      .where(and(eq(datasetRows.propertyId, propertyId), isNull(datasetRows.archivedAt)))
      .orderBy(asc(datasetRows.createdAt), asc(datasetRows.id)),
    db
      .select()
      .from(attachments)
      .where(eq(attachments.propertyId, propertyId))
      .orderBy(asc(attachments.createdAt), asc(attachments.id)),
  ]);

  const bundle: Bundle = {
    schemaVersion: BUNDLE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    property: {
      id: property.id,
      slug: property.slug,
      name: property.name,
      kind: property.kind,
      addressLine1: property.addressLine1,
      addressLine2: property.addressLine2,
      city: property.city,
      region: property.region,
      postalCode: property.postalCode,
      country: property.country,
      timezone: property.timezone,
      currency: property.currency,
      notes: property.notes,
    },
    locations: jsonSafe(locationRows),
    categories: jsonSafe(categoryRows),
    items: jsonSafe(itemRows),
    itemLoans: jsonSafe(loanRows),
    itemLinks: jsonSafe(linkRows),
    itemFieldDefinitions: jsonSafe(fieldDefinitionRows),
    maintenancePlans: jsonSafe(planRows),
    maintenanceLogs: jsonSafe(logRows),
    projects: jsonSafe(projectRows),
    tasks: jsonSafe(taskRows),
    expenses: jsonSafe(expenseRows),
    metrics: jsonSafe(metricRows),
    readings: jsonSafe(readingRows),
    datasets: jsonSafe(datasetRowsList),
    datasetRows: jsonSafe(datasetRowRows),
    attachments: jsonSafe(attachmentRows).map((row) => ({
      ...row,
      downloadUrl: `/api/v1/attachments/${String((row as BundleRecord).id)}`,
    })),
  };

  await writeAudit(actor, {
    propertyId,
    action: "export.bundle",
    entityType: "property",
    entityId: propertyId,
    diff: {
      includeAttachmentsZip: Boolean(options.includeAttachmentsZip),
      rows: countRows(bundle),
    },
  });

  if (!options.includeAttachmentsZip) {
    return { bundle };
  }

  const { stream } = await buildAttachmentZip(bundle);
  return { bundle, zip: stream };
}

function assertBundleShape(input: unknown): Bundle {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ValidationError("That bundle couldn't be read.");
  }
  const raw = input as Record<string, unknown>;
  if (raw.schemaVersion !== BUNDLE_SCHEMA_VERSION) {
    throw new ValidationError(
      `This bundle version isn't supported. Expected schemaVersion ${BUNDLE_SCHEMA_VERSION}.`,
    );
  }
  if (!raw.property || typeof raw.property !== "object" || Array.isArray(raw.property)) {
    throw new ValidationError("This bundle is missing its property block.");
  }
  for (const key of SECTION_KEYS) {
    const value = raw[key];
    if (!Array.isArray(value)) {
      throw new ValidationError(`This bundle is missing its ${key} list.`);
    }
    value.forEach((entry, index) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        throw new ValidationError(`Entry ${index + 1} in ${key} isn't a valid record.`);
      }
    });
  }
  const bundle = raw as unknown as Bundle;
  const totalRows = countRows(bundle);
  if (totalRows > config.IMPORT_MAX_ROWS) {
    throw new ValidationError(
      `This bundle has more than the import limit of ${config.IMPORT_MAX_ROWS} rows.`,
    );
  }
  return bundle;
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`This bundle has a record missing its ${field}.`);
  }
  return value;
}

function optionalText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value;
}

function trimmedOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function toInt(value: unknown, fallback: number | null = null): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  return fallback;
}

function toNumberText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed !== "" && Number.isFinite(Number(trimmed))) return trimmed;
  }
  return null;
}

function toBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

function toDateOnly(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) return null;
  return trimmed;
}

function requireDateOnly(value: unknown, field: string): string {
  const date = toDateOnly(value);
  if (!date) throw new ValidationError(`This bundle has a record missing a valid ${field}.`);
  return date;
}

function toTimestamp(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  const parsed = new Date(value as string | number | Date);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toTextArray(value: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(value)) return fallback;
  return value.filter((entry): entry is string => typeof entry === "string");
}

function toJsonObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function enumOr<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new ValidationError(`This bundle has a record with an unsupported ${field}.`);
}

function enumOrFallback<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
  field: string,
): T {
  if (value === null || value === undefined || value === "") return fallback;
  return enumOr(value, allowed, field);
}

function optionalEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T | null {
  if (value === null || value === undefined || value === "") return null;
  return enumOr(value, allowed, field);
}

function emptyCounts(): Record<string, BundleCounts> {
  const counts: Record<string, BundleCounts> = { property: { inserted: 0, updated: 0, skipped: 0 } };
  for (const key of SECTION_KEYS) {
    counts[key] = { inserted: 0, updated: 0, skipped: 0 };
  }
  return counts;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function propertyInputFromBundle(property: BundleRecord): Partial<typeof properties.$inferInsert> {
  const updates: Partial<typeof properties.$inferInsert> = {};
  if (property.name !== undefined) {
    if (typeof property.name !== "string" || !property.name.trim()) {
      throw new ValidationError("The bundle's property name is missing or empty.");
    }
    updates.name = property.name.trim().slice(0, 160);
  }
  if (property.kind !== undefined) {
    updates.kind = enumOr(property.kind, PROPERTY_KINDS, "property kind");
  }
  if (property.currency !== undefined) {
    if (typeof property.currency !== "string") {
      throw new ValidationError("The bundle's property currency isn't valid.");
    }
    const currency = property.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new ValidationError("The bundle's property currency isn't valid.");
    }
    updates.currency = currency;
  }
  if (property.timezone !== undefined) {
    if (property.timezone === null) {
      updates.timezone = null;
    } else if (typeof property.timezone !== "string") {
      throw new ValidationError("The bundle's property timezone isn't valid.");
    } else {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: property.timezone });
      } catch {
        throw new ValidationError("The bundle's property timezone isn't valid.");
      }
      updates.timezone = property.timezone;
    }
  }
  const optionalFields = [
    ["addressLine1", "addressLine1"],
    ["addressLine2", "addressLine2"],
    ["city", "city"],
    ["region", "region"],
    ["postalCode", "postalCode"],
    ["country", "country"],
    ["notes", "notes"],
  ] as const;
  for (const [key] of optionalFields) {
    const value = property[key];
    if (value === undefined) continue;
    if (value === null) {
      updates[key] = null;
    } else if (typeof value === "string") {
      const trimmed = value.trim();
      updates[key] = trimmed ? trimmed : null;
    }
  }
  return updates;
}

async function importLocations(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  update: boolean,
  counts: BundleCounts,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const parentUpdates: { newId: string; oldParentId: string }[] = [];
  for (const row of rows) {
    const oldId = requireText(row.id, "id");
    const name = requireText(row.name, "name");
    const values = {
      name,
      kind: optionalText(row.kind),
      notes: optionalText(row.notes),
      sortOrder: toInt(row.sortOrder, 0) ?? 0,
    };
    const existing = await tx
      .select({ id: locations.id })
      .from(locations)
      .where(and(eq(locations.propertyId, propertyId), eq(locations.name, name)))
      .limit(1);
    if (existing[0]) {
      map.set(oldId, existing[0].id);
      if (update) {
        await tx
          .update(locations)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(locations.id, existing[0].id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      const inserted = await tx
        .insert(locations)
        .values({ propertyId, ...values })
        .returning({ id: locations.id });
      map.set(oldId, inserted[0]!.id);
      counts.inserted += 1;
    }
    if (typeof row.parentId === "string" && row.parentId) {
      parentUpdates.push({ newId: map.get(oldId)!, oldParentId: row.parentId });
    }
  }
  for (const updateRow of parentUpdates) {
    const parentId = map.get(updateRow.oldParentId) ?? null;
    if (parentId) {
      await tx
        .update(locations)
        .set({ parentId })
        .where(eq(locations.id, updateRow.newId));
    }
  }
  return map;
}

async function importCategories(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  update: boolean,
  counts: BundleCounts,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const row of rows) {
    const oldId = requireText(row.id, "id");
    const name = requireText(row.name, "name");
    const values = {
      name,
      description: optionalText(row.description),
      color: optionalText(row.color),
      sortOrder: toInt(row.sortOrder, 0) ?? 0,
    };
    const existing = await tx
      .select({ id: itemCategories.id })
      .from(itemCategories)
      .where(and(eq(itemCategories.propertyId, propertyId), eq(itemCategories.name, name)))
      .limit(1);
    if (existing[0]) {
      map.set(oldId, existing[0].id);
      if (update) {
        await tx
          .update(itemCategories)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(itemCategories.id, existing[0].id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      const inserted = await tx
        .insert(itemCategories)
        .values({ propertyId, ...values })
        .returning({ id: itemCategories.id });
      map.set(oldId, inserted[0]!.id);
      counts.inserted += 1;
    }
  }
  return map;
}

async function importFieldDefinitions(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  update: boolean,
  counts: BundleCounts,
) {
  for (const row of rows) {
    const key = requireText(row.key, "key");
    const scope =
      typeof row.scope === "string" && row.scope.trim().length > 0
        ? row.scope.trim().toLowerCase()
        : null;
    const values = {
      label: requireText(row.label, "label"),
      type: enumOr(row.type, FIELD_TYPES, "field type"),
      options: Array.isArray(row.options) ? toTextArray(row.options) : null,
      scope,
      defaultValue: row.defaultValue ?? null,
      validationRules:
        row.validationRules && typeof row.validationRules === "object" && !Array.isArray(row.validationRules)
          ? (row.validationRules as Record<string, unknown>)
          : null,
      required: toBool(row.required, false),
      sortOrder: toInt(row.sortOrder, 0) ?? 0,
    };
    const existing = await tx
      .select({ id: itemFieldDefinitions.id })
      .from(itemFieldDefinitions)
      .where(
        and(
          eq(itemFieldDefinitions.propertyId, propertyId),
          eq(itemFieldDefinitions.key, key),
          scope === null
            ? isNull(itemFieldDefinitions.scope)
            : eq(itemFieldDefinitions.scope, scope),
        ),
      )
      .limit(1);
    if (existing[0]) {
      if (update) {
        await tx
          .update(itemFieldDefinitions)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(itemFieldDefinitions.id, existing[0].id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      await tx.insert(itemFieldDefinitions).values({ propertyId, key, ...values });
      counts.inserted += 1;
    }
  }
}

async function importItems(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  locationMap: Map<string, string>,
  categoryMap: Map<string, string>,
  update: boolean,
  counts: BundleCounts,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const parentUpdates: { newId: string; oldParentId: string }[] = [];
  for (const row of rows) {
    const oldId = requireText(row.id, "id");
    const name = requireText(row.name, "name");
    const externalId = trimmedOrNull(row.externalId);
    const assetTag = trimmedOrNull(row.assetTag);
    const locationId =
      typeof row.locationId === "string" ? (locationMap.get(row.locationId) ?? null) : null;
    const categoryId =
      typeof row.categoryId === "string" ? (categoryMap.get(row.categoryId) ?? null) : null;

    const values = {
      locationId,
      categoryId,
      name,
      description: optionalText(row.description),
      notes: optionalText(row.notes),
      quantity: toNumberText(row.quantity) ?? "1",
      unit: optionalText(row.unit),
      condition: enumOrFallback(row.condition, ITEM_CONDITIONS, "unknown", "item condition"),
      status: enumOrFallback(row.status, ITEM_STATUSES, "owned", "item status"),
      serialNumber: optionalText(row.serialNumber),
      sku: optionalText(row.sku),
      barcode: optionalText(row.barcode),
      assetTag,
      model: optionalText(row.model),
      modelYear: toInt(row.modelYear),
      manufacturer: optionalText(row.manufacturer),
      brand: optionalText(row.brand),
      purchaseDate: toDateOnly(row.purchaseDate),
      purchaseCostCents: toInt(row.purchaseCostCents),
      purchaseVendor: optionalText(row.purchaseVendor),
      receiptNumber: optionalText(row.receiptNumber),
      currentValueCents: toInt(row.currentValueCents),
      valuationDate: toDateOnly(row.valuationDate),
      replacementCostCents: toInt(row.replacementCostCents),
      insuredValueCents: toInt(row.insuredValueCents),
      warrantyExpiresOn: toDateOnly(row.warrantyExpiresOn),
      warrantyProvider: optionalText(row.warrantyProvider),
      warrantyNotes: optionalText(row.warrantyNotes),
      expiresOn: toDateOnly(row.expiresOn),
      reorderPoint: toNumberText(row.reorderPoint),
      tags: toTextArray(row.tags),
      customFields: toJsonObject(row.customFields),
      externalId,
    };

    let existingId: string | null = null;
    if (externalId) {
      const found = await tx
        .select({ id: items.id })
        .from(items)
        .where(and(eq(items.propertyId, propertyId), eq(items.externalId, externalId)))
        .limit(1);
      existingId = found[0]?.id ?? null;
    }
    if (!existingId && assetTag) {
      const found = await tx
        .select({ id: items.id })
        .from(items)
        .where(and(eq(items.propertyId, propertyId), eq(items.assetTag, assetTag)))
        .limit(1);
      existingId = found[0]?.id ?? null;
    }
    if (!existingId) {
      const found = await tx
        .select({ id: items.id })
        .from(items)
        .where(and(eq(items.propertyId, propertyId), eq(items.name, name)))
        .limit(1);
      existingId = found[0]?.id ?? null;
    }

    if (existingId) {
      map.set(oldId, existingId);
      if (update) {
        await tx
          .update(items)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(items.id, existingId));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      const inserted = await tx
        .insert(items)
        .values({ propertyId, ...values })
        .returning({ id: items.id });
      map.set(oldId, inserted[0]!.id);
      counts.inserted += 1;
    }
    if (typeof row.parentItemId === "string" && row.parentItemId) {
      parentUpdates.push({ newId: map.get(oldId)!, oldParentId: row.parentItemId });
    }
  }
  for (const updateRow of parentUpdates) {
    const parentItemId = map.get(updateRow.oldParentId) ?? null;
    if (parentItemId) {
      await tx.update(items).set({ parentItemId }).where(eq(items.id, updateRow.newId));
    }
  }
  return map;
}

async function importPlans(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  itemMap: Map<string, string>,
  update: boolean,
  counts: BundleCounts,
) {
  for (const row of rows) {
    const name = requireText(row.name, "name");
    const oldItemId = requireText(row.itemId, "item reference");
    const itemId = itemMap.get(oldItemId);
    if (!itemId) {
      throw new ValidationError("A maintenance plan points to an item that isn't in this bundle.");
    }
    const externalId = trimmedOrNull(row.externalId);
    const values = {
      itemId,
      name,
      triggerType: optionalEnum(row.triggerType, TRIGGER_TYPES, "maintenance trigger type") ?? "time",
      instructions: optionalText(row.instructions),
      partsNeeded: Array.isArray(row.partsNeeded) ? toTextArray(row.partsNeeded) : null,
      provider: optionalText(row.provider),
      contact: optionalText(row.contact),
      intervalValue: toInt(row.intervalValue),
      intervalUnit: optionalEnum(row.intervalUnit, INTERVAL_UNITS, "maintenance interval unit"),
      lastPerformedOn: toDateOnly(row.lastPerformedOn),
      nextDueOn: toDateOnly(row.nextDueOn),
      estimatedCostCents: toInt(row.estimatedCostCents),
      isActive: toBool(row.isActive, true),
      externalId,
    };

    let existingId: string | null = null;
    if (externalId) {
      const found = await tx
        .select({ id: maintenancePlans.id })
        .from(maintenancePlans)
        .where(
          and(
            eq(maintenancePlans.propertyId, propertyId),
            eq(maintenancePlans.externalId, externalId),
          ),
        )
        .limit(1);
      existingId = found[0]?.id ?? null;
    }
    if (!existingId) {
      const found = await tx
        .select({ id: maintenancePlans.id })
        .from(maintenancePlans)
        .where(
          and(
            eq(maintenancePlans.propertyId, propertyId),
            eq(maintenancePlans.itemId, itemId),
            eq(maintenancePlans.name, name),
          ),
        )
        .limit(1);
      existingId = found[0]?.id ?? null;
    }

    if (existingId) {
      if (update) {
        await tx
          .update(maintenancePlans)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(maintenancePlans.id, existingId));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      await tx.insert(maintenancePlans).values({ propertyId, ...values });
      counts.inserted += 1;
    }
  }
}

async function importLogs(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  itemMap: Map<string, string>,
  planMap: Map<string, string>,
  update: boolean,
  counts: BundleCounts,
) {
  for (const row of rows) {
    const oldItemId = requireText(row.itemId, "item reference");
    const itemId = itemMap.get(oldItemId);
    if (!itemId) {
      throw new ValidationError("A maintenance log points to an item that isn't in this bundle.");
    }
    const planId = typeof row.planId === "string" ? (planMap.get(row.planId) ?? null) : null;
    const performedOn = requireDateOnly(row.performedOn, "performed date");
    const costCents = toInt(row.costCents);
    const notes = optionalText(row.notes);
    const values = { planId, itemId, performedOn, costCents, notes };

    const candidates = await tx
      .select({ id: maintenanceLogs.id, costCents: maintenanceLogs.costCents, notes: maintenanceLogs.notes })
      .from(maintenanceLogs)
      .where(
        and(
          eq(maintenanceLogs.propertyId, propertyId),
          eq(maintenanceLogs.itemId, itemId),
          eq(maintenanceLogs.performedOn, performedOn),
        ),
      );
    const existing = candidates.find(
      (candidate) => candidate.costCents === costCents && candidate.notes === notes,
    );
    if (existing) {
      if (update) {
        await tx.update(maintenanceLogs).set({ planId }).where(eq(maintenanceLogs.id, existing.id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      await tx.insert(maintenanceLogs).values({ propertyId, ...values });
      counts.inserted += 1;
    }
  }
}

async function importLoans(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  itemMap: Map<string, string>,
  update: boolean,
  counts: BundleCounts,
) {
  for (const row of rows) {
    const oldItemId = requireText(row.itemId, "item reference");
    const itemId = itemMap.get(oldItemId);
    if (!itemId) {
      throw new ValidationError("An item loan points to an item that isn't in this bundle.");
    }
    const borrowerName = requireText(row.borrowerName, "borrower name");
    const loanedOn = requireDateOnly(row.loanedOn, "loan date");
    const values = {
      itemId,
      borrowerName,
      borrowerContact: optionalText(row.borrowerContact),
      loanedOn,
      dueOn: toDateOnly(row.dueOn),
      returnedOn: toDateOnly(row.returnedOn),
      notes: optionalText(row.notes),
    };
    const existingRows = await tx
      .select({ id: itemLoans.id })
      .from(itemLoans)
      .where(
        and(
          eq(itemLoans.propertyId, propertyId),
          eq(itemLoans.itemId, itemId),
          eq(itemLoans.loanedOn, loanedOn),
          eq(itemLoans.borrowerName, borrowerName),
        ),
      )
      .limit(1);
    if (existingRows[0]) {
      if (update) {
        await tx.update(itemLoans).set(values).where(eq(itemLoans.id, existingRows[0].id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      await tx.insert(itemLoans).values({ propertyId, ...values });
      counts.inserted += 1;
    }
  }
}

async function importLinks(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  itemMap: Map<string, string>,
  update: boolean,
  counts: BundleCounts,
) {
  for (const row of rows) {
    const itemId = itemMap.get(requireText(row.itemId, "item reference"));
    const relatedItemId = itemMap.get(requireText(row.relatedItemId, "related item reference"));
    if (!itemId || !relatedItemId) {
      throw new ValidationError("An item link points to an item that isn't in this bundle.");
    }
    const relation = enumOr(row.relation, ITEM_RELATIONS, "item link relation");
    const notes = optionalText(row.notes);
    const existingRows = await tx
      .select({ id: itemLinks.id })
      .from(itemLinks)
      .where(
        and(
          eq(itemLinks.propertyId, propertyId),
          eq(itemLinks.itemId, itemId),
          eq(itemLinks.relatedItemId, relatedItemId),
          eq(itemLinks.relation, relation),
        ),
      )
      .limit(1);
    if (existingRows[0]) {
      if (update) {
        await tx.update(itemLinks).set({ notes }).where(eq(itemLinks.id, existingRows[0].id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      await tx.insert(itemLinks).values({ propertyId, itemId, relatedItemId, relation, notes });
      counts.inserted += 1;
    }
  }
}

async function importProjects(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  update: boolean,
  counts: BundleCounts,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const row of rows) {
    const oldId = requireText(row.id, "id");
    const name = requireText(row.name, "name");
    const externalId = trimmedOrNull(row.externalId);
    const values = {
      name,
      description: optionalText(row.description),
      status: enumOrFallback(row.status, PROJECT_STATUSES, "planned", "project status"),
      priority: enumOrFallback(row.priority, PROJECT_PRIORITIES, "medium", "project priority"),
      budgetCents: toInt(row.budgetCents),
      startDate: toDateOnly(row.startDate),
      targetDate: toDateOnly(row.targetDate),
      completedAt: toTimestamp(row.completedAt),
      tags: toTextArray(row.tags),
      externalId,
    };
    let existingId: string | null = null;
    if (externalId) {
      const found = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.propertyId, propertyId), eq(projects.externalId, externalId)))
        .limit(1);
      existingId = found[0]?.id ?? null;
    }
    if (!existingId) {
      const found = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.propertyId, propertyId), eq(projects.name, name)))
        .limit(1);
      existingId = found[0]?.id ?? null;
    }
    if (existingId) {
      map.set(oldId, existingId);
      if (update) {
        await tx
          .update(projects)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(projects.id, existingId));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      const inserted = await tx
        .insert(projects)
        .values({ propertyId, ...values })
        .returning({ id: projects.id });
      map.set(oldId, inserted[0]!.id);
      counts.inserted += 1;
    }
  }
  return map;
}

async function importTasks(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  projectMap: Map<string, string>,
  update: boolean,
  counts: BundleCounts,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const row of rows) {
    const oldId = requireText(row.id, "id");
    const title = requireText(row.title, "title");
    const projectId = projectMap.get(requireText(row.projectId, "project reference"));
    if (!projectId) {
      throw new ValidationError("A task points to a project that isn't in this bundle.");
    }
    const values = {
      projectId,
      title,
      description: optionalText(row.description),
      status: enumOrFallback(row.status, TASK_STATUSES, "todo", "task status"),
      dueDate: toDateOnly(row.dueDate),
      estimatedCostCents: toInt(row.estimatedCostCents),
      sortOrder: toInt(row.sortOrder, 0) ?? 0,
      completedAt: toTimestamp(row.completedAt),
    };
    const found = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.propertyId, propertyId),
          eq(tasks.projectId, projectId),
          eq(tasks.title, title),
        ),
      )
      .limit(1);
    if (found[0]) {
      map.set(oldId, found[0].id);
      if (update) {
        await tx
          .update(tasks)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(tasks.id, found[0].id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      const inserted = await tx
        .insert(tasks)
        .values({ propertyId, ...values })
        .returning({ id: tasks.id });
      map.set(oldId, inserted[0]!.id);
      counts.inserted += 1;
    }
  }
  return map;
}

async function importExpenses(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  projectMap: Map<string, string>,
  taskMap: Map<string, string>,
  update: boolean,
  counts: BundleCounts,
) {
  for (const row of rows) {
    const projectId = projectMap.get(requireText(row.projectId, "project reference"));
    if (!projectId) {
      throw new ValidationError("An expense points to a project that isn't in this bundle.");
    }
    const taskId = typeof row.taskId === "string" ? (taskMap.get(row.taskId) ?? null) : null;
    let attachmentId: string | null = null;
    if (typeof row.attachmentId === "string" && row.attachmentId) {
      const found = await tx
        .select({ id: attachments.id })
        .from(attachments)
        .where(
          and(eq(attachments.id, row.attachmentId), eq(attachments.propertyId, propertyId)),
        )
        .limit(1);
      attachmentId = found[0]?.id ?? null;
    }
    const description = requireText(row.description, "expense description");
    const incurredOn = requireDateOnly(row.incurredOn, "expense date");
    const amountCents = toInt(row.amountCents, 0) ?? 0;
    const category = optionalText(row.category);
    const values = { projectId, taskId, description, amountCents, incurredOn, category, attachmentId };
    const found = await tx
      .select({ id: projectExpenses.id })
      .from(projectExpenses)
      .where(
        and(
          eq(projectExpenses.propertyId, propertyId),
          eq(projectExpenses.projectId, projectId),
          eq(projectExpenses.incurredOn, incurredOn),
          eq(projectExpenses.description, description),
          eq(projectExpenses.amountCents, amountCents),
        ),
      )
      .limit(1);
    if (found[0]) {
      if (update) {
        await tx
          .update(projectExpenses)
          .set(values)
          .where(eq(projectExpenses.id, found[0].id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      await tx.insert(projectExpenses).values({ propertyId, ...values });
      counts.inserted += 1;
    }
  }
}

async function importMetrics(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  update: boolean,
  counts: BundleCounts,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const row of rows) {
    const oldId = requireText(row.id, "id");
    const name = requireText(row.name, "name");
    const values = {
      name,
      description: optionalText(row.description),
      kind: enumOr(row.kind, METRIC_KINDS, "metric kind"),
      unit: requireText(row.unit, "metric unit"),
      category: optionalText(row.category),
      aggregation: enumOr(row.aggregation, AGGREGATIONS, "metric aggregation"),
      targetValue: toNumberText(row.targetValue),
      isActive: toBool(row.isActive, true),
    };
    const found = await tx
      .select({ id: metrics.id })
      .from(metrics)
      .where(and(eq(metrics.propertyId, propertyId), eq(metrics.name, name)))
      .limit(1);
    if (found[0]) {
      map.set(oldId, found[0].id);
      if (update) {
        await tx
          .update(metrics)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(metrics.id, found[0].id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      const inserted = await tx
        .insert(metrics)
        .values({ propertyId, ...values })
        .returning({ id: metrics.id });
      map.set(oldId, inserted[0]!.id);
      counts.inserted += 1;
    }
  }
  return map;
}

async function importReadings(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  metricMap: Map<string, string>,
  update: boolean,
  counts: BundleCounts,
) {
  for (const row of rows) {
    const metricId = metricMap.get(requireText(row.metricId, "metric reference"));
    if (!metricId) {
      throw new ValidationError("A reading points to a metric that isn't in this bundle.");
    }
    const value = toNumberText(row.value);
    if (value === null) {
      throw new ValidationError("A reading in this bundle is missing a value.");
    }
    const recordedOn = requireDateOnly(row.recordedOn, "reading date");
    const notes = optionalText(row.notes);
    const candidates = await tx
      .select({ id: metricReadings.id, value: metricReadings.value })
      .from(metricReadings)
      .where(
        and(
          eq(metricReadings.propertyId, propertyId),
          eq(metricReadings.metricId, metricId),
          eq(metricReadings.recordedOn, recordedOn),
        ),
      );
    const existing = candidates.find((candidate) => String(candidate.value) === String(value));
    if (existing) {
      if (update) {
        await tx
          .update(metricReadings)
          .set({ notes, updatedAt: new Date() })
          .where(eq(metricReadings.id, existing.id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      await tx.insert(metricReadings).values({ propertyId, metricId, value, recordedOn, notes });
      counts.inserted += 1;
    }
  }
}

async function importDatasets(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  update: boolean,
  counts: BundleCounts,
): Promise<{ map: Map<string, string>; columns: Map<string, DatasetColumn[]> }> {
  const map = new Map<string, string>();
  const columns = new Map<string, DatasetColumn[]>();
  for (const row of rows) {
    const oldId = requireText(row.id, "id");
    const name = requireText(row.name, "name");
    const parsedColumns = parseColumns(row.columns);
    const found = await tx
      .select({ id: datasets.id, columns: datasets.columns })
      .from(datasets)
      .where(and(eq(datasets.propertyId, propertyId), eq(datasets.name, name)))
      .limit(1);
    if (found[0]) {
      map.set(oldId, found[0].id);
      columns.set(found[0].id, update ? parsedColumns : (found[0].columns ?? parsedColumns));
      if (update) {
        await tx
          .update(datasets)
          .set({
            description: optionalText(row.description),
            columns: parsedColumns,
            updatedAt: new Date(),
          })
          .where(eq(datasets.id, found[0].id));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      const inserted = await tx
        .insert(datasets)
        .values({
          propertyId,
          name,
          description: optionalText(row.description),
          columns: parsedColumns,
        })
        .returning({ id: datasets.id });
      map.set(oldId, inserted[0]!.id);
      columns.set(inserted[0]!.id, parsedColumns);
      counts.inserted += 1;
    }
  }
  return { map, columns };
}

async function importDatasetRows(
  tx: Tx,
  propertyId: string,
  rows: BundleRecord[],
  datasetMap: Map<string, string>,
  columnsByDataset: Map<string, DatasetColumn[]>,
  update: boolean,
  counts: BundleCounts,
) {
  for (const row of rows) {
    const datasetId = datasetMap.get(requireText(row.datasetId, "dataset reference"));
    if (!datasetId) {
      throw new ValidationError("A dataset row points to a dataset that isn't in this bundle.");
    }
    const columns = columnsByDataset.get(datasetId);
    if (!columns) {
      throw new ValidationError("A dataset row points to a dataset with no columns.");
    }
    const data = validateDatasetRow(columns, toJsonObject(row.data) ?? {});
    const externalId = trimmedOrNull(row.externalId);

    let existingId: string | null = null;
    if (externalId) {
      const found = await tx
        .select({ id: datasetRows.id })
        .from(datasetRows)
        .where(
          and(eq(datasetRows.datasetId, datasetId), eq(datasetRows.externalId, externalId)),
        )
        .limit(1);
      existingId = found[0]?.id ?? null;
    }
    if (!existingId) {
      const candidates = await tx
        .select({ id: datasetRows.id, data: datasetRows.data, externalId: datasetRows.externalId })
        .from(datasetRows)
        .where(and(eq(datasetRows.datasetId, datasetId), eq(datasetRows.propertyId, propertyId)));
      const match = candidates.find(
        (candidate) =>
          !externalId &&
          !candidate.externalId &&
          JSON.stringify(candidate.data) === JSON.stringify(data),
      );
      existingId = match?.id ?? null;
    }

    if (existingId) {
      if (update) {
        await tx
          .update(datasetRows)
          .set({ data, externalId, updatedAt: new Date() })
          .where(eq(datasetRows.id, existingId));
        counts.updated += 1;
      } else {
        counts.skipped += 1;
      }
    } else {
      await tx.insert(datasetRows).values({
        datasetId,
        propertyId,
        data,
        externalId,
      });
      counts.inserted += 1;
    }
  }
}

/**
 * Imports a versioned bundle into a property in one transaction. Cross-table
 * references are remapped to the target property; the bundle's `property`
 * block is ignored unless `updateProperty` is set. Attachment metadata is
 * skipped in v1 (binary upload from a zip is deferred). Conflicts on external
 * IDs and natural keys are skipped by default and updated when requested.
 */
export async function importBundle(
  actor: Actor,
  propertyId: string,
  bundleInput: Bundle,
  options: ImportBundleOptions = {},
): Promise<ImportBundleResult> {
  await loadRecordForActor(actor, "property", propertyId, "write", {
    requiredScopes: BUNDLE_WRITE_SCOPES,
  });
  const bundle = assertBundleShape(bundleInput);
  const onConflict: "skip" | "update" = options.onConflict ?? "skip";
  const update = onConflict === "update";

  let propertyUpdates: Partial<typeof properties.$inferInsert> | null = null;
  if (options.updateProperty) {
    await loadRecordForActor(actor, "property", propertyId, "write", {
      minRole: "owner",
      requiredScopes: ["write:property"],
    });
    propertyUpdates = propertyInputFromBundle(bundle.property);
  }

  return db.transaction(async (tx) => {
    const counts = emptyCounts();
    counts.property = {
      inserted: 0,
      updated: options.updateProperty ? 1 : 0,
      skipped: options.updateProperty ? 0 : 1,
    };

    if (propertyUpdates) {
      await tx
        .update(properties)
        .set({ ...propertyUpdates, updatedAt: new Date() })
        .where(eq(properties.id, propertyId));
      await tx.insert(auditEvents).values({
        propertyId,
        actorId: actor.userId,
        action: "property.update",
        entityType: "property",
        entityId: propertyId,
        diff: { source: "bundle", fields: Object.keys(propertyUpdates) },
      });
    }

    const locationMap = await importLocations(
      tx,
      propertyId,
      bundle.locations,
      update,
      counts.locations!,
    );
    const categoryMap = await importCategories(
      tx,
      propertyId,
      bundle.categories,
      update,
      counts.categories!,
    );
    await importFieldDefinitions(
      tx,
      propertyId,
      bundle.itemFieldDefinitions,
      update,
      counts.itemFieldDefinitions!,
    );
    const itemMap = await importItems(
      tx,
      propertyId,
      bundle.items,
      locationMap,
      categoryMap,
      update,
      counts.items!,
    );

    await importPlans(tx, propertyId, bundle.maintenancePlans, itemMap, update, counts.maintenancePlans!);
    const planMap = new Map<string, string>();
    const targetPlans = await tx
      .select({
        id: maintenancePlans.id,
        name: maintenancePlans.name,
        externalId: maintenancePlans.externalId,
        itemId: maintenancePlans.itemId,
      })
      .from(maintenancePlans)
      .where(eq(maintenancePlans.propertyId, propertyId));
    for (const row of bundle.maintenancePlans) {
      if (typeof row.id !== "string") continue;
      const externalId = trimmedOrNull(row.externalId);
      const name = requireText(row.name, "name");
      const targetItemId = itemMap.get(requireText(row.itemId, "item reference"));
      const match = targetPlans.find((plan) =>
        externalId
          ? plan.externalId === externalId
          : plan.name === name && plan.itemId === targetItemId,
      );
      if (match) planMap.set(row.id, match.id);
    }

    await importLogs(
      tx,
      propertyId,
      bundle.maintenanceLogs,
      itemMap,
      planMap,
      update,
      counts.maintenanceLogs!,
    );
    await importLoans(tx, propertyId, bundle.itemLoans, itemMap, update, counts.itemLoans!);
    await importLinks(tx, propertyId, bundle.itemLinks, itemMap, update, counts.itemLinks!);
    const projectMap = await importProjects(
      tx,
      propertyId,
      bundle.projects,
      update,
      counts.projects!,
    );
    const taskMap = await importTasks(
      tx,
      propertyId,
      bundle.tasks,
      projectMap,
      update,
      counts.tasks!,
    );
    await importExpenses(
      tx,
      propertyId,
      bundle.expenses,
      projectMap,
      taskMap,
      update,
      counts.expenses!,
    );
    const metricMap = await importMetrics(
      tx,
      propertyId,
      bundle.metrics,
      update,
      counts.metrics!,
    );
    await importReadings(
      tx,
      propertyId,
      bundle.readings,
      metricMap,
      update,
      counts.readings!,
    );
    const { map: datasetMap, columns: datasetColumns } = await importDatasets(
      tx,
      propertyId,
      bundle.datasets,
      update,
      counts.datasets!,
    );
    await importDatasetRows(
      tx,
      propertyId,
      bundle.datasetRows,
      datasetMap,
      datasetColumns,
      update,
      counts.datasetRows!,
    );
    counts.attachments = { inserted: 0, updated: 0, skipped: bundle.attachments.length };

    await tx.insert(auditEvents).values({
      propertyId,
      actorId: actor.userId,
      action: "import.bundle",
      entityType: "property",
      entityId: propertyId,
      diff: {
        onConflict,
        updateProperty: Boolean(options.updateProperty),
        counts,
      },
    });

    return { counts };
  });
}
