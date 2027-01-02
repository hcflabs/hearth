import { isUuid } from "@/server/validation/uuid";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/server/db";
import { attachments } from "@/server/db/schema/attachments";
import {
  itemCategories,
  itemLinks,
  itemLoans,
  items,
  locations,
  maintenanceLogs,
  maintenancePlans,
  type ItemCondition,
  type ItemStatus,
} from "@/server/db/schema/inventory";
import { properties } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";
import { writeAudit } from "../audit";
import { loadRecordForActor } from "../recordAccess";
import { assertScopes } from "@/server/auth/scopes";
import { resolveReadableProperties } from "../properties";
import { validateCustomFields } from "./fieldDefinitions";

export type Item = typeof items.$inferSelect;

export interface ItemListRow extends Item {
  categoryName: string | null;
  locationName: string | null;
  attachmentCount: number;
  nextMaintenanceDue: string | null;
  propertyName: string | null;
  propertySlug: string | null;
  currency: string | null;
  roomNames: string[];
}

export const ITEM_STATUSES: readonly ItemStatus[] = [
  "owned",
  "loaned",
  "sold",
  "disposed",
  "lost",
];

export const ITEM_CONDITIONS: readonly ItemCondition[] = [
  "new",
  "good",
  "fair",
  "poor",
  "unknown",
];

export interface CreateItemInput {
  name: string;
  itemCode?: string | null;
  type?: string | null;
  metadata?: Record<string, unknown> | null;
  description?: string | null;
  notes?: string | null;
  quantity?: number | string | null;
  unit?: string | null;
  condition?: ItemCondition | string;
  status?: ItemStatus | string;
  serialNumber?: string | null;
  sku?: string | null;
  barcode?: string | null;
  assetTag?: string | null;
  model?: string | null;
  modelYear?: number | null;
  manufacturer?: string | null;
  brand?: string | null;
  purchaseDate?: string | null;
  purchaseCostCents?: number | null;
  purchaseVendor?: string | null;
  receiptNumber?: string | null;
  currentValueCents?: number | null;
  valuationDate?: string | null;
  replacementCostCents?: number | null;
  insuredValueCents?: number | null;
  warrantyExpiresOn?: string | null;
  warrantyProvider?: string | null;
  warrantyNotes?: string | null;
  expiresOn?: string | null;
  reorderPoint?: number | string | null;
  tags?: string[];
  customFields?: Record<string, unknown> | null;
  externalId?: string | null;
  locationId?: string | null;
  parentItemId?: string | null;
  categoryId?: string | null;
}

export type UpdateItemInput = Partial<CreateItemInput>;

export interface ItemListQuery {
  q?: string;
  locationId?: string;
  categoryId?: string;
  status?: string;
  condition?: string;
  tag?: string;
  warrantyBefore?: string;
  maintenanceDue?: boolean;
  minValueCents?: number;
  maxValueCents?: number;
  hasAttachments?: boolean;
  /** Optional narrower place filter (authorized multi-property wrappers). */
  propertyId?: string;
  /** Optional room filter joined through `item_room_links`. */
  roomId?: string;
  page?: number;
  limit?: number;
  sort?: string;
}

export interface ItemListResult {
  rows: ItemListRow[];
  total: number;
  page: number;
  limit: number;
  /** Counts by property for the place filter popover. */
  propertyCounts: Record<string, number>;
}

export interface BulkUpdateInput {
  ids: string[];
  action: "move" | "tag" | "categorize" | "archive";
  locationId?: string;
  tag?: string;
  categoryId?: string;
}

const MAX_LIMIT = 200;

const NULLABLE_TEXT_FIELDS = [
  "description",
  "notes",
  "unit",
  "serialNumber",
  "sku",
  "barcode",
  "model",
  "manufacturer",
  "brand",
  "purchaseVendor",
  "receiptNumber",
  "warrantyProvider",
  "warrantyNotes",
] as const;

const MONEY_FIELDS = [
  "purchaseCostCents",
  "currentValueCents",
  "replacementCostCents",
  "insuredValueCents",
] as const;

const DATE_FIELDS = [
  "purchaseDate",
  "valuationDate",
  "warrantyExpiresOn",
  "expiresOn",
] as const;

function parseStatus(value: unknown): ItemStatus {
  if (typeof value === "string" && (ITEM_STATUSES as readonly string[]).includes(value)) {
    return value as ItemStatus;
  }
  throw new ValidationError("Choose a status for this item.", {
    status: ["Choose owned, loaned, sold, disposed, or lost."],
  });
}

function parseCondition(value: unknown): ItemCondition {
  if (typeof value === "string" && (ITEM_CONDITIONS as readonly string[]).includes(value)) {
    return value as ItemCondition;
  }
  throw new ValidationError("Choose a condition for this item.", {
    condition: ["Choose new, good, fair, poor, or unknown."],
  });
}

function normalizeName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) {
    throw new ValidationError("Give this item a name.", {
      name: ["An item name is required."],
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

function parseQuantity(value: unknown, field: string): string {
  const numeric = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(numeric) || numeric < 0) {
    throw new ValidationError("Enter a number of zero or more.", {
      [field]: ["Enter a number of zero or more."],
    });
  }
  return String(numeric);
}

function parseDateValue(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ValidationError("Enter a date like 2026-01-31.", {
      [field]: ["Use a date in YYYY-MM-DD form."],
    });
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new ValidationError("Enter a date like 2026-01-31.", {
      [field]: ["That date doesn't look right."],
    });
  }
  return value;
}

function parseMoney(value: unknown, field: string): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(numeric) || numeric < 0) {
    throw new ValidationError("Enter a valid amount.", {
      [field]: ["Amounts must be whole cents, zero or more."],
    });
  }
  return numeric;
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new ValidationError("Tags must be a list of words.");
  }
  const cleaned: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string") continue;
    const tag = raw.trim();
    if (tag && !cleaned.includes(tag)) cleaned.push(tag);
  }
  return cleaned;
}


async function assertLocationInProperty(propertyId: string, locationId: string): Promise<void> {
  if (!isUuid(locationId)) {
    throw new ValidationError("Choose a location from this property.", {
      locationId: ["That location isn't part of this property."],
    });
  }
  const rows = await db
    .select({ id: locations.id })
    .from(locations)
    .where(and(eq(locations.id, locationId), eq(locations.propertyId, propertyId)))
    .limit(1);
  if (!rows[0]) {
    throw new ValidationError("Choose a location from this property.", {
      locationId: ["That location isn't part of this property."],
    });
  }
}

async function assertCategoryInProperty(propertyId: string, categoryId: string): Promise<void> {
  if (!isUuid(categoryId)) {
    throw new ValidationError("Choose a category from this property.", {
      categoryId: ["That category isn't part of this property."],
    });
  }
  const rows = await db
    .select({ id: itemCategories.id })
    .from(itemCategories)
    .where(and(eq(itemCategories.id, categoryId), eq(itemCategories.propertyId, propertyId)))
    .limit(1);
  if (!rows[0]) {
    throw new ValidationError("Choose a category from this property.", {
      categoryId: ["That category isn't part of this property."],
    });
  }
}

async function assertParentItem(
  propertyId: string,
  parentItemId: string,
  itemId: string | null,
): Promise<void> {
  const invalidParent = () =>
    new ValidationError("Choose a container item from this property.", {
      parentItemId: ["That container item isn't part of this property."],
    });
  if (!isUuid(parentItemId)) throw invalidParent();
  const rows = await db
    .select({ parentItemId: items.parentItemId })
    .from(items)
    .where(and(eq(items.id, parentItemId), eq(items.propertyId, propertyId)))
    .limit(1);
  const parent = rows[0];
  if (!parent) throw invalidParent();
  if (!itemId) return;

  const seen = new Set<string>();
  let cursor: string | null = parentItemId;
  while (cursor) {
    if (cursor === itemId) {
      throw new ConflictError("That move would create a cycle in the item hierarchy.");
    }
    if (seen.has(cursor)) {
      throw new ConflictError("That move would create a cycle in the item hierarchy.");
    }
    seen.add(cursor);
    const next = await db
      .select({ parentItemId: items.parentItemId })
      .from(items)
      .where(and(eq(items.id, cursor), eq(items.propertyId, propertyId)))
      .limit(1);
    cursor = next[0]?.parentItemId ?? null;
  }
}

async function assertAssetTagAvailable(
  propertyId: string,
  assetTag: string,
  excludeItemId?: string,
): Promise<void> {
  const conditions: SQL[] = [
    eq(items.propertyId, propertyId),
    sql`lower(${items.assetTag}) = ${assetTag.toLowerCase()}`,
  ];
  if (excludeItemId) conditions.push(ne(items.id, excludeItemId));
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(and(...conditions))
    .limit(1);
  if (rows[0]) {
    throw new ConflictError("That asset tag is already in use at this property.");
  }
}

const ITEM_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{0,63}$/;
const ITEM_TYPE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

function parseItemCode(value: unknown): string {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!code) {
    throw new ValidationError("Enter an item code.", {
      itemCode: ["An item code can't be blank."],
    });
  }
  if (!ITEM_CODE_PATTERN.test(code)) {
    throw new ValidationError("That item code uses characters we can't store.", {
      itemCode: ["Use letters, numbers, dots, dashes, or underscores (up to 64 characters)."],
    });
  }
  return code;
}

function parseItemType(value: unknown): string {
  const type = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!type || !ITEM_TYPE_PATTERN.test(type)) {
    throw new ValidationError("Choose an item type.", {
      type: ["Use lowercase letters, numbers, and underscores, starting with a letter."],
    });
  }
  return type;
}

function parseMetadata(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new ValidationError("Type-specific details must be an object.", {
      metadata: ["Enter metadata as a JSON object."],
    });
  }
  return value as Record<string, unknown>;
}

async function assertItemCodeAvailable(itemCode: string, excludeItemId?: string): Promise<void> {
  const conditions: SQL[] = [sql`lower(${items.itemCode}) = ${itemCode.toLowerCase()}`];
  if (excludeItemId) conditions.push(ne(items.id, excludeItemId));
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(and(...conditions))
    .limit(1);
  if (rows[0]) {
    throw new ConflictError("That item code is already in use.");
  }
}

async function assertExternalIdAvailable(
  propertyId: string,
  externalId: string,
  excludeItemId?: string,
): Promise<void> {
  const conditions: SQL[] = [
    eq(items.propertyId, propertyId),
    eq(items.externalId, externalId),
  ];
  if (excludeItemId) conditions.push(ne(items.id, excludeItemId));
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(and(...conditions))
    .limit(1);
  if (rows[0]) {
    throw new ConflictError("That external id is already used by another item.");
  }
}

/** Builds the next sequential asset tag (`H-000001`) for a property. */
export async function nextAssetTag(propertyId: string): Promise<string> {
  const rows = await db
    .select({ assetTag: items.assetTag })
    .from(items)
    .where(eq(items.propertyId, propertyId));

  let highest = 0;
  for (const row of rows) {
    const match = /^H-(\d+)$/.exec(row.assetTag ?? "");
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `H-${String(highest + 1).padStart(6, "0")}`;
}

async function descendantLocationIds(propertyId: string, rootId: string): Promise<string[]> {
  const rows = await db
    .select({ id: locations.id, parentId: locations.parentId })
    .from(locations)
    .where(eq(locations.propertyId, propertyId));

  const childrenByParent = new Map<string, string[]>();
  for (const row of rows) {
    if (!row.parentId) continue;
    const bucket = childrenByParent.get(row.parentId) ?? [];
    bucket.push(row.id);
    childrenByParent.set(row.parentId, bucket);
  }

  const collected: string[] = [];
  const seen = new Set<string>();
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (seen.has(current)) continue;
    seen.add(current);
    collected.push(current);
    for (const childId of childrenByParent.get(current) ?? []) {
      queue.push(childId);
    }
  }
  return collected;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

const SORT_COLUMNS: Record<string, typeof items.name | typeof items.createdAt | typeof items.updatedAt | typeof items.currentValueCents | typeof items.purchaseDate | typeof items.warrantyExpiresOn | typeof items.assetTag> = {
  name: items.name,
  createdAt: items.createdAt,
  updatedAt: items.updatedAt,
  currentValueCents: items.currentValueCents,
  purchaseDate: items.purchaseDate,
  warrantyExpiresOn: items.warrantyExpiresOn,
  assetTag: items.assetTag,
};

function emptyItemListResult(query: ItemListQuery = {}): ItemListResult {
  const page = Math.max(query.page ?? 1, 1);
  const limit = Math.min(Math.max(query.limit ?? 50, 1), MAX_LIMIT);
  return { rows: [], total: 0, page, limit, propertyCounts: {} };
}

/**
 * Lists active items across already-authorized property ids, with ownership
 * metadata (place name/slug/currency and linked room names) on every row.
 * Callers must have verified access; `roomId` only matches links within the
 * item's own property and ignores archived rooms.
 */
export async function listItemsForProperties(
  propertyIds: string[],
  query: ItemListQuery = {},
): Promise<ItemListResult> {
  if (propertyIds.length === 0) return emptyItemListResult(query);

  const conditions: SQL[] = [
    inArray(items.propertyId, propertyIds),
    isNull(items.archivedAt),
  ];

  const term = query.q?.trim();
  if (term) {
    const pattern = `%${escapeLike(term)}%`;
    conditions.push(
      sql`(${or(
        ilike(items.name, pattern),
        ilike(items.description, pattern),
        ilike(items.notes, pattern),
        ilike(items.model, pattern),
        ilike(items.manufacturer, pattern),
        ilike(items.serialNumber, pattern),
        ilike(items.sku, pattern),
        ilike(items.barcode, pattern),
        ilike(items.assetTag, pattern),
        ilike(items.externalId, pattern),
        sql`array_to_string(${items.tags}, ' ') ILIKE ${pattern}`,
      )})`,
    );
  }

  if (query.locationId) {
    const locationRows = await db
      .select({ propertyId: locations.propertyId })
      .from(locations)
      .where(eq(locations.id, query.locationId))
      .limit(1);
    const locationPropertyId = locationRows[0]?.propertyId;
    if (!locationPropertyId || !propertyIds.includes(locationPropertyId)) {
      conditions.push(sql`false`);
    } else {
      const subtree = await descendantLocationIds(locationPropertyId, query.locationId);
      conditions.push(inArray(items.locationId, subtree));
    }
  }
  if (query.categoryId) {
    conditions.push(eq(items.categoryId, query.categoryId));
  }
  if (query.status) {
    conditions.push(eq(items.status, parseStatus(query.status)));
  }
  if (query.condition) {
    conditions.push(eq(items.condition, parseCondition(query.condition)));
  }
  if (query.tag) {
    conditions.push(sql`${items.tags} @> ARRAY[${query.tag}]::text[]`);
  }
  if (query.warrantyBefore) {
    const before = parseDateValue(query.warrantyBefore, "warrantyBefore");
    conditions.push(lte(items.warrantyExpiresOn, before));
  }
  if (query.maintenanceDue !== undefined) {
    const due = new Date();
    due.setUTCDate(due.getUTCDate() + config.MAINTENANCE_UPCOMING_DAYS);
    const dueDate = due.toISOString().slice(0, 10);
    const exists = sql`EXISTS (
      SELECT 1 FROM maintenance_plans mp
      WHERE mp.item_id = ${items.id}
        AND mp.is_active = true
        AND mp.archived_at IS NULL
        AND mp.next_due_on IS NOT NULL
        AND mp.next_due_on <= ${dueDate}::date
    )`;
    conditions.push(query.maintenanceDue ? sql`${exists}` : sql`NOT ${exists}`);
  }
  if (query.hasAttachments !== undefined) {
    const exists = sql`EXISTS (
      SELECT 1 FROM attachments att
      WHERE att.property_id = ${items.propertyId}
        AND att.entity_type = 'item'
        AND att.entity_id = ${items.id}
    )`;
    conditions.push(query.hasAttachments ? sql`${exists}` : sql`NOT ${exists}`);
  }
  if (query.minValueCents !== undefined) {
    conditions.push(gte(items.currentValueCents, query.minValueCents));
  }
  if (query.maxValueCents !== undefined) {
    conditions.push(lte(items.currentValueCents, query.maxValueCents));
  }
  if (query.roomId) {
    if (!isUuid(query.roomId)) {
      conditions.push(sql`false`);
    } else {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM item_room_links irl
        INNER JOIN rooms r
          ON r.id = irl.room_id
         AND r.property_id = irl.property_id
         AND r.archived_at IS NULL
        WHERE irl.item_id = ${items.id}
          AND irl.property_id = ${items.propertyId}
          AND irl.room_id = ${query.roomId}
      )`);
    }
  }

  const where = and(...conditions);

  const page = Math.max(query.page ?? 1, 1);
  const limit = Math.min(Math.max(query.limit ?? 50, 1), MAX_LIMIT);
  const offset = (page - 1) * limit;

  const rawSort = (query.sort ?? "-updatedAt").trim();
  const sortDescending = rawSort.startsWith("-");
  const sortField = sortDescending ? rawSort.slice(1) : rawSort;
  const sortColumn = SORT_COLUMNS[sortField];
  if (!sortColumn) {
    throw new ValidationError("That sort option isn't supported.", {
      sort: [`Sort by ${Object.keys(SORT_COLUMNS).join(", ")}.`],
    });
  }
  const orderBy = sortDescending ? [desc(sortColumn), asc(items.id)] : [asc(sortColumn), asc(items.id)];

  const rows = await db
    .select({
      ...getTableColumns(items),
      categoryName: itemCategories.name,
      locationName: locations.name,
      propertyName: properties.name,
      propertySlug: properties.slug,
      currency: properties.currency,
      roomNames: sql<string[]>`coalesce(ARRAY(
        SELECT r.name FROM item_room_links irl
        INNER JOIN rooms r
          ON r.id = irl.room_id
         AND r.property_id = irl.property_id
         AND r.archived_at IS NULL
        WHERE irl.item_id = ${items.id}
          AND irl.property_id = ${items.propertyId}
        ORDER BY r.name
      ), '{}'::text[])`,
      attachmentCount: sql<number>`(
        SELECT count(*)::int FROM attachments att
        WHERE att.property_id = ${items.propertyId}
          AND att.entity_type = 'item'
          AND att.entity_id = ${items.id}
      )`,
      nextMaintenanceDue: sql<string | null>`(
        SELECT min(mp.next_due_on)::text FROM maintenance_plans mp
        WHERE mp.item_id = ${items.id}
          AND mp.is_active = true
          AND mp.archived_at IS NULL
      )`,
    })
    .from(items)
    .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
    .leftJoin(locations, eq(items.locationId, locations.id))
    .leftJoin(properties, eq(items.propertyId, properties.id))
    .where(where)
    .orderBy(...orderBy)
    .limit(limit)
    .offset(offset);

  const countRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(items)
    .where(where);
  const total = countRows[0]?.n ?? 0;

  const countByProperty = await db
    .select({ propertyId: items.propertyId, n: sql<number>`count(*)::int` })
    .from(items)
    .where(where)
    .groupBy(items.propertyId);
  const propertyCounts: Record<string, number> = {};
  for (const row of countByProperty) {
    propertyCounts[row.propertyId] = row.n;
  }

  return {
    rows: rows.map((row) => ({
      ...row,
      categoryName: row.categoryName ?? null,
      locationName: row.locationName ?? null,
      propertyName: row.propertyName ?? null,
      propertySlug: row.propertySlug ?? null,
      currency: row.currency ?? null,
      roomNames: Array.isArray(row.roomNames) ? row.roomNames : [],
      attachmentCount: row.attachmentCount ?? 0,
      nextMaintenanceDue: row.nextMaintenanceDue ?? null,
    })),
    total,
    page,
    limit,
    propertyCounts,
  };
}

export async function listItems(
  actor: Actor,
  propertyId: string,
  query: ItemListQuery = {},
): Promise<ItemListResult> {
  await loadRecordForActor(actor, "property", propertyId, "read", {
    requiredScopes: ["read:item"],
  });
  return listItemsForProperties([propertyId], query);
}

/**
 * Unified list entry point: every active item the actor can read across their
 * places, optionally narrowed by `propertyId` (place) and/or `roomId` (room).
 * Unknown or inaccessible ids simply match nothing; combined filters use AND.
 */
export async function listItemsForActor(
  actor: Actor,
  query: ItemListQuery = {},
): Promise<ItemListResult> {
  assertScopes(actor, ["read:item"]);
  const accessible = await resolveReadableProperties(actor);
  let propertyIds = accessible.map((property) => property.id);
  if (query.propertyId) {
    propertyIds = propertyIds.filter((id) => id === query.propertyId);
  }
  if (propertyIds.length === 0) return emptyItemListResult(query);
  return listItemsForProperties(propertyIds, query);
}

export async function getItem(actor: Actor, itemId: string): Promise<Item> {
  return loadRecordForActor(actor, "item", itemId, "read");
}

export interface ItemOption {
  id: string;
  name: string;
  assetTag: string | null;
}

export interface ListItemOptionsQuery {
  excludeItemId?: string;
  parentItemId?: string;
  limit?: number;
}

/**
 * Lightweight active-item choices scoped to one authorized property. Shared by
 * item detail/new, maintenance, and related-item pickers.
 */
export async function listItemOptions(
  actor: Actor,
  propertyId: string,
  query: ListItemOptionsQuery = {},
): Promise<ItemOption[]> {
  await loadRecordForActor(actor, "property", propertyId, "read", {
    requiredScopes: ["read:item"],
  });
  const conditions: SQL[] = [eq(items.propertyId, propertyId), isNull(items.archivedAt)];
  if (query.excludeItemId && isUuid(query.excludeItemId)) {
    conditions.push(ne(items.id, query.excludeItemId));
  }
  if (query.parentItemId) {
    if (!isUuid(query.parentItemId)) return [];
    conditions.push(eq(items.parentItemId, query.parentItemId));
  }
  const limit = Math.min(Math.max(query.limit ?? 200, 1), 500);
  const rows = await db
    .select({ id: items.id, name: items.name, assetTag: items.assetTag })
    .from(items)
    .where(and(...conditions))
    .orderBy(asc(items.name))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    assetTag: row.assetTag ?? null,
  }));
}

/** Authorized property-scoped item lookup for parent/related item labels. */
export async function getItemOption(
  actor: Actor,
  propertyId: string,
  itemId: string,
): Promise<ItemOption | null> {
  await loadRecordForActor(actor, "property", propertyId, "read", {
    requiredScopes: ["read:item"],
  });
  if (!isUuid(itemId)) return null;
  const rows = await db
    .select({ id: items.id, name: items.name, assetTag: items.assetTag })
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.propertyId, propertyId)))
    .limit(1);
  const row = rows[0];
  return row ? { id: row.id, name: row.name, assetTag: row.assetTag ?? null } : null;
}

function buildInsertValues(
  actor: Actor,
  propertyId: string,
  input: CreateItemInput,
  assetTag: string,
  customFields: Record<string, unknown>,
): typeof items.$inferInsert {
  const values: typeof items.$inferInsert = {
    propertyId,
    name: normalizeName(input.name),
    assetTag,
    condition: parseCondition(input.condition ?? "unknown"),
    status: parseStatus(input.status ?? "owned"),
    quantity: parseQuantity(input.quantity ?? 1, "quantity"),
    tags: input.tags ? normalizeTags(input.tags) : [],
    customFields,
    createdBy: actor.userId,
    updatedBy: actor.userId,
  };

  for (const field of NULLABLE_TEXT_FIELDS) {
    values[field] = cleanOptional(input[field]);
  }
  values.barcode = cleanOptional(input.barcode);
  values.assetTag = assetTag;
  values.externalId = cleanOptional(input.externalId);
  if (values.externalId && values.externalId.length > 200) {
    throw new ValidationError("That external id is a little too long.", {
      externalId: ["Keep it under 200 characters."],
    });
  }
  if (input.modelYear !== undefined && input.modelYear !== null) {
    const year = Math.trunc(Number(input.modelYear));
    if (!Number.isFinite(year) || year < 1000 || year > 9999) {
      throw new ValidationError("Enter a four-digit year.", { modelYear: ["Use a year like 2021."] });
    }
    values.modelYear = year;
  }
  for (const field of MONEY_FIELDS) {
    const raw = input[field];
    values[field] = raw === undefined || raw === null ? null : parseMoney(raw, field);
  }
  for (const field of DATE_FIELDS) {
    const raw = input[field];
    values[field] = raw === undefined || raw === null ? null : parseDateValue(raw, field);
  }
  if (input.reorderPoint !== undefined && input.reorderPoint !== null) {
    values.reorderPoint = parseQuantity(input.reorderPoint, "reorderPoint");
  }

  return values;
}

export async function createItem(
  actor: Actor,
  propertyId: string,
  input: CreateItemInput,
): Promise<Item> {
  await loadRecordForActor(actor, "property", propertyId, "write", {
    requiredScopes: ["write:item"],
  });

  const externalId = cleanOptional(input.externalId);
  if (externalId) {
    const existingRows = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.propertyId, propertyId), eq(items.externalId, externalId)))
      .limit(1);
    if (existingRows[0]) {
      return updateItem(actor, existingRows[0].id, input);
    }
  }

  if (input.locationId) await assertLocationInProperty(propertyId, input.locationId);
  if (input.categoryId) await assertCategoryInProperty(propertyId, input.categoryId);
  if (input.parentItemId) await assertParentItem(propertyId, input.parentItemId, null);

  const itemType =
    input.type !== undefined && input.type !== null ? parseItemType(input.type) : undefined;
  const effectiveType = itemType ?? "general";
  const customFields = await validateCustomFields(
    propertyId,
    input.customFields ?? {},
    effectiveType,
  );
  const metadata = parseMetadata(input.metadata);
  let itemCode: string | undefined;
  if (input.itemCode !== undefined && input.itemCode !== null && String(input.itemCode).trim() !== "") {
    itemCode = parseItemCode(input.itemCode);
    await assertItemCodeAvailable(itemCode);
  }

  let assetTag = cleanOptional(input.assetTag);
  if (assetTag) {
    if (assetTag.length > 64) {
      throw new ValidationError("That asset tag is a little too long.", {
        assetTag: ["Keep it under 64 characters."],
      });
    }
    await assertAssetTagAvailable(propertyId, assetTag);
  } else {
    assetTag = await nextAssetTag(propertyId);
  }

  const values = buildInsertValues(actor, propertyId, input, assetTag, customFields);
  values.metadata = metadata;
  if (itemCode) values.itemCode = itemCode;
  if (itemType) values.type = itemType;
  values.locationId = input.locationId ?? null;
  values.categoryId = input.categoryId ?? null;
  values.parentItemId = input.parentItemId ?? null;

  const inserted = await db.insert(items).values(values).returning();
  const item = inserted[0];
  if (!item) throw new Error("Item insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "item.create",
    entityType: "item",
    entityId: item.id,
    diff: {
      name: item.name,
      itemCode: item.itemCode,
      type: item.type,
      assetTag: item.assetTag,
      status: item.status,
      condition: item.condition,
    },
  });

  return item;
}

export async function updateItem(
  actor: Actor,
  itemId: string,
  input: UpdateItemInput,
): Promise<Item> {
  const existing = await loadRecordForActor(actor, "item", itemId, "write");

  const updates: Partial<typeof items.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.itemCode !== undefined) {
    const itemCode = parseItemCode(input.itemCode);
    if (itemCode !== existing.itemCode) {
      await assertItemCodeAvailable(itemCode, itemId);
      updates.itemCode = itemCode;
      diff.itemCode = { from: existing.itemCode, to: itemCode };
    }
  }
  if (input.type !== undefined) {
    const type = parseItemType(input.type);
    if (type !== existing.type) {
      updates.type = type;
      diff.type = { from: existing.type, to: type };
    }
  }
  const effectiveType = input.type !== undefined ? parseItemType(input.type) : existing.type;
  if (input.metadata !== undefined) {
    const metadata = parseMetadata(input.metadata);
    if (JSON.stringify(metadata) !== JSON.stringify(existing.metadata ?? {})) {
      updates.metadata = metadata;
      diff.metadata = { from: existing.metadata, to: metadata };
    }
  }

  if (input.name !== undefined) {
    const name = normalizeName(input.name);
    if (name !== existing.name) {
      updates.name = name;
      diff.name = { from: existing.name, to: name };
    }
  }
  if (input.condition !== undefined) {
    const condition = parseCondition(input.condition);
    if (condition !== existing.condition) {
      updates.condition = condition;
      diff.condition = { from: existing.condition, to: condition };
    }
  }
  if (input.status !== undefined) {
    const status = parseStatus(input.status);
    if (status !== existing.status) {
      updates.status = status;
      diff.status = { from: existing.status, to: status };
    }
  }
  if (input.quantity !== undefined) {
    const quantity = parseQuantity(input.quantity, "quantity");
    if (quantity !== existing.quantity) {
      updates.quantity = quantity;
      diff.quantity = { from: existing.quantity, to: quantity };
    }
  }
  if (input.reorderPoint !== undefined) {
    const reorderPoint =
      input.reorderPoint === null ? null : parseQuantity(input.reorderPoint, "reorderPoint");
    if (reorderPoint !== existing.reorderPoint) {
      updates.reorderPoint = reorderPoint;
      diff.reorderPoint = { from: existing.reorderPoint, to: reorderPoint };
    }
  }

  for (const field of NULLABLE_TEXT_FIELDS) {
    if (input[field] === undefined) continue;
    const value = cleanOptional(input[field]);
    if (value !== existing[field]) {
      updates[field] = value;
      diff[field] = { from: existing[field], to: value };
    }
  }

  if (input.assetTag !== undefined) {
    const assetTag = cleanOptional(input.assetTag);
    if (!assetTag) {
      throw new ValidationError("Enter an asset tag.", {
        assetTag: ["An asset tag can't be blank."],
      });
    }
    if (assetTag !== existing.assetTag) {
      await assertAssetTagAvailable(existing.propertyId, assetTag, itemId);
      updates.assetTag = assetTag;
      diff.assetTag = { from: existing.assetTag, to: assetTag };
    }
  }
  if (input.externalId !== undefined) {
    const externalId = cleanOptional(input.externalId);
    if (externalId !== existing.externalId) {
      if (externalId) {
        await assertExternalIdAvailable(existing.propertyId, externalId, itemId);
      }
      updates.externalId = externalId;
      diff.externalId = { from: existing.externalId, to: externalId };
    }
  }
  if (input.modelYear !== undefined) {
    if (input.modelYear === null) {
      if (existing.modelYear !== null) {
        updates.modelYear = null;
        diff.modelYear = { from: existing.modelYear, to: null };
      }
    } else {
      const year = Math.trunc(Number(input.modelYear));
      if (!Number.isFinite(year) || year < 1000 || year > 9999) {
        throw new ValidationError("Enter a four-digit year.", {
          modelYear: ["Use a year like 2021."],
        });
      }
      if (year !== existing.modelYear) {
        updates.modelYear = year;
        diff.modelYear = { from: existing.modelYear, to: year };
      }
    }
  }
  for (const field of MONEY_FIELDS) {
    if (input[field] === undefined) continue;
    const value = input[field] === null ? null : parseMoney(input[field], field);
    if (value !== existing[field]) {
      updates[field] = value;
      diff[field] = { from: existing[field], to: value };
    }
  }
  for (const field of DATE_FIELDS) {
    if (input[field] === undefined) continue;
    const value = input[field] === null ? null : parseDateValue(input[field], field);
    if (value !== existing[field]) {
      updates[field] = value;
      diff[field] = { from: existing[field], to: value };
    }
  }
  if (input.tags !== undefined) {
    const tags = normalizeTags(input.tags);
    if (JSON.stringify(tags) !== JSON.stringify(existing.tags)) {
      updates.tags = tags;
      diff.tags = { from: existing.tags, to: tags };
    }
  }
  if (input.customFields !== undefined) {
    const customFields = await validateCustomFields(
      existing.propertyId,
      input.customFields ?? {},
      effectiveType,
    );
    if (JSON.stringify(customFields) !== JSON.stringify(existing.customFields ?? {})) {
      updates.customFields = customFields;
      diff.customFields = { from: existing.customFields, to: customFields };
    }
  } else if (effectiveType !== existing.type) {
    const customFields = await validateCustomFields(
      existing.propertyId,
      existing.customFields ?? {},
      effectiveType,
    );
    if (JSON.stringify(customFields) !== JSON.stringify(existing.customFields ?? {})) {
      updates.customFields = customFields;
      diff.customFields = { from: existing.customFields, to: customFields };
    }
  }
  if (input.locationId !== undefined) {
    const locationId = input.locationId ?? null;
    if (locationId) await assertLocationInProperty(existing.propertyId, locationId);
    if (locationId !== existing.locationId) {
      updates.locationId = locationId;
      diff.locationId = { from: existing.locationId, to: locationId };
    }
  }
  if (input.categoryId !== undefined) {
    const categoryId = input.categoryId ?? null;
    if (categoryId) await assertCategoryInProperty(existing.propertyId, categoryId);
    if (categoryId !== existing.categoryId) {
      updates.categoryId = categoryId;
      diff.categoryId = { from: existing.categoryId, to: categoryId };
    }
  }
  if (input.parentItemId !== undefined) {
    const parentItemId = input.parentItemId ?? null;
    if (parentItemId) await assertParentItem(existing.propertyId, parentItemId, itemId);
    if (parentItemId !== existing.parentItemId) {
      updates.parentItemId = parentItemId;
      diff.parentItemId = { from: existing.parentItemId, to: parentItemId };
    }
  }

  if (Object.keys(updates).length === 0) return existing;

  updates.updatedAt = new Date();
  updates.updatedBy = actor.userId;

  const updatedRows = await db
    .update(items)
    .set(updates)
    .where(eq(items.id, itemId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that item.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "item.update",
    entityType: "item",
    entityId: itemId,
    diff,
  });

  return updated;
}

export async function archiveItem(actor: Actor, itemId: string): Promise<void> {
  const existing = await loadRecordForActor(actor, "item", itemId, "write");

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(items)
      .set({ archivedAt: now, updatedAt: now, updatedBy: actor.userId })
      .where(eq(items.id, itemId));
    await tx
      .update(maintenancePlans)
      .set({ archivedAt: now, updatedAt: now, updatedBy: actor.userId })
      .where(and(eq(maintenancePlans.itemId, itemId), isNull(maintenancePlans.archivedAt)));
  });

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "item.archive",
    entityType: "item",
    entityId: itemId,
    diff: { name: existing.name, assetTag: existing.assetTag, archived: true },
  });
}

/** Permanently deletes an item and its dependent rows. App admins only. */
export async function purgeItem(actor: Actor, itemId: string): Promise<void> {
  assertScopes(actor, ["write:item"]);
  if (!actor.isAdmin) {
    throw new ForbiddenError("Only app admins can permanently delete an item.");
  }
  const existing = await loadRecordForActor(actor, "item", itemId, "write");

  await db.transaction(async (tx) => {
    await tx
      .delete(attachments)
      .where(
        and(
          eq(attachments.propertyId, existing.propertyId),
          eq(attachments.entityType, "item"),
          eq(attachments.entityId, itemId),
        ),
      );
    await tx.delete(maintenanceLogs).where(eq(maintenanceLogs.itemId, itemId));
    await tx.delete(maintenancePlans).where(eq(maintenancePlans.itemId, itemId));
    await tx.delete(itemLoans).where(eq(itemLoans.itemId, itemId));
    await tx
      .delete(itemLinks)
      .where(or(eq(itemLinks.itemId, itemId), eq(itemLinks.relatedItemId, itemId)));
    await tx.update(items).set({ parentItemId: null }).where(eq(items.parentItemId, itemId));
    await tx.delete(items).where(eq(items.id, itemId));
  });

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "item.purge",
    entityType: "item",
    entityId: itemId,
    diff: { name: existing.name, assetTag: existing.assetTag, purged: true },
  });
}

export async function bulkUpdateItems(
  actor: Actor,
  propertyId: string,
  input: BulkUpdateInput,
): Promise<void> {
  await loadRecordForActor(actor, "property", propertyId, "write", {
    requiredScopes: ["write:item"],
  });

  const ids = [...new Set(input.ids)];
  if (ids.length === 0) {
    throw new ValidationError("Choose at least one item.");
  }
  const found = await db
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.propertyId, propertyId), inArray(items.id, ids)));
  if (found.length !== ids.length) {
    throw new NotFoundError("Some of those items aren't at this property.");
  }

  const now = new Date();
  const baseUpdates = { updatedAt: now, updatedBy: actor.userId };
  let diff: Record<string, unknown> = { action: input.action };

  await db.transaction(async (tx) => {
    switch (input.action) {
      case "move": {
        const locationId = input.locationId;
        if (!locationId) {
          throw new ValidationError("Choose where these items should go.", {
            locationId: ["A location is required."],
          });
        }
        await assertLocationInProperty(propertyId, locationId);
        await tx
          .update(items)
          .set({ ...baseUpdates, locationId })
          .where(and(eq(items.propertyId, propertyId), inArray(items.id, ids)));
        diff = { ...diff, locationId };
        break;
      }
      case "tag": {
        const tag = input.tag?.trim();
        if (!tag) {
          throw new ValidationError("Type a tag to add.", { tag: ["A tag is required."] });
        }
        await tx
          .update(items)
          .set({
            ...baseUpdates,
            tags: sql`CASE WHEN ${tag} = ANY(${items.tags}) THEN ${items.tags} ELSE array_append(${items.tags}, ${tag}) END`,
          })
          .where(and(eq(items.propertyId, propertyId), inArray(items.id, ids)));
        diff = { ...diff, tag };
        break;
      }
      case "categorize": {
        const categoryId = input.categoryId;
        if (!categoryId) {
          throw new ValidationError("Choose a category.", {
            categoryId: ["A category is required."],
          });
        }
        await assertCategoryInProperty(propertyId, categoryId);
        await tx
          .update(items)
          .set({ ...baseUpdates, categoryId })
          .where(and(eq(items.propertyId, propertyId), inArray(items.id, ids)));
        diff = { ...diff, categoryId };
        break;
      }
      case "archive": {
        await tx
          .update(items)
          .set({ ...baseUpdates, archivedAt: now })
          .where(and(eq(items.propertyId, propertyId), inArray(items.id, ids)));
        diff = { ...diff, archived: true };
        break;
      }
      default:
        throw new ValidationError("That bulk action isn't supported.");
    }
  });

  for (const id of ids) {
    await writeAudit(actor, {
      propertyId,
      action: `item.bulk_${input.action}`,
      entityType: "item",
      entityId: id,
      diff,
    });
  }
}
