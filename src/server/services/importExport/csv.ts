import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { datasetRows, datasets } from "@/server/db/schema/datasets";
import {
  itemFieldDefinitions,
  itemLinks,
  itemLoans,
  items,
  maintenanceLogs,
  maintenancePlans,
} from "@/server/db/schema/inventory";
import { metricReadings, metrics } from "@/server/db/schema/metrics";
import { projectExpenses, projects, tasks } from "@/server/db/schema/projects";
import type { Actor } from "@/server/auth/types";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import { loadRecordForActor } from "../recordAccess";
import type { ApiTokenScope } from "@/server/auth/scopes";
import { writeAudit } from "../audit";

export const EXPORT_MODULES = [
  "items",
  "maintenance_plans",
  "maintenance_logs",
  "item_loans",
  "item_links",
  "item_field_definitions",
  "projects",
  "tasks",
  "expenses",
  "metrics",
  "readings",
  "dataset_rows",
  "audit",
] as const;

export type ExportModule = (typeof EXPORT_MODULES)[number];

export const IMPORT_MODULES = [
  "items",
  "maintenance_plans",
  "maintenance_logs",
  "item_loans",
  "item_links",
  "item_field_definitions",
  "projects",
  "tasks",
  "expenses",
  "metrics",
  "readings",
  "dataset_rows",
] as const;

export type ImportModule = (typeof IMPORT_MODULES)[number];

export function isExportModule(value: string): value is ExportModule {
  return (EXPORT_MODULES as readonly string[]).includes(value);
}

export function isImportModule(value: string): value is ImportModule {
  return (IMPORT_MODULES as readonly string[]).includes(value);
}

/**
 * RFC 4180 CSV parser: supports quoted fields, escaped quotes (""), commas
 * and embedded newlines inside quotes, CRLF and LF line endings, and ignores a
 * leading UTF-8 BOM. Trailing newline does not create an empty record.
 */
export function parseCsv(text: string): string[][] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let cellStarted = false;
  let i = 0;

  const pushCell = () => {
    row.push(cell);
    cell = "";
    cellStarted = false;
  };
  const pushRow = () => {
    pushCell();
    rows.push(row);
    row = [];
  };

  while (i < input.length) {
    const char = input[i];
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      cell += char;
      i += 1;
      continue;
    }

    if (char === '"' && cell === "" && !cellStarted) {
      inQuotes = true;
      cellStarted = true;
      i += 1;
      continue;
    }
    if (char === ",") {
      pushCell();
      i += 1;
      continue;
    }
    if (char === "\r" || char === "\n") {
      if (char === "\r" && input[i + 1] === "\n") i += 2;
      else i += 1;
      pushRow();
      continue;
    }
    cell += char;
    cellStarted = true;
    i += 1;
  }

  if (inQuotes) {
    throw new ValidationError("The CSV has an unclosed quote.");
  }
  if (cell !== "" || cellStarted || row.length > 0) {
    pushRow();
  }
  // Drop fully empty trailing rows commonly produced by extra blank lines.
  while (rows.length > 0 && rows[rows.length - 1]!.every((value) => value === "")) {
    rows.pop();
  }
  return rows;
}

function quoteCsvCell(value: unknown): string {
  let text: string;
  if (value === null || value === undefined) text = "";
  else if (value instanceof Date) text = value.toISOString();
  else if (typeof value === "boolean") text = value ? "true" : "false";
  else if (typeof value === "object") text = JSON.stringify(value);
  else text = String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

/** Serializes rows to CSV. Every cell is quoted for stable, lossless round-trips. */
export function stringifyCsv(rows: unknown[][]): string {
  if (rows.length === 0) return "";
  return `${rows.map((row) => row.map(quoteCsvCell).join(",")).join("\n")}\n`;
}

function normalizeHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

const MODULE_FIELDS: Record<ExportModule, string[]> = {
  items: [
    "external_id",
    "asset_tag",
    "name",
    "description",
    "notes",
    "quantity",
    "unit",
    "condition",
    "status",
    "serial_number",
    "sku",
    "barcode",
    "model",
    "manufacturer",
    "brand",
    "model_year",
    "purchase_date",
    "purchase_cost_cents",
    "purchase_vendor",
    "receipt_number",
    "current_value_cents",
    "valuation_date",
    "replacement_cost_cents",
    "insured_value_cents",
    "warranty_expires_on",
    "warranty_provider",
    "warranty_notes",
    "expires_on",
    "reorder_point",
    "tags",
    "custom_fields",
    "location_id",
    "parent_item_id",
    "category_id",
  ],
  maintenance_plans: [
    "external_id",
    "item_id",
    "item_asset_tag",
    "name",
    "trigger_type",
    "instructions",
    "parts_needed",
    "provider",
    "contact",
    "interval_value",
    "interval_unit",
    "last_performed_on",
    "next_due_on",
    "estimated_cost_cents",
    "is_active",
  ],
  maintenance_logs: [
    "plan_id",
    "item_id",
    "item_asset_tag",
    "performed_on",
    "cost_cents",
    "notes",
  ],
  item_loans: [
    "item_id",
    "item_asset_tag",
    "borrower_name",
    "borrower_contact",
    "loaned_on",
    "due_on",
    "returned_on",
    "notes",
  ],
  item_links: ["item_id", "item_asset_tag", "related_item_id", "related_item_asset_tag", "relation", "notes"],
  item_field_definitions: ["key", "label", "type", "options", "required"],
  projects: [
    "external_id",
    "name",
    "description",
    "status",
    "priority",
    "budget_cents",
    "start_date",
    "target_date",
    "tags",
  ],
  tasks: [
    "project_id",
    "project_external_id",
    "title",
    "description",
    "status",
    "assignee_id",
    "due_date",
    "estimated_cost_cents",
    "sort_order",
  ],
  expenses: [
    "project_id",
    "project_external_id",
    "task_id",
    "description",
    "amount_cents",
    "incurred_on",
    "category",
    "attachment_id",
  ],
  metrics: [
    "id",
    "name",
    "description",
    "kind",
    "unit",
    "category",
    "aggregation",
    "target_value",
    "is_active",
  ],
  readings: ["metric_id", "value", "recorded_on", "notes"],
  dataset_rows: [],
  audit: ["id", "created_at", "actor_id", "action", "entity_type", "entity_id", "diff"],
};

const MODULE_ALIASES: Record<ImportModule, Record<string, string>> = {
  items: {
    item_name: "name",
    title: "name",
    qty: "quantity",
    serial: "serial_number",
    externalid: "external_id",
    asset: "asset_tag",
    purchase_cost: "purchase_cost_cents",
    current_value: "current_value_cents",
    replacement_cost: "replacement_cost_cents",
    insured_value: "insured_value_cents",
    location: "location_id",
    category: "category_id",
    parent_item: "parent_item_id",
    custom_field: "custom_fields",
  },
  maintenance_plans: {
    plan_name: "name",
    item: "item_id",
    asset_tag: "item_asset_tag",
    externalid: "external_id",
    parts: "parts_needed",
  },
  maintenance_logs: {
    item: "item_id",
    asset_tag: "item_asset_tag",
    plan: "plan_id",
    performed_date: "performed_on",
    cost: "cost_cents",
  },
  item_loans: {
    item: "item_id",
    asset_tag: "item_asset_tag",
    borrower: "borrower_name",
    contact: "borrower_contact",
  },
  item_links: {
    item: "item_id",
    asset_tag: "item_asset_tag",
    related_item: "related_item_id",
    related_asset_tag: "related_item_asset_tag",
  },
  item_field_definitions: {
    field_key: "key",
    field_label: "label",
    field_type: "type",
    is_required: "required",
  },
  projects: {
    project_name: "name",
    title: "name",
    externalid: "external_id",
    budget: "budget_cents",
  },
  tasks: {
    task_title: "title",
    task: "title",
    project: "project_id",
    assignee: "assignee_id",
    due_on: "due_date",
    estimated_cost: "estimated_cost_cents",
  },
  expenses: {
    expense: "description",
    amount: "amount_cents",
    date: "incurred_on",
    project: "project_id",
    task: "task_id",
  },
  metrics: {
    metric_name: "name",
    metric_kind: "kind",
    target: "target_value",
    active: "is_active",
  },
  readings: {
    metric: "metric_id",
    recorded_date: "recorded_on",
    date: "recorded_on",
  },
  dataset_rows: {
    externalid: "external_id",
  },
};

/**
 * Maps incoming CSV headers to canonical field names for a module, matching
 * case-insensitively and across documented aliases (for example "Asset Tag"
 * or "Qty"). Unrecognized headers are collected in `unknown`.
 */
export function mapHeaders(
  headers: string[],
  module: ExportModule | ImportModule | string,
): { mapped: Record<string, string>; unknown: string[] } {
  if (!isExportModule(module)) {
    throw new ValidationError("That module can't be imported or exported.");
  }
  const fields = new Set(MODULE_FIELDS[module]);
  const aliases = isImportModule(module) ? MODULE_ALIASES[module] : {};
  const mapped: Record<string, string> = {};
  const unknown: string[] = [];

  for (const header of headers) {
    const normalized = normalizeHeader(header);
    if (module === "dataset_rows") {
      // Dataset column keys are resolved against the dataset definition later.
      if (!normalized) continue;
      mapped[header] = normalized === "external_id" ? "external_id" : normalized;
      continue;
    }
    if (!normalized) continue;
    if (fields.has(normalized)) {
      mapped[header] = normalized;
      continue;
    }
    const alias = aliases[normalized];
    if (alias && fields.has(alias)) {
      mapped[header] = alias;
      continue;
    }
    // Header may already be a snake_case canonical field; normalized handles it.
    unknown.push(header);
  }
  return { mapped, unknown };
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function toSnakeKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

function valuesFor(fields: string[], record: Record<string, unknown>): string[] {
  const byField = new Map<string, unknown>();
  for (const [key, value] of Object.entries(record)) {
    byField.set(toSnakeKey(key), value);
  }
  return fields.map((field) => formatValue(byField.get(field)));
}

interface ExportContext {
  datasetId?: string;
}

async function exportDatasetRows(
  actor: Actor,
  propertyId: string,
  context: ExportContext,
): Promise<{ headers: string[]; rows: string[][]; rowsCount: number }> {
  const datasetId = context.datasetId?.trim();
  if (!datasetId) {
    throw new ValidationError("Choose a dataset to export.");
  }
  const datasetRowsResult = await db
    .select()
    .from(datasets)
    .where(and(eq(datasets.id, datasetId), eq(datasets.propertyId, propertyId)))
    .limit(1);
  const dataset = datasetRowsResult[0];
  if (!dataset || dataset.archivedAt) {
    throw new NotFoundError("We couldn't find that dataset.");
  }
  const columns = Array.isArray(dataset.columns) ? dataset.columns : [];
  const fields = ["external_id", ...columns.map((column) => column.key)];
  const rows = await db
    .select()
    .from(datasetRows)
    .where(and(eq(datasetRows.datasetId, datasetId), isNull(datasetRows.archivedAt)))
    .orderBy(asc(datasetRows.createdAt), asc(datasetRows.id));

  const values = rows.map((row) => {
    const data = (row.data ?? {}) as Record<string, unknown>;
    return [
      formatValue(row.externalId),
      ...columns.map((column) => formatValue(data[column.key])),
    ];
  });
  void actor;
  return { headers: fields, rows: values, rowsCount: rows.length };
}

function exportScopeForModule(module: ExportModule): ApiTokenScope {
  switch (module) {
    case "items":
      return "read:item";
    case "maintenance_plans":
      return "read:maintenance_plan";
    case "maintenance_logs":
      return "read:maintenance_log";
    case "item_loans":
      return "read:loan";
    case "item_links":
      return "read:item_link";
    case "item_field_definitions":
      return "read:field_definition";
    case "projects":
      return "read:project";
    case "tasks":
      return "read:task";
    case "expenses":
      return "read:expense";
    case "metrics":
      return "read:metric";
    case "readings":
      return "read:metric_reading";
    case "dataset_rows":
      return "read:dataset_row";
    case "audit":
      return "read:audit";
  }
}

/**
 * Exports one module's rows for a property as CSV. Property access is required
 * and dataset rows require the `datasetId` option. Secrets are never included.
 */
export async function exportModuleCsv(
  actor: Actor,
  propertyId: string,
  module: ExportModule | string,
  options?: ExportContext | string,
): Promise<{ filename: string; csv: string; rowCount: number }> {
  if (!isExportModule(module)) {
    throw new ValidationError("That module can't be exported.");
  }
  await loadRecordForActor(actor, "property", propertyId, "read", {
    requiredScopes: [exportScopeForModule(module)],
  });
  const context: ExportContext =
    typeof options === "string" ? { datasetId: options } : (options ?? {});

  let headers: string[] = MODULE_FIELDS[module];
  let rows: string[][] = [];

  switch (module) {
    case "items": {
      const data = await db
        .select()
        .from(items)
        .where(and(eq(items.propertyId, propertyId), isNull(items.archivedAt)))
        .orderBy(asc(items.createdAt), asc(items.id));
      rows = data.map((row) => valuesFor(headers, row as unknown as Record<string, unknown>));
      break;
    }
    case "maintenance_plans": {
      const data = await db
        .select({
          plan: maintenancePlans,
          itemAssetTag: items.assetTag,
        })
        .from(maintenancePlans)
        .leftJoin(items, eq(maintenancePlans.itemId, items.id))
        .where(
          and(eq(maintenancePlans.propertyId, propertyId), isNull(maintenancePlans.archivedAt)),
        )
        .orderBy(asc(maintenancePlans.createdAt), asc(maintenancePlans.id));
      rows = data.map(({ plan, itemAssetTag }) =>
        valuesFor(headers, { ...plan, itemAssetTag: itemAssetTag ?? "" } as Record<string, unknown>),
      );
      break;
    }
    case "maintenance_logs": {
      const data = await db
        .select({ log: maintenanceLogs, itemAssetTag: items.assetTag })
        .from(maintenanceLogs)
        .leftJoin(items, eq(maintenanceLogs.itemId, items.id))
        .where(eq(maintenanceLogs.propertyId, propertyId))
        .orderBy(asc(maintenanceLogs.performedOn), asc(maintenanceLogs.id));
      rows = data.map(({ log, itemAssetTag }) =>
        valuesFor(headers, { ...log, itemAssetTag: itemAssetTag ?? "" } as Record<string, unknown>),
      );
      break;
    }
    case "item_loans": {
      const data = await db
        .select({ loan: itemLoans, itemAssetTag: items.assetTag })
        .from(itemLoans)
        .leftJoin(items, eq(itemLoans.itemId, items.id))
        .where(eq(itemLoans.propertyId, propertyId))
        .orderBy(asc(itemLoans.loanedOn), asc(itemLoans.id));
      rows = data.map(({ loan, itemAssetTag }) =>
        valuesFor(headers, { ...loan, itemAssetTag: itemAssetTag ?? "" } as Record<string, unknown>),
      );
      break;
    }
    case "item_links": {
      const data = await db
        .select({
          link: itemLinks,
          itemAssetTag: items.assetTag,
        })
        .from(itemLinks)
        .leftJoin(items, eq(itemLinks.itemId, items.id))
        .where(eq(itemLinks.propertyId, propertyId))
        .orderBy(asc(itemLinks.createdAt), asc(itemLinks.id));
      const assetTags = new Map(
        (
          await db
            .select({ id: items.id, assetTag: items.assetTag })
            .from(items)
            .where(eq(items.propertyId, propertyId))
        ).map((row) => [row.id, row.assetTag ?? ""]),
      );
      rows = data.map(({ link, itemAssetTag }) =>
        valuesFor(headers, {
          itemId: link.itemId,
          itemAssetTag: itemAssetTag ?? "",
          relatedItemId: link.relatedItemId,
          relatedItemAssetTag: assetTags.get(link.relatedItemId) ?? "",
          relation: link.relation,
          notes: link.notes,
        } as Record<string, unknown>),
      );
      break;
    }
    case "item_field_definitions": {
      const data = await db
        .select()
        .from(itemFieldDefinitions)
        .where(eq(itemFieldDefinitions.propertyId, propertyId))
        .orderBy(asc(itemFieldDefinitions.sortOrder), asc(itemFieldDefinitions.id));
      rows = data.map((row) => valuesFor(headers, row as unknown as Record<string, unknown>));
      break;
    }
    case "projects": {
      const data = await db
        .select()
        .from(projects)
        .where(and(eq(projects.propertyId, propertyId), isNull(projects.archivedAt)))
        .orderBy(asc(projects.createdAt), asc(projects.id));
      rows = data.map((row) => valuesFor(headers, row as unknown as Record<string, unknown>));
      break;
    }
    case "tasks": {
      const data = await db
        .select({ task: tasks, projectExternalId: projects.externalId })
        .from(tasks)
        .leftJoin(projects, eq(tasks.projectId, projects.id))
        .where(and(eq(tasks.propertyId, propertyId), isNull(tasks.archivedAt)))
        .orderBy(asc(tasks.createdAt), asc(tasks.id));
      rows = data.map(({ task, projectExternalId }) =>
        valuesFor(headers, {
          ...task,
          projectExternalId: projectExternalId ?? "",
        } as Record<string, unknown>),
      );
      break;
    }
    case "expenses": {
      const data = await db
        .select({ expense: projectExpenses, projectExternalId: projects.externalId })
        .from(projectExpenses)
        .leftJoin(projects, eq(projectExpenses.projectId, projects.id))
        .where(eq(projectExpenses.propertyId, propertyId))
        .orderBy(asc(projectExpenses.incurredOn), asc(projectExpenses.id));
      rows = data.map(({ expense, projectExternalId }) =>
        valuesFor(headers, {
          ...expense,
          projectExternalId: projectExternalId ?? "",
        } as Record<string, unknown>),
      );
      break;
    }
    case "metrics": {
      const data = await db
        .select()
        .from(metrics)
        .where(and(eq(metrics.propertyId, propertyId), isNull(metrics.archivedAt)))
        .orderBy(asc(metrics.createdAt), asc(metrics.id));
      rows = data.map((row) => valuesFor(headers, row as unknown as Record<string, unknown>));
      break;
    }
    case "readings": {
      const data = await db
        .select()
        .from(metricReadings)
        .where(eq(metricReadings.propertyId, propertyId))
        .orderBy(asc(metricReadings.recordedOn), asc(metricReadings.id));
      rows = data.map((row) => valuesFor(headers, row as unknown as Record<string, unknown>));
      break;
    }
    case "dataset_rows": {
      const result = await exportDatasetRows(actor, propertyId, context);
      headers = result.headers;
      rows = result.rows;
      break;
    }
    case "audit": {
      const data = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.propertyId, propertyId))
        .orderBy(asc(auditEvents.createdAt), asc(auditEvents.id));
      rows = data.map((row) => valuesFor(headers, row as unknown as Record<string, unknown>));
      break;
    }
  }

  const csv = stringifyCsv([headers, ...rows]);
  const filename = `${module === "dataset_rows" && context.datasetId ? "dataset-rows" : module}-${propertyId}.csv`;

  await writeAudit(actor, {
    propertyId,
    action: "export.csv",
    entityType: "property",
    entityId: propertyId,
    diff: { module, rows: rows.length, datasetId: context.datasetId ?? null },
  });

  return { filename, csv, rowCount: rows.length };
}
