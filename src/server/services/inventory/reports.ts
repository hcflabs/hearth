import { and, asc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { attachments } from "@/server/db/schema/attachments";
import {
  itemCategories,
  items,
  locations,
  type ItemStatus,
} from "@/server/db/schema/inventory";
import { properties } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import {
  EMPTY_CURRENCY_TOTALS,
  type CurrencyTotals,
  type InsuranceGroupBy,
  type InsuranceReportData,
  type InsuranceReportGroup,
  type InsuranceReportRow,
} from "@/lib/reports";
import { requirePropertyAccess } from "../authorization";
import { ITEM_STATUSES } from "./items";

export interface InsuranceReportFilters {
  locationId?: string;
  categoryId?: string;
  status?: ItemStatus | string;
  missingDocuments?: boolean;
  groupBy?: InsuranceGroupBy;
}

export type { InsuranceReportData, InsuranceReportRow } from "@/lib/reports";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function parseStatusFilter(status: unknown): ItemStatus | null {
  if (status === undefined || status === null || status === "") return null;
  if (typeof status === "string" && (ITEM_STATUSES as readonly string[]).includes(status)) {
    return status as ItemStatus;
  }
  throw new ValidationError("Choose a valid item status.", {
    status: ["Choose owned, loaned, sold, disposed, or lost."],
  });
}

function parseGroupBy(value: unknown): InsuranceGroupBy {
  if (value === "currency" || value === "location" || value === "category") return value;
  return "category";
}

function parseOptionalUuid(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !isUuid(value)) {
    throw new ValidationError("Choose a valid filter.", {
      [field]: ["That filter value isn't valid."],
    });
  }
  return value;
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

function groupKeyFor(row: InsuranceReportRow, groupBy: InsuranceGroupBy, currency: string): string {
  if (groupBy === "currency") return currency;
  if (groupBy === "location") return row.locationName ?? "Unassigned";
  return row.categoryName ?? "Uncategorized";
}

function emptyTotals(): CurrencyTotals {
  return { ...EMPTY_CURRENCY_TOTALS };
}

function addToTotals(totals: CurrencyTotals, row: InsuranceReportRow): void {
  totals.count += 1;
  totals.purchaseCostCents += row.purchaseCostCents ?? 0;
  totals.currentValueCents += row.currentValueCents ?? 0;
  totals.replacementCostCents += row.replacementCostCents ?? 0;
  totals.insuredValueCents += row.insuredValueCents ?? 0;
}

/**
 * Builds the valuation and insurance schedule for a property. Totals are
 * grouped by the property's currency, items are grouped for preview by the
 * requested dimension, and missing photo/receipt documents are counted.
 * Enforces property read access.
 */
export async function getInsuranceReport(
  actor: Actor,
  propertyId: string,
  filters: InsuranceReportFilters = {},
): Promise<InsuranceReportData> {
  if (!propertyId || !isUuid(propertyId)) {
    throw new NotFoundError("We couldn't find that property.");
  }
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const propertyRows = await db
    .select({ id: properties.id, currency: properties.currency, archivedAt: properties.archivedAt })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  const property = propertyRows[0];
  if (!property || property.archivedAt) {
    throw new NotFoundError("We couldn't find that property.");
  }

  const conditions: SQL[] = [eq(items.propertyId, propertyId), isNull(items.archivedAt)];

  const locationId = parseOptionalUuid(filters.locationId, "locationId");
  if (locationId) {
    const subtree = await descendantLocationIds(propertyId, locationId);
    conditions.push(inArray(items.locationId, subtree));
  }
  const categoryId = parseOptionalUuid(filters.categoryId, "categoryId");
  if (categoryId) {
    conditions.push(eq(items.categoryId, categoryId));
  }
  const status = parseStatusFilter(filters.status);
  if (status) {
    conditions.push(eq(items.status, status));
  }

  const hasPhotoSql = sql<boolean>`EXISTS (
    SELECT 1 FROM ${attachments} att
    WHERE att.property_id = ${items.propertyId}
      AND att.entity_type = 'item'
      AND att.entity_id = ${items.id}
      AND att.kind = 'photo'
  )`;
  const hasReceiptSql = sql<boolean>`EXISTS (
    SELECT 1 FROM ${attachments} att
    WHERE att.property_id = ${items.propertyId}
      AND att.entity_type = 'item'
      AND att.entity_id = ${items.id}
      AND att.kind = 'receipt'
  )`;

  if (filters.missingDocuments) {
    conditions.push(sql`(NOT (${hasPhotoSql}) OR NOT (${hasReceiptSql}))`);
  }

  const rows = await db
    .select({
      id: items.id,
      name: items.name,
      assetTag: items.assetTag,
      categoryId: items.categoryId,
      categoryName: itemCategories.name,
      locationId: items.locationId,
      locationName: locations.name,
      status: items.status,
      condition: items.condition,
      purchaseCostCents: items.purchaseCostCents,
      currentValueCents: items.currentValueCents,
      replacementCostCents: items.replacementCostCents,
      insuredValueCents: items.insuredValueCents,
      hasPhoto: hasPhotoSql,
      hasReceipt: hasReceiptSql,
    })
    .from(items)
    .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
    .leftJoin(locations, eq(items.locationId, locations.id))
    .where(and(...conditions))
    .orderBy(asc(items.name), asc(items.id));

  const reportRows: InsuranceReportRow[] = rows.map((row) => ({
    ...row,
    categoryName: row.categoryName ?? null,
    locationName: row.locationName ?? null,
    hasPhoto: Boolean(row.hasPhoto),
    hasReceipt: Boolean(row.hasReceipt),
  }));

  const currency = property.currency;
  const totalsByCurrency: Record<string, CurrencyTotals> = {};
  const totalsForCurrency = emptyTotals();
  totalsByCurrency[currency] = totalsForCurrency;
  let missingPhotoCount = 0;
  let missingReceiptCount = 0;

  for (const row of reportRows) {
    addToTotals(totalsForCurrency, row);
    if (!row.hasPhoto) missingPhotoCount += 1;
    if (!row.hasReceipt) missingReceiptCount += 1;
  }

  const groupBy = parseGroupBy(filters.groupBy);
  const buckets = new Map<string, InsuranceReportRow[]>();
  for (const row of reportRows) {
    const key = groupKeyFor(row, groupBy, currency);
    const bucket = buckets.get(key) ?? [];
    bucket.push(row);
    buckets.set(key, bucket);
  }
  const groups: InsuranceReportGroup[] = [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, groupItems]) => ({ key, items: groupItems }));

  return {
    currency,
    groupBy,
    totalsByCurrency,
    groups,
    missingPhotoCount,
    missingReceiptCount,
  };
}
