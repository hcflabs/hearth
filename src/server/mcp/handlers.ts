import type { Actor } from "@/server/auth/types";
import type { AttachmentEntityType } from "@/server/db/schema/attachments";
import type { AuditEntityType } from "@/server/db/schema/audit";
import type { ItemStatus } from "@/server/db/schema/inventory";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import type { AdminAuditQuery } from "@/server/services/audit";
import { listAuditEvents, listPropertyAuditEvents } from "@/server/services/audit";
import { getDataset, listDatasets, listRows } from "@/server/services/datasets";
import { listAttachments } from "@/server/services/inventory/attachments";
import {
  archiveItem,
  createItem,
  listItems,
  updateItem,
} from "@/server/services/inventory/items";
import { listPropertyLoans } from "@/server/services/inventory/loans";
import {
  listPlans,
  listRecentLogs,
  type PlanFilter,
} from "@/server/services/inventory/maintenance";
import { getInsuranceReport } from "@/server/services/inventory/reports";
import {
  getItemDetail,
  getProjectDetail,
  getPropertyTaxonomy,
  toPublicAttachment,
} from "@/server/services/mcp";
import {
  getMetric,
  getMetricSeries,
  listMetrics,
  listReadings,
} from "@/server/services/metrics";
import { getOverview, getPortfolioOverview } from "@/server/services/overview";
import { createProject, listProjects } from "@/server/services/projects";
import type { ValidatedInput } from "./validate";

type ToolHandler = (actor: Actor, args: ValidatedInput) => Promise<unknown>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PropertyArgs {
  property_id: string;
}

interface SearchItemsArgs extends PropertyArgs {
  q?: string;
  location_id?: string;
  category_id?: string;
  status?: string;
  condition?: string;
  tag?: string;
  warranty_before?: string;
  maintenance_due?: boolean;
  has_attachments?: boolean;
  min_value_cents?: number;
  max_value_cents?: number;
  page?: number;
  limit?: number;
  sort?: string;
}

interface GetItemArgs {
  item_id: string;
}

interface ListMaintenanceArgs extends PropertyArgs {
  view?: "plans" | "logs";
  filter?: PlanFilter;
  item_id?: string;
  limit?: number;
}

interface ListLoansArgs extends PropertyArgs {
  status?: "open" | "returned" | "overdue";
  item_id?: string;
}

interface ListProjectsArgs extends PropertyArgs {
  status?: string;
  priority?: string;
  search?: string;
  include_archived?: boolean;
}

interface GetProjectArgs {
  project_id: string;
}

interface GetMetricDataArgs {
  metric_id: string;
  view?: "series" | "readings";
  from?: string;
  to?: string;
  bucket?: "day" | "week" | "month";
  limit?: number;
}

interface QueryDatasetArgs {
  dataset_id: string;
  search?: string;
  limit?: number;
  offset?: number;
}

interface ListAttachmentsArgs extends PropertyArgs {
  entity_type: AttachmentEntityType;
  entity_id: string;
}

interface ListAuditEventsArgs {
  property_id?: string;
  actor_id?: string;
  entity_type?: AuditEntityType;
  action?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

interface InsuranceReportArgs extends PropertyArgs {
  location_id?: string;
  category_id?: string;
  status?: ItemStatus;
  missing_documents?: boolean;
  group_by?: "category" | "location";
}

interface ItemWriteFields {
  name?: string;
  description?: string | null;
  category_id?: string | null;
  location_id?: string | null;
  parent_item_id?: string | null;
  status?: string;
  condition?: string;
  quantity?: number | string | null;
  unit?: string | null;
  notes?: string | null;
  serial_number?: string | null;
  sku?: string | null;
  barcode?: string | null;
  asset_tag?: string | null;
  model?: string | null;
  manufacturer?: string | null;
  brand?: string | null;
  purchase_date?: string | null;
  purchase_cost_cents?: number | null;
  current_value_cents?: number | null;
  warranty_expires_on?: string | null;
  expires_on?: string | null;
  tags?: string[];
  custom_fields?: Record<string, unknown> | null;
  external_id?: string | null;
}

interface CreateItemArgs extends ItemWriteFields {
  property_id: string;
  name: string;
}

interface UpdateItemArgs extends ItemWriteFields {
  item_id: string;
}

interface ArchiveItemArgs {
  item_id: string;
}

interface CreateProjectArgs extends PropertyArgs {
  name: string;
  description?: string | null;
  status?: string;
  priority?: string;
  budget_cents?: number | null;
  start_date?: string | null;
  target_date?: string | null;
  tags?: string[];
  external_id?: string | null;
}

function itemFieldsFromArgs(input: ItemWriteFields) {
  return {
    name: input.name,
    description: input.description,
    categoryId: input.category_id,
    locationId: input.location_id,
    parentItemId: input.parent_item_id,
    status: input.status,
    condition: input.condition,
    quantity: input.quantity,
    unit: input.unit,
    notes: input.notes,
    serialNumber: input.serial_number,
    sku: input.sku,
    barcode: input.barcode,
    assetTag: input.asset_tag,
    model: input.model,
    manufacturer: input.manufacturer,
    brand: input.brand,
    purchaseDate: input.purchase_date,
    purchaseCostCents: input.purchase_cost_cents,
    currentValueCents: input.current_value_cents,
    warrantyExpiresOn: input.warranty_expires_on,
    expiresOn: input.expires_on,
    tags: input.tags,
    customFields: input.custom_fields,
    externalId: input.external_id,
  };
}

function optionalAuditQuery(args: ListAuditEventsArgs): AdminAuditQuery {
  return {
    actorId: args.actor_id,
    entityType: args.entity_type,
    action: args.action,
    from: args.from,
    to: args.to,
    limit: args.limit,
    offset: args.offset,
  };
}

export const TOOL_HANDLERS: Readonly<Record<string, ToolHandler>> = {
  get_overview: async (actor, args) => {
    const input = args as unknown as Partial<PropertyArgs>;
    if (input.property_id) return getOverview(actor, input.property_id);
    return getPortfolioOverview(actor);
  },

  search_items: async (actor, args) => {
    const input = args as unknown as SearchItemsArgs;
    const result = await listItems(actor, input.property_id, {
      q: input.q,
      locationId: input.location_id,
      categoryId: input.category_id,
      status: input.status,
      condition: input.condition,
      tag: input.tag,
      warrantyBefore: input.warranty_before,
      maintenanceDue: input.maintenance_due,
      minValueCents: input.min_value_cents,
      maxValueCents: input.max_value_cents,
      hasAttachments: input.has_attachments,
      page: input.page ?? 1,
      limit: input.limit ?? 50,
      sort: input.sort ?? "-updatedAt",
    });
    return {
      items: result.rows,
      total: result.total,
      page: result.page,
      limit: result.limit,
    };
  },

  get_item: async (actor, args) => {
    const input = args as unknown as GetItemArgs;
    return getItemDetail(actor, input.item_id);
  },

  list_maintenance: async (actor, args) => {
    const input = args as unknown as ListMaintenanceArgs;
    if ((input.view ?? "plans") === "logs") {
      const logs = await listRecentLogs(actor, input.property_id, {
        itemId: input.item_id,
        limit: input.limit ?? 50,
      });
      return { logs };
    }
    const plans = await listPlans(
      actor,
      input.property_id,
      input.filter ?? "all",
      input.item_id,
    );
    const limit = input.limit ?? 100;
    return { plans: plans.slice(0, limit), total: plans.length, limit };
  },

  list_loans: async (actor, args) => {
    const input = args as unknown as ListLoansArgs;
    const status = input.status ?? "all";
    const loans = await listPropertyLoans(actor, input.property_id);
    return {
      loans: loans.filter((loan) => {
        if (input.item_id && loan.itemId !== input.item_id) return false;
        if (status === "open") return loan.returnedOn === null;
        if (status === "returned") return loan.returnedOn !== null;
        if (status === "overdue") return loan.isOverdue === true;
        return true;
      }),
    };
  },

  list_projects: async (actor, args) => {
    const input = args as unknown as ListProjectsArgs;
    const projects = await listProjects(actor, input.property_id, {
      status: input.status,
      priority: input.priority,
      search: input.search,
      includeArchived: input.include_archived ?? false,
    });
    return { projects };
  },

  get_project: async (actor, args) => {
    const input = args as unknown as GetProjectArgs;
    return getProjectDetail(actor, input.project_id);
  },

  list_metrics: async (actor, args) => {
    const input = args as unknown as PropertyArgs;
    return { metrics: await listMetrics(actor, input.property_id) };
  },

  get_metric_data: async (actor, args) => {
    const input = args as unknown as GetMetricDataArgs;
    const view = input.view ?? "series";
    const metric = await getMetric(actor, input.metric_id);

    if (view === "readings") {
      const readings = await listReadings(actor, input.metric_id, {
        from: input.from,
        to: input.to,
      });
      const limit = input.limit ?? 200;
      const total = readings.length;
      return {
        metric,
        view: "readings",
        readings: readings.slice(0, limit),
        total,
        limit,
        truncated: total > limit,
      };
    }

    const issues: Record<string, string[]> = {};
    if (!input.from) issues.from = ["Required when view is series."];
    if (!input.to) issues.to = ["Required when view is series."];
    if (Object.keys(issues).length > 0) {
      throw new ValidationError(
        "Both from and to are required when view is series.",
        issues,
      );
    }

    const series = await getMetricSeries(actor, input.metric_id, {
      from: input.from!,
      to: input.to!,
      bucket: input.bucket ?? "day",
    });
    return { metric, view: "series", series };
  },

  list_datasets: async (actor, args) => {
    const input = args as unknown as PropertyArgs;
    return { datasets: await listDatasets(actor, input.property_id) };
  },

  query_dataset: async (actor, args) => {
    const input = args as unknown as QueryDatasetArgs;
    const dataset = await getDataset(actor, input.dataset_id);
    const page = await listRows(actor, input.dataset_id, {
      search: input.search,
      limit: input.limit ?? 50,
      offset: input.offset ?? 0,
    });
    return {
      dataset: {
        id: dataset.id,
        name: dataset.name,
        description: dataset.description,
        columns: dataset.columns,
        rowCount: dataset.rowCount,
      },
      rows: page.rows,
      total: page.total,
      limit: page.limit,
      offset: page.offset,
    };
  },

  list_attachments: async (actor, args) => {
    const input = args as unknown as ListAttachmentsArgs;
    const rows = await listAttachments(actor, {
      propertyId: input.property_id,
      entityType: input.entity_type,
      entityId: input.entity_id,
    });
    return { attachments: rows.map(toPublicAttachment) };
  },

  list_audit_events: async (actor, args) => {
    const input = args as unknown as ListAuditEventsArgs;
    const boundPropertyId = actor.token?.propertyId ?? null;
    let propertyId = input.property_id ?? null;

    if (boundPropertyId) {
      if (propertyId && propertyId !== boundPropertyId) {
        throw new ForbiddenError(
          "This API token is restricted to a different property.",
        );
      }
      propertyId = boundPropertyId;
    }

    const query = optionalAuditQuery(input);
    if (!actor.isAdmin) {
      if (!propertyId) {
        throw new ValidationError("property_id is required for non-admin callers.", {
          property_id: ["Provide a property_id."],
        });
      }
      return listPropertyAuditEvents(actor, propertyId, query);
    }

    if (propertyId) query.propertyId = propertyId;
    return listAuditEvents(actor, query);
  },

  get_insurance_report: async (actor, args) => {
    const input = args as unknown as InsuranceReportArgs;
    return getInsuranceReport(actor, input.property_id, {
      locationId: input.location_id,
      categoryId: input.category_id,
      status: input.status,
      missingDocuments: input.missing_documents,
      groupBy: input.group_by ?? "category",
    });
  },

  create_item: async (actor, args) => {
    const input = args as unknown as CreateItemArgs;
    const item = await createItem(actor, input.property_id, {
      ...itemFieldsFromArgs(input),
      name: input.name,
    });
    return { item };
  },

  update_item: async (actor, args) => {
    const input = args as unknown as UpdateItemArgs;
    const supplied = Object.keys(input).filter((key) => key !== "item_id");
    if (supplied.length === 0) {
      throw new ValidationError("Nothing to update.");
    }
    const item = await updateItem(actor, input.item_id, itemFieldsFromArgs(input));
    return { item };
  },

  archive_item: async (actor, args) => {
    const input = args as unknown as ArchiveItemArgs;
    await archiveItem(actor, input.item_id);
    return { ok: true };
  },

  create_project: async (actor, args) => {
    const input = args as unknown as CreateProjectArgs;
    const project = await createProject(actor, input.property_id, {
      name: input.name,
      description: input.description,
      status: input.status,
      priority: input.priority,
      budgetCents: input.budget_cents,
      startDate: input.start_date,
      targetDate: input.target_date,
      tags: input.tags,
      externalId: input.external_id,
    });
    return { project };
  },
} satisfies Record<string, ToolHandler>;

export type ResourcePayload = {
  mimeType: "application/json";
  payload: unknown;
};

/**
 * Resolves a resource URI to its JSON payload. Throws AppError subclasses so
 * the protocol layer can return a structured, secret-free error.
 */
export async function readResourcePayload(
  actor: Actor,
  uri: string,
): Promise<ResourcePayload> {
  const match = /^hearth:\/\/properties\/([^/]+)\/taxonomy$/.exec(uri);
  if (match) {
    const propertyId = match[1] ?? "";
    if (!UUID_PATTERN.test(propertyId)) {
      throw new ValidationError(
        "The property id in the resource URI is not a valid UUID.",
        { propertyId: ["Use a UUID property id in the resource URI."] },
      );
    }
    return {
      mimeType: "application/json",
      payload: await getPropertyTaxonomy(actor, propertyId),
    };
  }

  throw new NotFoundError("We couldn't find that resource.");
}
