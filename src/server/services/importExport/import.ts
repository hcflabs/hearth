import { isUuid } from "@/server/validation/uuid";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { attachments } from "@/server/db/schema/attachments";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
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
  type ItemStatus,
  type ItemFieldType,
  type ItemRelation,
  type MaintenanceIntervalUnit,
  type MaintenanceTriggerType,
} from "@/server/db/schema/inventory";
import { metricReadings, metrics, type MetricAggregation, type MetricKind } from "@/server/db/schema/metrics";
import { projectExpenses, projects, tasks, type ProjectPriority, type ProjectStatus, type TaskStatus } from "@/server/db/schema/projects";
import { propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { AppError, NotFoundError, ValidationError } from "@/server/http/errors";
import { validateDatasetRow } from "@/server/validation/datasets";
import { validateCustomFields } from "../inventory/fieldDefinitions";
import { computeNextDue, formatDueDate } from "../inventory/maintenance";
import { roundCurrency } from "../metrics";
import { loadRecordForActor } from "../recordAccess";
import type { ApiTokenScope } from "@/server/auth/scopes";
import {
  isImportModule,
  mapHeaders,
  parseCsv,
  type ImportModule,
} from "./csv";

export const IMPORT_MAX_ROWS = config.IMPORT_MAX_ROWS;

export interface ImportInput {
  module: ImportModule;
  csv: string;
  datasetId?: string;
  onConflict?: "skip" | "update";
}

export interface ImportError {
  row: number;
  field?: string;
  message: string;
}

export interface DryRunResult {
  counts: { total: number; valid: number; invalid: number };
  errors: ImportError[];
  preview: unknown[];
  previewToken: string;
}

export interface CommitResult {
  inserted: number;
  updated: number;
  skipped: number;
  errors: ImportError[];
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface PreparedRow {
  row: number;
  values?: Record<string, unknown>;
  errors: ImportError[];
}

interface PrepareContext {
  actor: Actor;
  propertyId: string;
  module: ImportModule;
  datasetId?: string;
  columns?: DatasetColumn[];
  fieldDefinitions?: { key: string; label: string; type: string }[];
}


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
const TIME_INTERVAL_UNITS: readonly MaintenanceIntervalUnit[] = ["days", "weeks", "months", "years"];
const MILEAGE_INTERVAL_UNITS: readonly MaintenanceIntervalUnit[] = ["miles", "kilometers"];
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
const MAX_MONEY = 1_000_000_000_000;
const MAX_TEXT = 5000;


function makeError(row: number, error: unknown, fallbackField?: string): ImportError {
  if (error instanceof ValidationError) {
    const issues = error.issues ?? {};
    const firstKey = Object.keys(issues)[0];
    if (firstKey) {
      return {
        row,
        field: firstKey,
        message: issues[firstKey]?.[0] ?? error.message,
      };
    }
    return { row, field: fallbackField, message: error.message };
  }
  if (error instanceof Error) {
    return { row, field: fallbackField, message: error.message };
  }
  return { row, field: fallbackField, message: "Something about this row didn't look right." };
}

function issue(field: string, message: string): never {
  throw new ValidationError(message, { [field]: [message] });
}

function requireText(value: string | undefined, field: string, message: string, max = 200): string {
  const text = (value ?? "").trim();
  if (!text) issue(field, message);
  if (text.length > max) issue(field, `Keep it under ${max} characters.`);
  return text;
}

function optionalText(value: string | undefined, field: string, max = MAX_TEXT): string | null {
  if (value === undefined || value === null) return null;
  const text = value.trim();
  if (text.length > max) issue(field, `Keep it under ${max} characters.`);
  return text ? text : null;
}

function optionalRaw(value: string | undefined): string {
  return (value ?? "").trim();
}

function parseEnum<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  field: string,
  label: string,
): T {
  const text = (value ?? "").trim();
  if ((allowed as readonly string[]).includes(text)) return text as T;
  issue(field, `Choose ${allowed.join(", ")}.`);
  void label;
}

function optionalEnum<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  field: string,
): T | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const text = value.trim();
  if ((allowed as readonly string[]).includes(text)) return text as T;
  issue(field, `Choose one of: ${allowed.join(", ")}.`);
}

function parseBool(value: string | undefined, field: string, fallback?: boolean): boolean {
  const text = (value ?? "").trim().toLowerCase();
  if (text === "") {
    if (fallback !== undefined) return fallback;
    issue(field, "Use true or false.");
  }
  if (["true", "1", "yes", "y", "on"].includes(text)) return true;
  if (["false", "0", "no", "n", "off"].includes(text)) return false;
  issue(field, "Use true or false.");
}

function optionalInt(
  value: string | undefined,
  field: string,
  min: number,
  max: number,
): number | undefined {
  const text = (value ?? "").trim();
  if (text === "") return undefined;
  const numeric = Number(text);
  if (!Number.isInteger(numeric) || numeric < min || numeric > max) {
    issue(field, `Use a whole number between ${min} and ${max}.`);
  }
  return numeric;
}

function optionalMoney(value: string | undefined, field: string): number | null {
  const text = (value ?? "").trim();
  if (text === "") return null;
  const numeric = Number(text);
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > MAX_MONEY) {
    issue(field, "Amounts must be whole cents, zero or more.");
  }
  return numeric;
}

function optionalNumber(value: string | undefined, field: string): number | null {
  const text = (value ?? "").trim();
  if (text === "") return null;
  const numeric = Number(text);
  if (!Number.isFinite(numeric) || Math.abs(numeric) > MAX_MONEY) {
    issue(field, "Enter a valid number.");
  }
  return numeric;
}

function parseDateOnlyValue(value: string | undefined, field: string): string {
  const text = (value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    issue(field, "Use a date like 2026-01-31.");
  }
  const parsed = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    issue(field, "That date doesn't look right.");
  }
  return text;
}

function optionalDate(value: string | undefined, field: string): string | null {
  const text = (value ?? "").trim();
  if (text === "") return null;
  return parseDateOnlyValue(text, field);
}

function parseJsonArray(value: string | undefined, field: string): string[] | null {
  const text = (value ?? "").trim();
  if (text === "") return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) issue(field, "Expected a list.");
    const cleaned: string[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && item.trim()) {
        const trimmed = item.trim();
        if (!cleaned.includes(trimmed)) cleaned.push(trimmed);
      }
    }
    return cleaned;
  } catch (error) {
    if (error instanceof AppError) throw error;
    const parts = text
      .split(/[;|]/)
      .map((part) => part.trim())
      .filter(Boolean);
    return [...new Set(parts)];
  }
}

function parseJsonObject(value: string | undefined, field: string): Record<string, unknown> | null {
  const text = (value ?? "").trim();
  if (text === "") return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      issue(field, "Expected an object of custom fields.");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof AppError) throw error;
    issue(field, "Custom fields should be valid JSON.");
  }
}

function getField(fields: Record<string, string>, key: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : undefined;
}

async function lookupItemId(
  propertyId: string,
  fields: Record<string, string>,
  idField = "item_id",
  tagField = "item_asset_tag",
): Promise<string> {
  const id = optionalRaw(getField(fields, idField));
  if (id) {
    if (!isUuid(id)) issue(idField, "That item ID isn't valid.");
    const rows = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.id, id), eq(items.propertyId, propertyId), isNull(items.archivedAt)))
      .limit(1);
    if (!rows[0]) issue(idField, "That item isn't part of this property.");
    return id;
  }
  const tag = optionalRaw(getField(fields, tagField));
  if (tag) {
    const rows = await db
      .select({ id: items.id })
      .from(items)
      .where(
        and(
          eq(items.propertyId, propertyId),
          sql`lower(${items.assetTag}) = ${tag.toLowerCase()}`,
          isNull(items.archivedAt),
        ),
      )
      .limit(1);
    if (!rows[0]) issue(tagField, "No item with that asset tag was found.");
    return rows[0].id;
  }
  issue(idField, "Choose an item from this property.");
}

async function lookupProjectId(
  propertyId: string,
  fields: Record<string, string>,
  idField = "project_id",
  externalField = "project_external_id",
): Promise<string> {
  const id = optionalRaw(getField(fields, idField));
  if (id) {
    if (!isUuid(id)) issue(idField, "That project ID isn't valid.");
    const rows = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.propertyId, propertyId), isNull(projects.archivedAt)))
      .limit(1);
    if (!rows[0]) issue(idField, "That project isn't part of this property.");
    return id;
  }
  const externalId = optionalRaw(getField(fields, externalField));
  if (externalId) {
    const rows = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.propertyId, propertyId),
          eq(projects.externalId, externalId),
          isNull(projects.archivedAt),
        ),
      )
      .limit(1);
    if (!rows[0]) issue(externalField, "No project with that external ID was found.");
    return rows[0].id;
  }
  issue(idField, "Choose a project from this property.");
}

async function assertLocationInProperty(propertyId: string, locationId: string): Promise<void> {
  const rows = await db
    .select({ id: locations.id })
    .from(locations)
    .where(and(eq(locations.id, locationId), eq(locations.propertyId, propertyId)))
    .limit(1);
  if (!rows[0]) issue("location_id", "That location isn't part of this property.");
}

async function assertCategoryInProperty(propertyId: string, categoryId: string): Promise<void> {
  const rows = await db
    .select({ id: itemCategories.id })
    .from(itemCategories)
    .where(and(eq(itemCategories.id, categoryId), eq(itemCategories.propertyId, propertyId)))
    .limit(1);
  if (!rows[0]) issue("category_id", "That category isn't part of this property.");
}

async function assertAttachmentInProperty(propertyId: string, attachmentId: string): Promise<void> {
  if (!isUuid(attachmentId)) issue("attachment_id", "That attachment ID isn't valid.");
  const rows = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(and(eq(attachments.id, attachmentId), eq(attachments.propertyId, propertyId)))
    .limit(1);
  if (!rows[0]) issue("attachment_id", "That attachment isn't part of this property.");
}

function parseUuidFieldValue(value: string | undefined, field: string): string | null {
  const text = optionalRaw(value);
  if (!text) return null;
  if (!isUuid(text)) issue(field, "That ID isn't valid.");
  return text;
}

async function normalizeItemRow(
  propertyId: string,
  fields: Record<string, string>,
): Promise<Record<string, unknown>> {
  const name = requireText(getField(fields, "name"), "name", "Give this item a name.", 200);
  const values: Record<string, unknown> = { name };

  const optionalTextFields: Array<[string, string, number]> = [
    ["description", "description", MAX_TEXT],
    ["notes", "notes", MAX_TEXT],
    ["unit", "unit", 40],
    ["serialNumber", "serial_number", 200],
    ["sku", "sku", 120],
    ["barcode", "barcode", 120],
    ["model", "model", 200],
    ["manufacturer", "manufacturer", 200],
    ["brand", "brand", 200],
    ["purchaseVendor", "purchase_vendor", 200],
    ["receiptNumber", "receipt_number", 200],
    ["warrantyProvider", "warranty_provider", 200],
    ["warrantyNotes", "warranty_notes", MAX_TEXT],
  ];
  for (const [dbKey, csvKey, max] of optionalTextFields) {
    const raw = getField(fields, csvKey);
    if (raw !== undefined) values[dbKey] = optionalText(raw, csvKey, max);
  }

  const conditionRaw = getField(fields, "condition");
  if (conditionRaw !== undefined) {
    values.condition =
      conditionRaw.trim() === ""
        ? "unknown"
        : optionalEnum(conditionRaw, ITEM_CONDITIONS, "condition");
  }
  const statusRaw = getField(fields, "status");
  if (statusRaw !== undefined) {
    values.status =
      statusRaw.trim() === "" ? "owned" : optionalEnum(statusRaw, ITEM_STATUSES, "status");
  }

  const quantityRaw = getField(fields, "quantity");
  if (quantityRaw !== undefined) {
    const text = quantityRaw.trim();
    if (text === "") values.quantity = "1";
    else {
      const numeric = Number(text);
      if (!Number.isFinite(numeric) || numeric < 0 || numeric > 1_000_000_000) {
        issue("quantity", "Enter a number of zero or more.");
      }
      values.quantity = String(numeric);
    }
  }

  const reorderRaw = getField(fields, "reorder_point");
  if (reorderRaw !== undefined) {
    const text = reorderRaw.trim();
    if (text === "") values.reorderPoint = null;
    else {
      const numeric = Number(text);
      if (!Number.isFinite(numeric) || numeric < 0) {
        issue("reorder_point", "Enter a number of zero or more.");
      }
      values.reorderPoint = String(numeric);
    }
  }

  const modelYearRaw = getField(fields, "model_year");
  if (modelYearRaw !== undefined) {
    values.modelYear = optionalInt(modelYearRaw, "model_year", 1000, 9999) ?? null;
  }

  const moneyFields: Array<[string, string]> = [
    ["purchaseCostCents", "purchase_cost_cents"],
    ["currentValueCents", "current_value_cents"],
    ["replacementCostCents", "replacement_cost_cents"],
    ["insuredValueCents", "insured_value_cents"],
  ];
  for (const [dbKey, csvKey] of moneyFields) {
    const raw = getField(fields, csvKey);
    if (raw !== undefined) values[dbKey] = optionalMoney(raw, csvKey);
  }

  const dateFields: Array<[string, string]> = [
    ["purchaseDate", "purchase_date"],
    ["valuationDate", "valuation_date"],
    ["warrantyExpiresOn", "warranty_expires_on"],
    ["expiresOn", "expires_on"],
  ];
  for (const [dbKey, csvKey] of dateFields) {
    const raw = getField(fields, csvKey);
    if (raw !== undefined) values[dbKey] = optionalDate(raw, csvKey);
  }

  const tagsRaw = getField(fields, "tags");
  if (tagsRaw !== undefined) {
    values.tags = parseJsonArray(tagsRaw, "tags") ?? [];
  }

  const externalRaw = getField(fields, "external_id");
  if (externalRaw !== undefined) {
    values.externalId = optionalText(externalRaw, "external_id", 200);
  }

  const assetTagRaw = getField(fields, "asset_tag");
  if (assetTagRaw !== undefined) {
    values.assetTag = optionalText(assetTagRaw, "asset_tag", 64);
  }

  const locationId = parseUuidFieldValue(getField(fields, "location_id"), "location_id");
  if (locationId) await assertLocationInProperty(propertyId, locationId);
  if (locationId) values.locationId = locationId;
  const categoryId = parseUuidFieldValue(getField(fields, "category_id"), "category_id");
  if (categoryId) await assertCategoryInProperty(propertyId, categoryId);
  if (categoryId) values.categoryId = categoryId;
  const parentItemId = parseUuidFieldValue(getField(fields, "parent_item_id"), "parent_item_id");
  if (parentItemId) {
    const rows = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.id, parentItemId), eq(items.propertyId, propertyId)))
      .limit(1);
    if (!rows[0]) issue("parent_item_id", "That container item isn't part of this property.");
    values.parentItemId = parentItemId;
  }

  // Custom fields validate against the property's field definitions. Exported
  // custom fields are JSON; missing values are treated as {} so required
  // definitions are still enforced.
  const customFieldsRaw = getField(fields, "custom_fields");
  const customFields = parseJsonObject(customFieldsRaw, "custom_fields") ?? {};
  values.customFields = await validateCustomFields(propertyId, customFields);

  // Touch each nullable FK column so inserts stay explicit and updates only
  // change columns that were present in the CSV.
  void values;
  return values;
}

async function normalizeFieldDefinitionRow(
  fields: Record<string, string>,
): Promise<Record<string, unknown>> {
  const rawKey = (getField(fields, "key") ?? "").trim().toLowerCase();
  if (!rawKey) issue("key", "A field key is required.");
  if (!/^[a-z][a-z0-9_]*$/.test(rawKey) || rawKey.length > 64) {
    issue("key", "Use lowercase letters, numbers, and underscores, starting with a letter.");
  }
  const label = requireText(getField(fields, "label"), "label", "Give this field a label.", 120);
  const type = parseEnum(getField(fields, "type"), FIELD_TYPES, "type", "field type");
  let options: string[] | null = null;
  if (type === "select") {
    options = parseJsonArray(getField(fields, "options"), "options");
    if (!options || options.length === 0) {
      issue("options", "Choice fields need one or more options.");
    }
  }
  const required = getField(fields, "required") !== undefined
    ? parseBool(getField(fields, "required"), "required", false)
    : false;
  return { key: rawKey, label, type, options, required };
}

async function normalizeMaintenancePlanRow(
  propertyId: string,
  fields: Record<string, string>,
): Promise<Record<string, unknown>> {
  const itemId = await lookupItemId(propertyId, fields);
  const name = requireText(getField(fields, "name"), "name", "Give this plan a name.", 200);
  const rawTriggerType = optionalRaw(getField(fields, "trigger_type"));
  const triggerType: MaintenanceTriggerType = rawTriggerType
    ? parseEnum(rawTriggerType, TRIGGER_TYPES, "trigger_type", "trigger type")
    : "time";
  let intervalValue: number | null = null;
  let intervalUnit: MaintenanceIntervalUnit | null = null;
  const lastPerformedOn = optionalDate(getField(fields, "last_performed_on"), "last_performed_on");
  let nextDueOn = optionalDate(getField(fields, "next_due_on"), "next_due_on");
  if (triggerType !== "manual") {
    const parsedIntervalValue = optionalInt(
      getField(fields, "interval_value"),
      "interval_value",
      1,
      100000,
    );
    if (parsedIntervalValue === undefined) issue("interval_value", "Enter how often this comes around.");
    intervalValue = parsedIntervalValue!;
    intervalUnit = parseEnum(
      getField(fields, "interval_unit"),
      INTERVAL_UNITS,
      "interval_unit",
      "interval unit",
    );
    if (triggerType === "time" && !TIME_INTERVAL_UNITS.includes(intervalUnit)) {
      issue("interval_unit", "Choose days, weeks, months, or years.");
    }
    if (triggerType === "mileage" && !MILEAGE_INTERVAL_UNITS.includes(intervalUnit)) {
      issue("interval_unit", "Choose miles or kilometers.");
    }
    if (triggerType === "time" && !nextDueOn) {
      nextDueOn = formatDueDate(
        computeNextDue({
          intervalValue: intervalValue!,
          intervalUnit,
          lastPerformedOn,
          createdAt: new Date(),
        }),
      );
    }
  }
  const values: Record<string, unknown> = {
    itemId,
    name,
    triggerType,
    intervalValue,
    intervalUnit,
    lastPerformedOn,
    nextDueOn: nextDueOn ?? null,
    isActive: getField(fields, "is_active") !== undefined
      ? parseBool(getField(fields, "is_active"), "is_active", true)
      : true,
    externalId: optionalText(getField(fields, "external_id"), "external_id", 200),
    instructions: optionalText(getField(fields, "instructions"), "instructions", MAX_TEXT),
    partsNeeded: parseJsonArray(getField(fields, "parts_needed"), "parts_needed"),
    provider: optionalText(getField(fields, "provider"), "provider", 200),
    contact: optionalText(getField(fields, "contact"), "contact", 200),
    estimatedCostCents: optionalMoney(getField(fields, "estimated_cost_cents"), "estimated_cost_cents"),
  };
  return values;
}

async function normalizeMaintenanceLogRow(
  propertyId: string,
  fields: Record<string, string>,
): Promise<Record<string, unknown>> {
  const itemId = await lookupItemId(propertyId, fields);
  const performedOn = parseDateOnlyValue(getField(fields, "performed_on"), "performed_on");
  let planId: string | null = null;
  const rawPlanId = optionalRaw(getField(fields, "plan_id"));
  if (rawPlanId) {
    if (!isUuid(rawPlanId)) issue("plan_id", "That plan ID isn't valid.");
    const rows = await db
      .select({ id: maintenancePlans.id })
      .from(maintenancePlans)
      .where(and(eq(maintenancePlans.id, rawPlanId), eq(maintenancePlans.propertyId, propertyId)))
      .limit(1);
    if (!rows[0]) issue("plan_id", "That maintenance plan isn't part of this property.");
    planId = rawPlanId;
  }
  return {
    itemId,
    planId,
    performedOn,
    costCents: optionalMoney(getField(fields, "cost_cents"), "cost_cents"),
    notes: optionalText(getField(fields, "notes"), "notes", MAX_TEXT),
  };
}

async function normalizeLoanRow(
  propertyId: string,
  fields: Record<string, string>,
): Promise<Record<string, unknown>> {
  const itemId = await lookupItemId(propertyId, fields);
  const borrowerName = requireText(
    getField(fields, "borrower_name"),
    "borrower_name",
    "Who is borrowing this?",
    200,
  );
  return {
    itemId,
    borrowerName,
    borrowerContact: optionalText(getField(fields, "borrower_contact"), "borrower_contact", 200),
    loanedOn: optionalDate(getField(fields, "loaned_on"), "loaned_on") ?? new Date().toISOString().slice(0, 10),
    dueOn: optionalDate(getField(fields, "due_on"), "due_on"),
    returnedOn: optionalDate(getField(fields, "returned_on"), "returned_on"),
    notes: optionalText(getField(fields, "notes"), "notes", MAX_TEXT),
  };
}

async function normalizeLinkRow(
  propertyId: string,
  fields: Record<string, string>,
): Promise<Record<string, unknown>> {
  const itemId = await lookupItemId(propertyId, fields);
  const relatedItemId = await lookupItemId(
    propertyId,
    fields,
    "related_item_id",
    "related_item_asset_tag",
  );
  if (itemId === relatedItemId) {
    issue("related_item_id", "An item can't be linked to itself.");
  }
  const relation = parseEnum(getField(fields, "relation"), ITEM_RELATIONS, "relation", "relation");
  const notes = optionalText(getField(fields, "notes"), "notes", MAX_TEXT);
  return { itemId, relatedItemId, relation, notes };
}

async function normalizeProjectRow(fields: Record<string, string>): Promise<Record<string, unknown>> {
  const name = requireText(getField(fields, "name"), "name", "Give this project a name.", 200);
  const status = getField(fields, "status") === undefined || !getField(fields, "status")?.trim()
    ? "planned"
    : parseEnum(getField(fields, "status"), PROJECT_STATUSES, "status", "status");
  const priority =
    getField(fields, "priority") === undefined || !getField(fields, "priority")?.trim()
      ? "medium"
      : parseEnum(getField(fields, "priority"), PROJECT_PRIORITIES, "priority", "priority");
  const startDate = optionalDate(getField(fields, "start_date"), "start_date");
  const targetDate = optionalDate(getField(fields, "target_date"), "target_date");
  if (startDate && targetDate && startDate > targetDate) {
    issue("target_date", "Pick a target date on or after the start date.");
  }
  return {
    name,
    description: optionalText(getField(fields, "description"), "description", MAX_TEXT),
    status,
    priority,
    budgetCents: optionalMoney(getField(fields, "budget_cents"), "budget_cents"),
    startDate,
    targetDate,
    tags: parseJsonArray(getField(fields, "tags"), "tags") ?? [],
    externalId: optionalText(getField(fields, "external_id"), "external_id", 200),
  };
}

async function normalizeTaskRow(
  propertyId: string,
  fields: Record<string, string>,
): Promise<Record<string, unknown>> {
  const projectId = await lookupProjectId(propertyId, fields);
  const title = requireText(getField(fields, "title"), "title", "Give this task a name.", 200);
  const status =
    getField(fields, "status") === undefined || !getField(fields, "status")?.trim()
      ? "todo"
      : parseEnum(getField(fields, "status"), TASK_STATUSES, "status", "status");
  const assigneeId = optionalRaw(getField(fields, "assignee_id")) || null;
  if (assigneeId) {
    const rows = await db
      .select({ id: user.id, role: user.role, banned: user.banned })
      .from(user)
      .where(eq(user.id, assigneeId))
      .limit(1);
    const assignee = rows[0];
    if (!assignee || assignee.banned) issue("assignee_id", "That person doesn't have access.");
    if (assignee.role !== "admin") {
      const membership = await db
        .select({ id: propertyMembers.id })
        .from(propertyMembers)
        .where(
          and(eq(propertyMembers.propertyId, propertyId), eq(propertyMembers.userId, assigneeId)),
        )
        .limit(1);
      if (!membership[0]) issue("assignee_id", "That person doesn't have access to this property.");
    }
  }
  return {
    projectId,
    title,
    description: optionalText(getField(fields, "description"), "description", MAX_TEXT),
    status,
    assigneeId,
    dueDate: optionalDate(getField(fields, "due_date"), "due_date"),
    estimatedCostCents: optionalMoney(getField(fields, "estimated_cost_cents"), "estimated_cost_cents"),
    sortOrder: optionalInt(getField(fields, "sort_order"), "sort_order", 0, 1_000_000) ?? 0,
  };
}

async function normalizeExpenseRow(
  propertyId: string,
  fields: Record<string, string>,
): Promise<Record<string, unknown>> {
  const projectId = await lookupProjectId(propertyId, fields);
  const description = requireText(
    getField(fields, "description"),
    "description",
    "Describe this expense.",
    1000,
  );
  const amountCents = optionalMoney(getField(fields, "amount_cents"), "amount_cents");
  if (amountCents === null) issue("amount_cents", "Enter a valid amount.");
  const incurredOn = parseDateOnlyValue(getField(fields, "incurred_on"), "incurred_on");
  let taskId: string | null = null;
  const rawTaskId = optionalRaw(getField(fields, "task_id"));
  if (rawTaskId) {
    if (!isUuid(rawTaskId)) issue("task_id", "That task ID isn't valid.");
    const rows = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.id, rawTaskId), eq(tasks.projectId, projectId)))
      .limit(1);
    if (!rows[0]) issue("task_id", "That task isn't on this project.");
    taskId = rawTaskId;
  }
  let attachmentId: string | null = null;
  const rawAttachmentId = optionalRaw(getField(fields, "attachment_id"));
  if (rawAttachmentId) {
    await assertAttachmentInProperty(propertyId, rawAttachmentId);
    attachmentId = rawAttachmentId;
  }
  return {
    projectId,
    taskId,
    description,
    amountCents,
    incurredOn,
    category: optionalText(getField(fields, "category"), "category", 120),
    attachmentId,
  };
}

async function normalizeMetricRow(fields: Record<string, string>): Promise<Record<string, unknown>> {
  const name = requireText(getField(fields, "name"), "name", "Give this metric a name.", 200);
  const kind = parseEnum(getField(fields, "kind"), METRIC_KINDS, "kind", "kind");
  const unit = requireText(getField(fields, "unit"), "unit", "Add a unit for this metric.", 50);
  const aggregation = parseEnum(
    getField(fields, "aggregation"),
    AGGREGATIONS,
    "aggregation",
    "aggregation",
  );
  let targetValue = optionalNumber(getField(fields, "target_value"), "target_value");
  if (targetValue !== null && kind === "currency") targetValue = roundCurrency(targetValue);
  return {
    name,
    description: optionalText(getField(fields, "description"), "description", MAX_TEXT),
    kind,
    unit,
    category: optionalText(getField(fields, "category"), "category", 120),
    aggregation,
    targetValue,
    isActive:
      getField(fields, "is_active") !== undefined
        ? parseBool(getField(fields, "is_active"), "is_active", true)
        : true,
  };
}

async function normalizeReadingRow(
  propertyId: string,
  fields: Record<string, string>,
): Promise<Record<string, unknown>> {
  const metricId = optionalRaw(getField(fields, "metric_id"));
  if (!metricId || !isUuid(metricId)) issue("metric_id", "Choose a metric.");
  const metricRows = await db
    .select({ id: metrics.id, kind: metrics.kind })
    .from(metrics)
    .where(and(eq(metrics.id, metricId), eq(metrics.propertyId, propertyId)))
    .limit(1);
  const metric = metricRows[0];
  if (!metric) issue("metric_id", "That metric isn't part of this property.");
  let value = optionalNumber(getField(fields, "value"), "value");
  if (value === null) issue("value", "Enter a valid number.");
  if (metric.kind === "currency") value = roundCurrency(value!);
  const recordedOn = parseDateOnlyValue(getField(fields, "recorded_on"), "recorded_on");
  return {
    metricId,
    metricKind: metric.kind,
    value,
    recordedOn,
    notes: optionalText(getField(fields, "notes"), "notes", 2000),
  };
}

function parseDatasetCell(raw: string, column: DatasetColumn): unknown {
  const text = raw.trim();
  if (column.type === "boolean") {
    if (text === "") return null;
    const lower = text.toLowerCase();
    if (["true", "yes", "1", "y"].includes(lower)) return true;
    if (["false", "no", "0", "n"].includes(lower)) return false;
    return text;
  }
  if (text === "") return null;
  if (column.type === "number") {
    const numeric = Number(text);
    return Number.isFinite(numeric) ? numeric : text;
  }
  return text;
}

function normalizeDatasetRow(
  columns: DatasetColumn[],
  fields: Record<string, string>,
): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const column of columns) {
    const raw = getField(fields, column.key);
    if (raw === undefined) continue;
    data[column.key] = parseDatasetCell(raw, column);
  }
  const normalized = validateDatasetRow(columns, data);
  return {
    data: normalized,
    externalId: optionalText(getField(fields, "external_id"), "external_id", 200),
  };
}

async function loadDatasetColumns(
  propertyId: string,
  datasetId: string | undefined,
): Promise<DatasetColumn[]> {
  if (!datasetId) issue("datasetId", "Choose a dataset to import into.");
  if (!isUuid(datasetId!)) issue("datasetId", "That dataset ID isn't valid.");
  const rows = await db
    .select()
    .from(datasets)
    .where(and(eq(datasets.id, datasetId!), eq(datasets.propertyId, propertyId)))
    .limit(1);
  const dataset = rows[0];
  if (!dataset || dataset.archivedAt) throw new NotFoundError("We couldn't find that dataset.");
  return Array.isArray(dataset.columns) ? dataset.columns : [];
}

interface NormalizedFile {
  rows: PreparedRow[];
  previewHeaders: string[];
  token: string;
}

async function prepareFile(actor: Actor, propertyId: string, input: ImportInput): Promise<NormalizedFile> {
  const importModule = input.module;
  if (!isImportModule(importModule)) {
    throw new ValidationError("That module can't be imported.");
  }

  const parsed = parseCsv(input.csv);
  if (parsed.length === 0) throw new ValidationError("That CSV file is empty.");
  const rawHeaders = parsed[0]!;
  const rawDataRows = parsed.slice(1).filter((row) => row.some((cell) => cell.trim() !== ""));
  if (rawDataRows.length > IMPORT_MAX_ROWS) {
    throw new ValidationError(
      `That file has ${rawDataRows.length} rows; the limit is ${IMPORT_MAX_ROWS}. Nothing was imported.`,
    );
  }

  let canonicalByIndex: string[];
  let columns: DatasetColumn[] | undefined;

  if (importModule === "dataset_rows") {
    columns = await loadDatasetColumns(propertyId, input.datasetId);
    const normalizedColumns = new Map(
      columns.map((column) => [column.key.toLowerCase(), column.key]),
    );
    const mappedHeaders: string[] = [];
    const unknown: string[] = [];
    for (const header of rawHeaders) {
      const normalized = header
        .replace(/^\uFEFF/, "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      if (!normalized) {
        mappedHeaders.push("");
        continue;
      }
      if (normalized === "external_id" || normalized === "externalid") {
        mappedHeaders.push("external_id");
        continue;
      }
      const columnKey = normalizedColumns.get(normalized);
      if (!columnKey) {
        unknown.push(header);
        mappedHeaders.push("");
        continue;
      }
      mappedHeaders.push(columnKey);
    }
    if (unknown.length > 0) {
      const issues: Record<string, string[]> = {};
      for (const header of unknown) {
        issues[header] = ["This column isn't part of the dataset."];
      }
      throw new ValidationError(`Unknown column: ${unknown[0]}.`, issues);
    }
    canonicalByIndex = mappedHeaders;
  } else {
    const { mapped, unknown } = mapHeaders(rawHeaders, importModule);
    if (unknown.length > 0) {
      const issues: Record<string, string[]> = {};
      for (const header of unknown) {
        issues[header] = ["This column isn't recognized for this import."];
      }
      throw new ValidationError(`Unknown column: ${unknown[0]}.`, issues);
    }
    canonicalByIndex = rawHeaders.map((header) => mapped[header] ?? "");
  }

  const seenCanonical = new Set<string>();
  for (const canonical of canonicalByIndex) {
    if (!canonical) continue;
    if (seenCanonical.has(canonical)) {
      throw new ValidationError(`The column "${canonical}" appears more than once.`);
    }
    seenCanonical.add(canonical);
  }

  const context: PrepareContext = {
    actor,
    propertyId,
    module: importModule,
    datasetId: input.datasetId,
    columns,
  };

  const rows: PreparedRow[] = [];
  const seenConflictKeys = new Map<string, number>();

  for (let index = 0; index < rawDataRows.length; index += 1) {
    const cells = rawDataRows[index]!;
    const rowNumber = index + 2;
    const fields: Record<string, string> = {};
    for (let col = 0; col < canonicalByIndex.length; col += 1) {
      const canonical = canonicalByIndex[col];
      if (!canonical) continue;
      fields[canonical] = (cells[col] ?? "").trim();
    }

    try {
      const values = await normalizeModuleRow(context, fields);

      // Reject duplicate conflict keys within the same file up front so a
      // commit either applies cleanly or writes nothing at all.
      const conflictKey = conflictKeyFor(importModule, values);
      if (conflictKey) {
        const previous = seenConflictKeys.get(conflictKey);
        if (previous !== undefined) {
          throw new ValidationError(
            `This row repeats the same key as row ${previous}.`,
            { external_id: ["This key appears more than once in the file."] },
          );
        }
        seenConflictKeys.set(conflictKey, rowNumber);
      }

      rows.push({ row: rowNumber, values, errors: [] });
    } catch (error) {
      rows.push({ row: rowNumber, errors: [makeError(rowNumber, error)] });
    }
  }

  const csvHash = createHash("sha256").update(input.csv, "utf8").digest("hex");
  const tokenPayload = `${importModule}|${propertyId}|${actor.userId}|${csvHash}`;
  const token = createHmac("sha256", config.BETTER_AUTH_SECRET)
    .update(tokenPayload)
    .digest("hex");

  return { rows, previewHeaders: rawHeaders, token };
}

async function normalizeModuleRow(
  context: PrepareContext,
  fields: Record<string, string>,
): Promise<Record<string, unknown>> {
  switch (context.module) {
    case "items":
      return normalizeItemRow(context.propertyId, fields);
    case "dataset_rows":
      return normalizeDatasetRow(context.columns ?? [], fields);
    case "item_field_definitions":
      return normalizeFieldDefinitionRow(fields);
    case "maintenance_plans":
      return normalizeMaintenancePlanRow(context.propertyId, fields);
    case "maintenance_logs":
      return normalizeMaintenanceLogRow(context.propertyId, fields);
    case "item_loans":
      return normalizeLoanRow(context.propertyId, fields);
    case "item_links":
      return normalizeLinkRow(context.propertyId, fields);
    case "projects":
      return normalizeProjectRow(fields);
    case "tasks":
      return normalizeTaskRow(context.propertyId, fields);
    case "expenses":
      return normalizeExpenseRow(context.propertyId, fields);
    case "metrics":
      return normalizeMetricRow(fields);
    case "readings":
      return normalizeReadingRow(context.propertyId, fields);
  }
}

function conflictKeyFor(module: ImportModule, values: Record<string, unknown>): string | null {
  switch (module) {
    case "items": {
      const externalId = typeof values.externalId === "string" ? values.externalId : "";
      if (externalId) return `${module}:ext:${externalId}`;
      const tag = typeof values.assetTag === "string" ? values.assetTag.toLowerCase() : "";
      return tag ? `${module}:tag:${tag}` : null;
    }
    case "dataset_rows": {
      const externalId = typeof values.externalId === "string" ? values.externalId : "";
      return externalId ? `${module}:ext:${externalId}` : null;
    }
    case "item_field_definitions":
      return `${module}:${String(values.key).toLowerCase()}`;
    case "maintenance_plans": {
      const externalId = typeof values.externalId === "string" ? values.externalId : "";
      return externalId ? `${module}:ext:${externalId}` : null;
    }
    case "item_links":
      return `${module}:${String(values.itemId)}:${String(values.relatedItemId)}:${String(values.relation)}`;
    case "projects": {
      const externalId = typeof values.externalId === "string" ? values.externalId : "";
      return externalId ? `${module}:ext:${externalId}` : null;
    }
    default:
      return null;
  }
}

function verifyPreviewToken(
  actor: Actor,
  propertyId: string,
  input: ImportInput & { previewToken: string },
): void {
  const csvHash = createHash("sha256").update(input.csv, "utf8").digest("hex");
  const expected = createHmac("sha256", config.BETTER_AUTH_SECRET)
    .update(`${input.module}|${propertyId}|${actor.userId}|${csvHash}`)
    .digest("hex");
  const provided = input.previewToken.trim().toLowerCase();
  const expectedBuffer = Buffer.from(expected, "utf8");
  const providedBuffer = Buffer.from(provided, "utf8");
  const matches =
    expectedBuffer.length === providedBuffer.length &&
    timingSafeEqual(expectedBuffer, providedBuffer);
  if (!matches) {
    throw new ValidationError("That check has expired or belongs to a different file. Run the check again.");
  }
}

function importScopeForModule(module: ImportModule): ApiTokenScope {
  switch (module) {
    case "items":
      return "write:item";
    case "maintenance_plans":
      return "write:maintenance_plan";
    case "maintenance_logs":
      return "write:maintenance_log";
    case "item_loans":
      return "write:loan";
    case "item_links":
      return "write:item_link";
    case "item_field_definitions":
      return "write:field_definition";
    case "projects":
      return "write:project";
    case "tasks":
      return "write:task";
    case "expenses":
      return "write:expense";
    case "metrics":
      return "write:metric";
    case "readings":
      return "write:metric_reading";
    case "dataset_rows":
      return "write:dataset_row";
  }
}

/**
 * Validates an import without writing anything. Returns counts, row-level
 * errors, a small preview of normalized values, and an HMAC preview token that
 * `commitImport` requires before it will apply the file.
 */
export async function dryRunImport(
  actor: Actor,
  propertyId: string,
  input: ImportInput,
): Promise<DryRunResult> {
  if (!isImportModule(input.module)) {
    throw new ValidationError("That module can't be imported.");
  }
  await loadRecordForActor(actor, "property", propertyId, "write", {
    requiredScopes: [importScopeForModule(input.module)],
  });
  const prepared = await prepareFile(actor, propertyId, input);

  const errors: ImportError[] = [];
  const preview: unknown[] = [];
  let valid = 0;
  for (const row of prepared.rows) {
    if (row.errors.length > 0) {
      errors.push(...row.errors);
    } else {
      valid += 1;
      if (preview.length < 20) preview.push(row.values);
    }
  }
  return {
    counts: {
      total: prepared.rows.length,
      valid,
      invalid: prepared.rows.length - valid,
    },
    errors,
    preview,
    previewToken: prepared.token,
  };
}

/**
 * Applies a previously validated import inside a single transaction. Any row
 *-level or database error rolls the whole import back; nothing is written.
 * External-ID conflicts are skipped by default and updated when
 * `onConflict: "update"` is requested.
 */
export async function commitImport(
  actor: Actor,
  propertyId: string,
  input: ImportInput & { previewToken: string },
): Promise<CommitResult> {
  if (!isImportModule(input.module)) {
    throw new ValidationError("That module can't be imported.");
  }
  await loadRecordForActor(actor, "property", propertyId, "write", {
    requiredScopes: [importScopeForModule(input.module)],
  });
  verifyPreviewToken(actor, propertyId, input);
  const prepared = await prepareFile(actor, propertyId, input);

  const errors = prepared.rows.flatMap((row) => row.errors);
  if (errors.length > 0) {
    const invalid = prepared.rows.filter((row) => row.errors.length > 0).length;
    throw new ValidationError(
      `We found ${invalid} row${invalid === 1 ? "" : "s"} to fix. Nothing was saved.`,
    );
  }

  const onConflict = input.onConflict ?? "skip";

  return db.transaction(async (tx) => {
    const result: CommitResult = { inserted: 0, updated: 0, skipped: 0, errors: [] };
    const state: CommitState = {
      actor,
      propertyId,
      module: input.module,
      datasetId: input.datasetId,
      onConflict,
      nextAssetNumber: await highestAssetNumber(tx, propertyId),
    };

    for (const row of prepared.rows) {
      if (!row.values) continue;
      const outcome = await applyRow(tx, state, row.values);
      if (outcome === "inserted") result.inserted += 1;
      else if (outcome === "updated") result.updated += 1;
      else result.skipped += 1;
    }

    await tx.insert(auditEvents).values({
      propertyId,
      actorId: actor.userId,
      action: "import.csv",
      entityType: "property",
      entityId: propertyId,
      diff: {
        module: input.module,
        inserted: result.inserted,
        updated: result.updated,
        skipped: result.skipped,
        onConflict,
        datasetId: input.datasetId ?? null,
      },
    });

    return result;
  });
}

interface CommitState {
  actor: Actor;
  propertyId: string;
  module: ImportModule;
  datasetId?: string;
  onConflict: "skip" | "update";
  nextAssetNumber: number;
}

type Outcome = "inserted" | "updated" | "skipped";

async function highestAssetNumber(tx: Tx, propertyId: string): Promise<number> {
  const rows = await tx
    .select({ assetTag: items.assetTag })
    .from(items)
    .where(eq(items.propertyId, propertyId));
  let highest = 0;
  for (const row of rows) {
    const match = /^H-(\d+)$/.exec(row.assetTag ?? "");
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return highest;
}

function nextAssetTag(state: CommitState): string {
  state.nextAssetNumber += 1;
  return `H-${String(state.nextAssetNumber).padStart(6, "0")}`;
}

function pickUpdateColumns(
  values: Record<string, unknown>,
  allowed: string[],
): Record<string, unknown> {
  const updates: Record<string, unknown> = {};
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(values, key) && values[key] !== undefined) {
      updates[key] = values[key];
    }
  }
  return updates;
}

async function applyRow(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  switch (state.module) {
    case "items":
      return applyItem(tx, state, values);
    case "dataset_rows":
      return applyDatasetRow(tx, state, values);
    case "item_field_definitions":
      return applyFieldDefinition(tx, state, values);
    case "maintenance_plans":
      return applyMaintenancePlan(tx, state, values);
    case "maintenance_logs":
      return applyMaintenanceLog(tx, state, values);
    case "item_loans":
      return applyLoan(tx, state, values);
    case "item_links":
      return applyLink(tx, state, values);
    case "projects":
      return applyProject(tx, state, values);
    case "tasks":
      return applyTask(tx, state, values);
    case "expenses":
      return applyExpense(tx, state, values);
    case "metrics":
      return applyMetric(tx, state, values);
    case "readings":
      return applyReading(tx, state, values);
  }
}

const ITEM_UPDATE_COLUMNS = [
  "name",
  "description",
  "notes",
  "quantity",
  "unit",
  "condition",
  "status",
  "serialNumber",
  "sku",
  "barcode",
  "assetTag",
  "model",
  "modelYear",
  "manufacturer",
  "brand",
  "purchaseDate",
  "purchaseCostCents",
  "purchaseVendor",
  "receiptNumber",
  "currentValueCents",
  "valuationDate",
  "replacementCostCents",
  "insuredValueCents",
  "warrantyExpiresOn",
  "warrantyProvider",
  "warrantyNotes",
  "expiresOn",
  "reorderPoint",
  "tags",
  "customFields",
  "externalId",
  "locationId",
  "parentItemId",
  "categoryId",
];

async function applyItem(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const externalId = typeof values.externalId === "string" ? values.externalId : null;
  const assetTag = typeof values.assetTag === "string" ? values.assetTag : null;

  let existing: { id: string; assetTag: string | null; externalId: string | null } | undefined;
  if (externalId) {
    const rows = await tx
      .select({ id: items.id, assetTag: items.assetTag, externalId: items.externalId })
      .from(items)
      .where(and(eq(items.propertyId, state.propertyId), eq(items.externalId, externalId)))
      .limit(1);
    existing = rows[0];
  }
  if (!existing && assetTag) {
    const rows = await tx
      .select({ id: items.id, assetTag: items.assetTag, externalId: items.externalId })
      .from(items)
      .where(
        and(
          eq(items.propertyId, state.propertyId),
          sql`lower(${items.assetTag}) = ${assetTag.toLowerCase()}`,
        ),
      )
      .limit(1);
    existing = rows[0];
  }

  if (existing) {
    if (state.onConflict === "skip") return "skipped";
    const updates = pickUpdateColumns(values, ITEM_UPDATE_COLUMNS);
    if (updates.assetTag === null) delete updates.assetTag;
    updates.updatedAt = new Date();
    updates.updatedBy = state.actor.userId;
    await tx.update(items).set(updates).where(eq(items.id, existing.id));
    return "updated";
  }

  const insertAssetTag = assetTag || nextAssetTag(state);
  const inserted = await tx
    .insert(items)
    .values({
      propertyId: state.propertyId,
      name: String(values.name),
      description: (values.description as string | null) ?? null,
      notes: (values.notes as string | null) ?? null,
      quantity: (values.quantity as string | undefined) ?? "1",
      unit: (values.unit as string | null) ?? null,
      condition: (values.condition as ItemCondition | undefined) ?? "unknown",
      status: (values.status as ItemStatus | undefined) ?? "owned",
      serialNumber: (values.serialNumber as string | null) ?? null,
      sku: (values.sku as string | null) ?? null,
      barcode: (values.barcode as string | null) ?? null,
      assetTag: insertAssetTag,
      model: (values.model as string | null) ?? null,
      modelYear: (values.modelYear as number | null) ?? null,
      manufacturer: (values.manufacturer as string | null) ?? null,
      brand: (values.brand as string | null) ?? null,
      purchaseDate: (values.purchaseDate as string | null) ?? null,
      purchaseCostCents: (values.purchaseCostCents as number | null) ?? null,
      purchaseVendor: (values.purchaseVendor as string | null) ?? null,
      receiptNumber: (values.receiptNumber as string | null) ?? null,
      currentValueCents: (values.currentValueCents as number | null) ?? null,
      valuationDate: (values.valuationDate as string | null) ?? null,
      replacementCostCents: (values.replacementCostCents as number | null) ?? null,
      insuredValueCents: (values.insuredValueCents as number | null) ?? null,
      warrantyExpiresOn: (values.warrantyExpiresOn as string | null) ?? null,
      warrantyProvider: (values.warrantyProvider as string | null) ?? null,
      warrantyNotes: (values.warrantyNotes as string | null) ?? null,
      expiresOn: (values.expiresOn as string | null) ?? null,
      reorderPoint: (values.reorderPoint as string | null) ?? null,
      tags: (values.tags as string[] | undefined) ?? [],
      customFields: (values.customFields as Record<string, unknown> | undefined) ?? {},
      externalId,
      locationId: (values.locationId as string | null) ?? null,
      parentItemId: (values.parentItemId as string | null) ?? null,
      categoryId: (values.categoryId as string | null) ?? null,
      createdBy: state.actor.userId,
      updatedBy: state.actor.userId,
    })
    .returning({ id: items.id });
  if (!inserted[0]) throw new Error("Item insert returned no row");
  return "inserted";
}

async function applyDatasetRow(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const datasetId = state.datasetId!;
  const externalId = typeof values.externalId === "string" ? values.externalId : null;
  const data = values.data as Record<string, unknown>;

  if (externalId) {
    const rows = await tx
      .select({ id: datasetRows.id })
      .from(datasetRows)
      .where(
        and(
          eq(datasetRows.datasetId, datasetId),
          eq(datasetRows.externalId, externalId),
          isNull(datasetRows.archivedAt),
        ),
      )
      .limit(1);
    if (rows[0]) {
      if (state.onConflict === "skip") return "skipped";
      await tx
        .update(datasetRows)
        .set({ data, updatedAt: new Date(), updatedBy: state.actor.userId })
        .where(eq(datasetRows.id, rows[0].id));
      return "updated";
    }
  }

  const inserted = await tx
    .insert(datasetRows)
    .values({
      datasetId,
      propertyId: state.propertyId,
      data,
      externalId,
      createdBy: state.actor.userId,
      updatedBy: state.actor.userId,
    })
    .returning({ id: datasetRows.id });
  if (!inserted[0]) throw new Error("Dataset row insert returned no row");
  return "inserted";
}

async function applyFieldDefinition(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const key = String(values.key);
  const rows = await tx
    .select({ id: itemFieldDefinitions.id })
    .from(itemFieldDefinitions)
    .where(
      and(
        eq(itemFieldDefinitions.propertyId, state.propertyId),
        sql`lower(${itemFieldDefinitions.key}) = ${key.toLowerCase()}`,
        isNull(itemFieldDefinitions.scope),
      ),
    )
    .limit(1);
  if (rows[0]) {
    if (state.onConflict === "skip") return "skipped";
    await tx
      .update(itemFieldDefinitions)
      .set({
        label: values.label as string,
        type: values.type as ItemFieldType,
        options: values.options as string[] | null,
        required: Boolean(values.required),
        updatedAt: new Date(),
      })
      .where(eq(itemFieldDefinitions.id, rows[0].id));
    return "updated";
  }
  await tx.insert(itemFieldDefinitions).values({
    propertyId: state.propertyId,
    key,
    label: values.label as string,
    type: values.type as ItemFieldType,
    options: (values.options as string[] | null) ?? null,
    required: Boolean(values.required),
  });
  return "inserted";
}

async function applyMaintenancePlan(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const externalId =
    typeof values.externalId === "string" && values.externalId ? values.externalId : null;
  if (externalId) {
    const rows = await tx
      .select({ id: maintenancePlans.id })
      .from(maintenancePlans)
      .where(
        and(
          eq(maintenancePlans.propertyId, state.propertyId),
          eq(maintenancePlans.externalId, externalId),
        ),
      )
      .limit(1);
    if (rows[0]) {
      if (state.onConflict === "skip") return "skipped";
      await tx
        .update(maintenancePlans)
        .set({
          itemId: values.itemId as string,
          name: values.name as string,
          triggerType: values.triggerType as MaintenanceTriggerType,
          instructions: values.instructions as string | null,
          partsNeeded: values.partsNeeded as string[] | null,
          provider: values.provider as string | null,
          contact: values.contact as string | null,
          intervalValue: values.intervalValue as number | null,
          intervalUnit: values.intervalUnit as MaintenanceIntervalUnit | null,
          lastPerformedOn: values.lastPerformedOn as string | null,
          nextDueOn: values.nextDueOn as string | null,
          estimatedCostCents: values.estimatedCostCents as number | null,
          isActive: Boolean(values.isActive),
          updatedAt: new Date(),
          updatedBy: state.actor.userId,
        })
        .where(eq(maintenancePlans.id, rows[0].id));
      return "updated";
    }
  }
  await tx.insert(maintenancePlans).values({
    propertyId: state.propertyId,
    itemId: values.itemId as string,
    name: values.name as string,
    triggerType: values.triggerType as MaintenanceTriggerType,
    instructions: (values.instructions as string | null) ?? null,
    partsNeeded: (values.partsNeeded as string[] | null) ?? null,
    provider: (values.provider as string | null) ?? null,
    contact: (values.contact as string | null) ?? null,
    intervalValue: values.intervalValue as number | null,
    intervalUnit: values.intervalUnit as MaintenanceIntervalUnit | null,
    lastPerformedOn: (values.lastPerformedOn as string | null) ?? null,
    nextDueOn: (values.nextDueOn as string | null) ?? null,
    estimatedCostCents: (values.estimatedCostCents as number | null) ?? null,
    isActive: Boolean(values.isActive),
    externalId,
    createdBy: state.actor.userId,
    updatedBy: state.actor.userId,
  });
  return "inserted";
}

async function applyMaintenanceLog(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const existing = await tx
    .select({ id: maintenanceLogs.id })
    .from(maintenanceLogs)
    .where(
      and(
        eq(maintenanceLogs.propertyId, state.propertyId),
        eq(maintenanceLogs.itemId, values.itemId as string),
        eq(maintenanceLogs.performedOn, values.performedOn as string),
        values.planId
          ? eq(maintenanceLogs.planId, values.planId as string)
          : sql`${maintenanceLogs.planId} is null`,
      ),
    )
    .limit(1);
  if (existing[0]) {
    if (state.onConflict === "skip") return "skipped";
    await tx
      .update(maintenanceLogs)
      .set({
        costCents: values.costCents as number | null,
        notes: values.notes as string | null,
      })
      .where(eq(maintenanceLogs.id, existing[0].id));
    return "updated";
  }
  await tx.insert(maintenanceLogs).values({
    propertyId: state.propertyId,
    planId: (values.planId as string | null) ?? null,
    itemId: values.itemId as string,
    performedOn: values.performedOn as string,
    costCents: (values.costCents as number | null) ?? null,
    notes: (values.notes as string | null) ?? null,
    performedBy: state.actor.userId,
  });
  return "inserted";
}

async function applyLoan(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const existing = await tx
    .select({ id: itemLoans.id })
    .from(itemLoans)
    .where(
      and(
        eq(itemLoans.propertyId, state.propertyId),
        eq(itemLoans.itemId, values.itemId as string),
        eq(itemLoans.borrowerName, values.borrowerName as string),
        eq(itemLoans.loanedOn, values.loanedOn as string),
      ),
    )
    .limit(1);
  if (existing[0]) {
    if (state.onConflict === "skip") return "skipped";
    await tx
      .update(itemLoans)
      .set({
        borrowerContact: values.borrowerContact as string | null,
        dueOn: values.dueOn as string | null,
        returnedOn: values.returnedOn as string | null,
        notes: values.notes as string | null,
      })
      .where(eq(itemLoans.id, existing[0].id));
    return "updated";
  }
  await tx.insert(itemLoans).values({
    propertyId: state.propertyId,
    itemId: values.itemId as string,
    borrowerName: values.borrowerName as string,
    borrowerContact: (values.borrowerContact as string | null) ?? null,
    loanedOn: values.loanedOn as string,
    dueOn: (values.dueOn as string | null) ?? null,
    returnedOn: (values.returnedOn as string | null) ?? null,
    notes: (values.notes as string | null) ?? null,
    createdBy: state.actor.userId,
  });
  return "inserted";
}

async function applyLink(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const existing = await tx
    .select({ id: itemLinks.id })
    .from(itemLinks)
    .where(
      and(
        eq(itemLinks.itemId, values.itemId as string),
        eq(itemLinks.relatedItemId, values.relatedItemId as string),
        eq(itemLinks.relation, values.relation as ItemRelation),
      ),
    )
    .limit(1);
  if (existing[0]) {
    if (state.onConflict === "skip") return "skipped";
    await tx
      .update(itemLinks)
      .set({ notes: values.notes as string | null })
      .where(eq(itemLinks.id, existing[0].id));
    return "updated";
  }
  await tx.insert(itemLinks).values({
    propertyId: state.propertyId,
    itemId: values.itemId as string,
    relatedItemId: values.relatedItemId as string,
    relation: values.relation as ItemRelation,
    notes: (values.notes as string | null) ?? null,
  });
  return "inserted";
}

async function applyProject(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const externalId =
    typeof values.externalId === "string" && values.externalId ? values.externalId : null;
  if (externalId) {
    const rows = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.propertyId, state.propertyId), eq(projects.externalId, externalId)))
      .limit(1);
    if (rows[0]) {
      if (state.onConflict === "skip") return "skipped";
      const status = values.status as ProjectStatus;
      await tx
        .update(projects)
        .set({
          name: values.name as string,
          description: values.description as string | null,
          status,
          priority: values.priority as ProjectPriority,
          budgetCents: values.budgetCents as number | null,
          startDate: values.startDate as string | null,
          targetDate: values.targetDate as string | null,
          tags: values.tags as string[],
          completedAt: status === "completed" ? new Date() : null,
          updatedAt: new Date(),
          updatedBy: state.actor.userId,
        })
        .where(eq(projects.id, rows[0].id));
      return "updated";
    }
  }
  const status = values.status as ProjectStatus;
  await tx.insert(projects).values({
    propertyId: state.propertyId,
    name: values.name as string,
    description: (values.description as string | null) ?? null,
    status,
    priority: values.priority as ProjectPriority,
    budgetCents: (values.budgetCents as number | null) ?? null,
    startDate: (values.startDate as string | null) ?? null,
    targetDate: (values.targetDate as string | null) ?? null,
    tags: (values.tags as string[] | undefined) ?? [],
    externalId,
    completedAt: status === "completed" ? new Date() : null,
    createdBy: state.actor.userId,
    updatedBy: state.actor.userId,
  });
  return "inserted";
}

async function applyTask(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const existing = await tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.propertyId, state.propertyId),
        eq(tasks.projectId, values.projectId as string),
        eq(tasks.title, values.title as string),
      ),
    )
    .limit(1);
  if (existing[0]) {
    if (state.onConflict === "skip") return "skipped";
    const status = values.status as TaskStatus;
    await tx
      .update(tasks)
      .set({
        description: values.description as string | null,
        status,
        assigneeId: values.assigneeId as string | null,
        dueDate: values.dueDate as string | null,
        estimatedCostCents: values.estimatedCostCents as number | null,
        sortOrder: values.sortOrder as number,
        completedAt: status === "done" ? new Date() : null,
        updatedAt: new Date(),
        updatedBy: state.actor.userId,
      })
      .where(eq(tasks.id, existing[0].id));
    return "updated";
  }
  const status = values.status as TaskStatus;
  await tx.insert(tasks).values({
    propertyId: state.propertyId,
    projectId: values.projectId as string,
    title: values.title as string,
    description: (values.description as string | null) ?? null,
    status,
    assigneeId: (values.assigneeId as string | null) ?? null,
    dueDate: (values.dueDate as string | null) ?? null,
    estimatedCostCents: (values.estimatedCostCents as number | null) ?? null,
    sortOrder: (values.sortOrder as number | undefined) ?? 0,
    completedAt: status === "done" ? new Date() : null,
    createdBy: state.actor.userId,
    updatedBy: state.actor.userId,
  });
  return "inserted";
}

async function applyExpense(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const existing = await tx
    .select({ id: projectExpenses.id })
    .from(projectExpenses)
    .where(
      and(
        eq(projectExpenses.propertyId, state.propertyId),
        eq(projectExpenses.projectId, values.projectId as string),
        eq(projectExpenses.description, values.description as string),
        eq(projectExpenses.amountCents, values.amountCents as number),
        eq(projectExpenses.incurredOn, values.incurredOn as string),
      ),
    )
    .limit(1);
  if (existing[0]) {
    if (state.onConflict === "skip") return "skipped";
    await tx
      .update(projectExpenses)
      .set({
        taskId: values.taskId as string | null,
        category: values.category as string | null,
        attachmentId: values.attachmentId as string | null,
      })
      .where(eq(projectExpenses.id, existing[0].id));
    return "updated";
  }
  await tx.insert(projectExpenses).values({
    propertyId: state.propertyId,
    projectId: values.projectId as string,
    taskId: (values.taskId as string | null) ?? null,
    description: values.description as string,
    amountCents: values.amountCents as number,
    incurredOn: values.incurredOn as string,
    category: (values.category as string | null) ?? null,
    attachmentId: (values.attachmentId as string | null) ?? null,
    createdBy: state.actor.userId,
  });
  return "inserted";
}

async function applyMetric(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const existing = await tx
    .select({ id: metrics.id })
    .from(metrics)
    .where(
      and(
        eq(metrics.propertyId, state.propertyId),
        eq(metrics.name, values.name as string),
        eq(metrics.unit, values.unit as string),
      ),
    )
    .limit(1);
  const targetValue =
    values.targetValue === null || values.targetValue === undefined
      ? null
      : String(values.targetValue);
  if (existing[0]) {
    if (state.onConflict === "skip") return "skipped";
    await tx
      .update(metrics)
      .set({
        description: values.description as string | null,
        kind: values.kind as MetricKind,
        category: values.category as string | null,
        aggregation: values.aggregation as MetricAggregation,
        targetValue,
        isActive: Boolean(values.isActive),
        updatedAt: new Date(),
        updatedBy: state.actor.userId,
      })
      .where(eq(metrics.id, existing[0].id));
    return "updated";
  }
  await tx.insert(metrics).values({
    propertyId: state.propertyId,
    name: values.name as string,
    description: (values.description as string | null) ?? null,
    kind: values.kind as MetricKind,
    unit: values.unit as string,
    category: (values.category as string | null) ?? null,
    aggregation: values.aggregation as MetricAggregation,
    targetValue,
    isActive: Boolean(values.isActive),
    createdBy: state.actor.userId,
    updatedBy: state.actor.userId,
  });
  return "inserted";
}

async function applyReading(
  tx: Tx,
  state: CommitState,
  values: Record<string, unknown>,
): Promise<Outcome> {
  const existing = await tx
    .select({ id: metricReadings.id })
    .from(metricReadings)
    .where(
      and(
        eq(metricReadings.propertyId, state.propertyId),
        eq(metricReadings.metricId, values.metricId as string),
        eq(metricReadings.recordedOn, values.recordedOn as string),
      ),
    )
    .limit(1);
  if (existing[0]) {
    if (state.onConflict === "skip") return "skipped";
    await tx
      .update(metricReadings)
      .set({
        value: String(values.value),
        notes: values.notes as string | null,
        updatedAt: new Date(),
      })
      .where(eq(metricReadings.id, existing[0].id));
    return "updated";
  }
  await tx.insert(metricReadings).values({
    propertyId: state.propertyId,
    metricId: values.metricId as string,
    value: String(values.value),
    recordedOn: values.recordedOn as string,
    notes: (values.notes as string | null) ?? null,
    createdBy: state.actor.userId,
  });
  return "inserted";
}
