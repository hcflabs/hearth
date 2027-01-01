import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { datasetRows, datasets, type DatasetColumn } from "@/server/db/schema/datasets";
import type { Actor } from "@/server/auth/types";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";
import { parseColumns, validateDatasetRow } from "@/server/validation/datasets";
import { writeAudit } from "./audit";
import { requirePropertyAccess } from "./authorization";
import { resolveReadableProperties } from "./properties";

export type Dataset = typeof datasets.$inferSelect;
export type DatasetRow = typeof datasetRows.$inferSelect;

export interface DatasetView {
  id: string;
  propertyId: string;
  name: string;
  description: string | null;
  columns: DatasetColumn[];
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  rowCount: number;
}

export interface DatasetRowView {
  id: string;
  datasetId: string;
  propertyId: string;
  data: Record<string, unknown>;
  externalId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
}

export interface CreateDatasetInput {
  name: string;
  description?: string | null;
  columns: ColumnDef[];
}

export type UpdateDatasetInput = {
  name?: string;
  description?: string | null;
};

export interface CreateRowInput {
  data: Record<string, unknown>;
  externalId?: string | null;
}

export interface UpdateRowInput {
  data?: Record<string, unknown>;
  externalId?: string | null;
  datasetId?: string;
}

export interface ListRowsQuery {
  search?: string;
  limit?: number;
  offset?: number;
}

export interface ListRowsPage {
  rows: DatasetRowView[];
  total: number;
  limit: number;
  offset: number;
}

type ColumnDef = DatasetColumn;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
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

function toDatasetView(row: Dataset, rowCount: number): DatasetView {
  return {
    id: row.id,
    propertyId: row.propertyId,
    name: row.name,
    description: row.description,
    columns: Array.isArray(row.columns) ? row.columns : [],
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.archivedAt,
    rowCount,
  };
}

function toRowView(row: DatasetRow): DatasetRowView {
  return {
    id: row.id,
    datasetId: row.datasetId,
    propertyId: row.propertyId,
    data: (row.data ?? {}) as Record<string, unknown>,
    externalId: row.externalId,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.archivedAt,
  };
}

async function getRawDataset(datasetId: string): Promise<Dataset> {
  if (!datasetId || !isUuid(datasetId)) {
    throw new NotFoundError("We couldn't find that dataset.");
  }
  const rows = await db.select().from(datasets).where(eq(datasets.id, datasetId)).limit(1);
  const dataset = rows[0];
  if (!dataset || dataset.archivedAt) {
    throw new NotFoundError("We couldn't find that dataset.");
  }
  return dataset;
}

async function countRows(datasetId: string, includeArchived = false): Promise<number> {
  const conditions: SQL[] = [eq(datasetRows.datasetId, datasetId)];
  if (!includeArchived) conditions.push(isNull(datasetRows.archivedAt));
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(datasetRows)
    .where(and(...conditions));
  return rows[0]?.n ?? 0;
}

async function getRawRow(
  rowId: string,
): Promise<{ row: DatasetRow; dataset: Dataset }> {
  if (!rowId || !isUuid(rowId)) {
    throw new NotFoundError("We couldn't find that row.");
  }
  const rows = await db
    .select({ row: datasetRows, dataset: datasets })
    .from(datasetRows)
    .innerJoin(datasets, eq(datasetRows.datasetId, datasets.id))
    .where(eq(datasetRows.id, rowId))
    .limit(1);
  const found = rows[0];
  if (!found || found.row.archivedAt || found.dataset.archivedAt) {
    throw new NotFoundError("We couldn't find that row.");
  }
  return found;
}

async function assertExternalIdAvailable(
  datasetId: string,
  externalId: string,
  excludeRowId?: string,
): Promise<void> {
  const conditions: SQL[] = [
    eq(datasetRows.datasetId, datasetId),
    eq(datasetRows.externalId, externalId),
  ];
  if (excludeRowId) {
    conditions.push(sql`${datasetRows.id} <> ${excludeRowId}`);
  }
  const rows = await db
    .select({ id: datasetRows.id })
    .from(datasetRows)
    .where(and(...conditions))
    .limit(1);
  if (rows[0]) {
    throw new ConflictError("A row with that external ID already exists.");
  }
}

export async function listDatasets(actor: Actor, propertyId: string): Promise<DatasetView[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const rows = await db
    .select()
    .from(datasets)
    .where(and(eq(datasets.propertyId, propertyId), isNull(datasets.archivedAt)))
    .orderBy(desc(datasets.createdAt));

  if (rows.length === 0) return [];

  const counts = await db
    .select({ datasetId: datasetRows.datasetId, n: sql<number>`count(*)::int` })
    .from(datasetRows)
    .innerJoin(datasets, eq(datasetRows.datasetId, datasets.id))
    .where(
      and(
        eq(datasetRows.propertyId, propertyId),
        isNull(datasetRows.archivedAt),
        isNull(datasets.archivedAt),
      ),
    )
    .groupBy(datasetRows.datasetId);
  const countByDataset = new Map(counts.map((row) => [row.datasetId, row.n]));

  return rows.map((row) => toDatasetView(row, countByDataset.get(row.id) ?? 0));
}

export interface UnifiedDatasetView extends DatasetView {
  propertyName: string;
  propertySlug: string;
}

/** Unified list entry point: all active datasets across readable places. */
export async function listDatasetsForActor(actor: Actor): Promise<UnifiedDatasetView[]> {
  const accessible = await resolveReadableProperties(actor);
  if (accessible.length === 0) return [];
  const propertyById = new Map(accessible.map((property) => [property.id, property]));
  const propertyIds = accessible.map((property) => property.id);

  const rows = await db
    .select()
    .from(datasets)
    .where(and(inArray(datasets.propertyId, propertyIds), isNull(datasets.archivedAt)))
    .orderBy(desc(datasets.createdAt));

  if (rows.length === 0) return [];

  const counts = await db
    .select({ datasetId: datasetRows.datasetId, n: sql<number>`count(*)::int` })
    .from(datasetRows)
    .innerJoin(datasets, eq(datasetRows.datasetId, datasets.id))
    .where(
      and(
        inArray(datasetRows.propertyId, propertyIds),
        isNull(datasetRows.archivedAt),
        isNull(datasets.archivedAt),
      ),
    )
    .groupBy(datasetRows.datasetId);
  const countByDataset = new Map(counts.map((row) => [row.datasetId, row.n]));

  return rows.map((row) => {
    const property = propertyById.get(row.propertyId);
    return {
      ...toDatasetView(row, countByDataset.get(row.id) ?? 0),
      propertyName: property?.name ?? "",
      propertySlug: property?.slug ?? "",
    };
  });
}

export async function getDataset(actor: Actor, datasetId: string): Promise<DatasetView> {
  const dataset = await getRawDataset(datasetId);
  await requirePropertyAccess(actor, dataset.propertyId, "viewer", "read");
  return toDatasetView(dataset, await countRows(dataset.id));
}

export async function createDataset(
  actor: Actor,
  propertyId: string,
  input: CreateDatasetInput,
): Promise<DatasetView> {
  await requirePropertyAccess(actor, propertyId, "editor", "write");

  const name = normalizeRequiredText(input.name, "name", "Give this dataset a name.", 160);
  const description = cleanOptional(input.description, "description", 5000);
  const columns = parseColumns(input.columns);

  const inserted = await db
    .insert(datasets)
    .values({
      propertyId,
      name,
      description,
      columns,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning();
  const dataset = inserted[0];
  if (!dataset) throw new Error("Dataset insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "dataset.create",
    entityType: "dataset",
    entityId: dataset.id,
    diff: { name: dataset.name, columnKeys: columns.map((column) => column.key) },
  });

  return toDatasetView(dataset, 0);
}

export async function updateDataset(
  actor: Actor,
  datasetId: string,
  input: UpdateDatasetInput,
): Promise<DatasetView> {
  const existing = await getRawDataset(datasetId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const updates: Partial<typeof datasets.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.name !== undefined) {
    const name = normalizeRequiredText(input.name, "name", "Give this dataset a name.", 160);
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

  if (Object.keys(updates).length === 0) {
    return toDatasetView(existing, await countRows(existing.id));
  }

  updates.updatedAt = new Date();
  updates.updatedBy = actor.userId;

  const updatedRows = await db
    .update(datasets)
    .set(updates)
    .where(eq(datasets.id, datasetId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that dataset.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "dataset.update",
    entityType: "dataset",
    entityId: datasetId,
    diff,
  });

  return toDatasetView(updated, await countRows(datasetId));
}

export async function archiveDataset(actor: Actor, datasetId: string): Promise<DatasetView> {
  const existing = await getRawDataset(datasetId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const now = new Date();
  const updatedRows = await db
    .update(datasets)
    .set({ archivedAt: now, updatedAt: now, updatedBy: actor.userId })
    .where(eq(datasets.id, datasetId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that dataset.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "dataset.archive",
    entityType: "dataset",
    entityId: datasetId,
    diff: { name: existing.name, archived: true },
  });

  return toDatasetView(updated, await countRows(datasetId));
}

export async function updateColumns(
  actor: Actor,
  datasetId: string,
  columns: ColumnDef[],
): Promise<DatasetView> {
  const existing = await getRawDataset(datasetId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const nextColumns = parseColumns(columns);
  const rows = await countRows(datasetId, true);

  if (rows > 0) {
    const currentByKey = new Map(
      (Array.isArray(existing.columns) ? existing.columns : []).map((column) => [
        column.key,
        column,
      ]),
    );
    const nextByKey = new Map(nextColumns.map((column) => [column.key, column]));

    for (const [key, current] of currentByKey) {
      const next = nextByKey.get(key);
      if (!next) {
        throw new ValidationError("Column keys are immutable once rows exist.", {
          columns: [`Column "${key}" can't be removed once rows exist.`],
        });
      }
      if (next.type !== current.type) {
        throw new ValidationError("Column types are immutable once rows exist.", {
          columns: [`Column "${key}" can't change type once rows exist.`],
        });
      }
    }
  }

  const updatedRows = await db
    .update(datasets)
    .set({ columns: nextColumns, updatedAt: new Date(), updatedBy: actor.userId })
    .where(eq(datasets.id, datasetId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that dataset.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "dataset.columns_update",
    entityType: "dataset",
    entityId: datasetId,
    diff: {
      from: (Array.isArray(existing.columns) ? existing.columns : []).map((column) => column.key),
      to: nextColumns.map((column) => column.key),
    },
  });

  return toDatasetView(updated, await countRows(datasetId));
}

export async function listRows(
  actor: Actor,
  datasetId: string,
  query: ListRowsQuery = {},
): Promise<ListRowsPage> {
  const dataset = await getRawDataset(datasetId);
  await requirePropertyAccess(actor, dataset.propertyId, "viewer", "read");

  const conditions: SQL[] = [
    eq(datasetRows.datasetId, dataset.id),
    isNull(datasetRows.archivedAt),
  ];
  const search = query.search?.trim();
  if (search) {
    const escaped = search.replace(/[%_]/g, (char) => `\\${char}`);
    const pattern = `%${escaped}%`;
    const searchFilter = or(
      sql`${datasetRows.data}::text ILIKE ${pattern}`,
      ilike(datasetRows.externalId, pattern),
    );
    if (searchFilter) conditions.push(searchFilter);
  }

  const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
  const offset = Math.max(query.offset ?? 0, 0);

  const rows = await db
    .select()
    .from(datasetRows)
    .where(and(...conditions))
    .orderBy(asc(datasetRows.createdAt), asc(datasetRows.id))
    .limit(limit)
    .offset(offset);

  const countRowsResult = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(datasetRows)
    .where(and(...conditions));
  const total = countRowsResult[0]?.n ?? 0;

  return { rows: rows.map(toRowView), total, limit, offset };
}

export async function createRow(
  actor: Actor,
  datasetId: string,
  input: CreateRowInput,
): Promise<DatasetRowView> {
  const dataset = await getRawDataset(datasetId);
  await requirePropertyAccess(actor, dataset.propertyId, "editor", "write");

  const columns = Array.isArray(dataset.columns) ? dataset.columns : [];
  const data = validateDatasetRow(columns, input.data);
  const externalId = cleanOptional(input.externalId, "externalId", 200);
  if (externalId) {
    await assertExternalIdAvailable(dataset.id, externalId);
  }

  let inserted;
  try {
    inserted = await db
      .insert(datasetRows)
      .values({
        datasetId: dataset.id,
        propertyId: dataset.propertyId,
        data,
        externalId,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .returning();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("A row with that external ID already exists.");
    }
    throw error;
  }
  const row = inserted[0];
  if (!row) throw new Error("Row insert returned no row");

  await writeAudit(actor, {
    propertyId: dataset.propertyId,
    action: "dataset_row.create",
    entityType: "dataset_row",
    entityId: row.id,
    diff: { datasetId: dataset.id, externalId, data },
  });

  return toRowView(row);
}

export async function updateRow(
  actor: Actor,
  rowId: string,
  input: UpdateRowInput,
): Promise<DatasetRowView> {
  const { row: existing, dataset } = await getRawRow(rowId);
  if (input.datasetId !== undefined && input.datasetId !== existing.datasetId) {
    throw new NotFoundError("We couldn't find that row.");
  }
  await requirePropertyAccess(actor, dataset.propertyId, "editor", "write");

  const updates: Partial<typeof datasetRows.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.data !== undefined) {
    const columns = Array.isArray(dataset.columns) ? dataset.columns : [];
    const data = validateDatasetRow(columns, input.data);
    if (JSON.stringify(data) !== JSON.stringify(existing.data)) {
      updates.data = data;
      diff.data = { from: existing.data, to: data };
    }
  }

  if (input.externalId !== undefined) {
    const externalId = cleanOptional(input.externalId, "externalId", 200);
    if (externalId !== existing.externalId) {
      if (externalId) {
        await assertExternalIdAvailable(dataset.id, externalId, existing.id);
      }
      updates.externalId = externalId;
      diff.externalId = { from: existing.externalId, to: externalId };
    }
  }

  if (Object.keys(updates).length === 0) {
    return toRowView(existing);
  }

  updates.updatedAt = new Date();
  updates.updatedBy = actor.userId;

  let updated;
  try {
    const updatedRows = await db
      .update(datasetRows)
      .set(updates)
      .where(eq(datasetRows.id, rowId))
      .returning();
    updated = updatedRows[0];
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("A row with that external ID already exists.");
    }
    throw error;
  }
  if (!updated) throw new NotFoundError("We couldn't find that row.");

  await writeAudit(actor, {
    propertyId: dataset.propertyId,
    action: "dataset_row.update",
    entityType: "dataset_row",
    entityId: rowId,
    diff,
  });

  return toRowView(updated);
}

export async function archiveRow(
  actor: Actor,
  rowId: string,
  datasetId?: string,
): Promise<DatasetRowView> {
  const { row: existing, dataset } = await getRawRow(rowId);
  if (datasetId !== undefined && datasetId !== existing.datasetId) {
    throw new NotFoundError("We couldn't find that row.");
  }
  await requirePropertyAccess(actor, dataset.propertyId, "editor", "write");

  const now = new Date();
  const updatedRows = await db
    .update(datasetRows)
    .set({ archivedAt: now, updatedAt: now, updatedBy: actor.userId })
    .where(eq(datasetRows.id, rowId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that row.");

  await writeAudit(actor, {
    propertyId: dataset.propertyId,
    action: "dataset_row.archive",
    entityType: "dataset_row",
    entityId: rowId,
    diff: { datasetId: dataset.id, archived: true },
  });

  return toRowView(updated);
}
