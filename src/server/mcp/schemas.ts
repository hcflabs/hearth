/**
 * MCP tool and resource definitions from docs/mcp-server-spec.md (v1).
 *
 * Names, descriptions, input JSON Schemas, and annotations are copied from the
 * specification. Keep this file and the spec in lockstep: the server exposes
 * these definitions verbatim through `tools/list`, `resources/list`, and
 * `resources/templates/list`.
 */

export type JsonSchema = Record<string, unknown>;

export interface ToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  annotations: ToolAnnotations;
}

export interface McpResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface McpResourceTemplateDefinition {
  uriTemplate: string;
  name: string;
  description: string;
  mimeType: string;
}

export const READ_ONLY_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const CREATE_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

export const UPDATE_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const ARCHIVE_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
};

const UUID_SCHEMA = { type: "string", format: "uuid" } as const;
const DATE_SCHEMA = { type: "string", format: "date" } as const;
const MONEY_SCHEMA = {
  type: "integer",
  minimum: 0,
  maximum: 1000000000000,
} as const;
const NULLABLE_UUID_SCHEMA = { type: ["string", "null"], format: "uuid" } as const;
const NULLABLE_DATE_SCHEMA = { type: ["string", "null"], format: "date" } as const;
const NULLABLE_MONEY_SCHEMA = {
  type: ["integer", "null"],
  minimum: 0,
  maximum: 1000000000000,
} as const;
const NULLABLE_TEXT_SCHEMA = { type: ["string", "null"], maxLength: 5000 } as const;
const OPTIONAL_QUANTITY_SCHEMA = {
  oneOf: [
    { type: ["number", "null"], minimum: 0, maximum: 1000000000 },
    { type: "string", minLength: 1, maxLength: 40 },
  ],
} as const;

export const TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  {
    name: "get_overview",
    description:
      "Get a household overview: inventory counts and money totals by currency, active projects, overdue tasks, maintenance/warranty/expiry/low-stock and loan alerts. With `property_id`, also includes that property's 10 most recent audit events. Omit `property_id` for a portfolio overview across every accessible property, including each property's role, member count, item count, address fields and total inventory value (portfolio mode does not include recent audit events).",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "search_items",
    description:
      "Search and filter inventory items for a property. Supports text search (`q`), location subtree, category, status, condition, tag, warranty window, maintenance-due, attachment presence, value range, sorting and pagination. Returns paged item summaries.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
        q: { type: "string", minLength: 1, maxLength: 200 },
        location_id: UUID_SCHEMA,
        category_id: UUID_SCHEMA,
        status: { enum: ["owned", "loaned", "sold", "disposed", "lost"] },
        condition: { enum: ["new", "good", "fair", "poor", "unknown"] },
        tag: { type: "string", minLength: 1, maxLength: 64 },
        warranty_before: DATE_SCHEMA,
        maintenance_due: { type: "boolean" },
        has_attachments: { type: "boolean" },
        min_value_cents: MONEY_SCHEMA,
        max_value_cents: MONEY_SCHEMA,
        page: { type: "integer", minimum: 1, default: 1 },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
        sort: {
          enum: [
            "name",
            "-name",
            "createdAt",
            "-createdAt",
            "updatedAt",
            "-updatedAt",
            "currentValueCents",
            "-currentValueCents",
            "purchaseDate",
            "-purchaseDate",
            "warrantyExpiresOn",
            "-warrantyExpiresOn",
            "assetTag",
            "-assetTag",
          ],
          default: "-updatedAt",
        },
      },
      required: ["property_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "get_item",
    description:
      "Get one inventory item with its full record, item links, loans, maintenance plans and the 20 most recent maintenance logs for that item. Use `list_attachments` for its files/photo metadata.",
    inputSchema: {
      type: "object",
      properties: {
        item_id: UUID_SCHEMA,
      },
      required: ["item_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_maintenance",
    description:
      "List maintenance plans or recent maintenance logs for a property. `view: \"plans\"` (default) lists maintenance plans, optionally filtered by due state (`overdue`, `upcoming`, `active` use Hearth's alert window `MAINTENANCE_UPCOMING_DAYS`) or item. `view: \"logs\"` lists recent completed maintenance logs newest first, optionally restricted by item; `filter` applies only to plans.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
        view: { enum: ["plans", "logs"], default: "plans" },
        filter: { enum: ["overdue", "upcoming", "active"] },
        item_id: UUID_SCHEMA,
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
      required: ["property_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_loans",
    description:
      "List item loans for a property, optionally filtered by status (`open`, `returned`, `overdue`) or item. Includes borrower and due-date information.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
        status: { enum: ["open", "returned", "overdue"] },
        item_id: UUID_SCHEMA,
      },
      required: ["property_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_projects",
    description:
      "List projects for a property with budget/actual/remaining summaries, optionally filtered by status, priority and text search.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
        status: { enum: ["planned", "active", "on_hold", "completed", "cancelled"] },
        priority: { enum: ["low", "medium", "high", "urgent"] },
        search: { type: "string", minLength: 1, maxLength: 200 },
        include_archived: { type: "boolean", default: false },
      },
      required: ["property_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "get_project",
    description: "Get one project with its summary, active tasks and expenses.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: UUID_SCHEMA,
      },
      required: ["project_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_metrics",
    description:
      "List metric definitions for a property with their latest value, latest recorded date and delta against target.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
      },
      required: ["property_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "get_metric_data",
    description:
      'Read a metric\'s time series or raw readings. `view: "series"` returns bucketed aggregates (`from` and `to` required, `bucket` day/week/month; `limit` is ignored) and enforces the service\'s 5,000-bucket cap. `view: "readings"` returns raw readings, optionally date-filtered and capped by `limit` (`bucket` is ignored).',
    inputSchema: {
      type: "object",
      properties: {
        metric_id: UUID_SCHEMA,
        view: { enum: ["series", "readings"], default: "series" },
        from: DATE_SCHEMA,
        to: DATE_SCHEMA,
        bucket: { enum: ["day", "week", "month"], default: "day" },
        limit: { type: "integer", minimum: 1, maximum: 500, default: 200 },
      },
      required: ["metric_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_datasets",
    description:
      "List datasets stored for a property, including their typed column schemas and row counts.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
      },
      required: ["property_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "query_dataset",
    description:
      "Read one page of rows from a dataset, with its column schema. `search` matches the row JSON or external id.",
    inputSchema: {
      type: "object",
      properties: {
        dataset_id: UUID_SCHEMA,
        search: { type: "string", minLength: 1, maxLength: 200 },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
        offset: { type: "integer", minimum: 0, default: 0 },
      },
      required: ["dataset_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_attachments",
    description:
      "List file/photo metadata attached to a property entity (item, loan, maintenance log, project, task, expense, metric or dataset row). Returns metadata only; file contents and thumbnails are not downloaded.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
        entity_type: {
          enum: [
            "item",
            "maintenance_log",
            "item_loan",
            "project",
            "task",
            "project_expense",
            "metric",
            "dataset_row",
          ],
        },
        entity_id: UUID_SCHEMA,
      },
      required: ["property_id", "entity_type", "entity_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_audit_events",
    description:
      "List audit events newest first. App admins may query across the whole instance or filter by property; other callers must provide a `property_id` and see that property's events only. `action` is a substring match.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
        actor_id: UUID_SCHEMA,
        entity_type: {
          enum: [
            "item",
            "item_link",
            "item_loan",
            "item_field_definition",
            "location",
            "item_category",
            "maintenance_plan",
            "maintenance_log",
            "project",
            "task",
            "project_expense",
            "metric",
            "dataset",
            "dataset_row",
            "property",
            "user",
            "invitation",
            "api_token",
            "pet",
            "pet_weight_entry",
            "pet_health_record",
            "pet_vaccination",
            "pet_insurance_policy",
            "pet_emergency_vet",
            "pet_handling_instructions",
            "pet_file",
            "share_booklet",
            "room",
            "room_change",
            "room_media_asset",
            "room_project_link",
          ],
        },
        action: { type: "string", minLength: 1, maxLength: 200 },
        from: { type: "string", format: "date-time" },
        to: { type: "string", format: "date-time" },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
        offset: { type: "integer", minimum: 0, default: 0 },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "get_insurance_report",
    description:
      "Build the valuation/insurance schedule for a property. Returns money totals by currency, groups of item valuation rows by category or location, and counts of items missing a photo or receipt.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
        location_id: UUID_SCHEMA,
        category_id: UUID_SCHEMA,
        status: { enum: ["owned", "loaned", "sold", "disposed", "lost"] },
        missing_documents: { type: "boolean" },
        group_by: { enum: ["category", "location"], default: "category" },
      },
      required: ["property_id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: "create_item",
    description:
      "Create an inventory item in a property. Returns the created item. Requires write:item.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
        name: { type: "string", minLength: 1, maxLength: 200 },
        description: NULLABLE_TEXT_SCHEMA,
        category_id: NULLABLE_UUID_SCHEMA,
        location_id: NULLABLE_UUID_SCHEMA,
        parent_item_id: NULLABLE_UUID_SCHEMA,
        status: { enum: ["owned", "loaned", "sold", "disposed", "lost"] },
        condition: { enum: ["new", "good", "fair", "poor", "unknown"] },
        quantity: OPTIONAL_QUANTITY_SCHEMA,
        unit: { type: ["string", "null"], maxLength: 40 },
        notes: NULLABLE_TEXT_SCHEMA,
        serial_number: { type: ["string", "null"], maxLength: 200 },
        sku: { type: ["string", "null"], maxLength: 200 },
        barcode: { type: ["string", "null"], maxLength: 200 },
        asset_tag: { type: ["string", "null"], maxLength: 200 },
        model: { type: ["string", "null"], maxLength: 200 },
        manufacturer: { type: ["string", "null"], maxLength: 200 },
        brand: { type: ["string", "null"], maxLength: 200 },
        purchase_date: NULLABLE_DATE_SCHEMA,
        purchase_cost_cents: NULLABLE_MONEY_SCHEMA,
        current_value_cents: NULLABLE_MONEY_SCHEMA,
        warranty_expires_on: NULLABLE_DATE_SCHEMA,
        expires_on: NULLABLE_DATE_SCHEMA,
        tags: {
          type: "array",
          items: { type: "string", minLength: 1, maxLength: 64 },
          maxItems: 50,
        },
        custom_fields: { type: ["object", "null"] },
        external_id: { type: ["string", "null"], maxLength: 200 },
      },
      required: ["property_id", "name"],
      additionalProperties: false,
    },
    annotations: CREATE_ANNOTATIONS,
  },
  {
    name: "update_item",
    description:
      "Update fields on an existing inventory item. Only supplied fields change; provide at least one field besides item_id. Returns the updated item. Requires write:item.",
    inputSchema: {
      type: "object",
      properties: {
        item_id: UUID_SCHEMA,
        name: { type: "string", minLength: 1, maxLength: 200 },
        description: NULLABLE_TEXT_SCHEMA,
        category_id: NULLABLE_UUID_SCHEMA,
        location_id: NULLABLE_UUID_SCHEMA,
        parent_item_id: NULLABLE_UUID_SCHEMA,
        status: { enum: ["owned", "loaned", "sold", "disposed", "lost"] },
        condition: { enum: ["new", "good", "fair", "poor", "unknown"] },
        quantity: OPTIONAL_QUANTITY_SCHEMA,
        unit: { type: ["string", "null"], maxLength: 40 },
        notes: NULLABLE_TEXT_SCHEMA,
        serial_number: { type: ["string", "null"], maxLength: 200 },
        sku: { type: ["string", "null"], maxLength: 200 },
        barcode: { type: ["string", "null"], maxLength: 200 },
        asset_tag: { type: ["string", "null"], maxLength: 200 },
        model: { type: ["string", "null"], maxLength: 200 },
        manufacturer: { type: ["string", "null"], maxLength: 200 },
        brand: { type: ["string", "null"], maxLength: 200 },
        purchase_date: NULLABLE_DATE_SCHEMA,
        purchase_cost_cents: NULLABLE_MONEY_SCHEMA,
        current_value_cents: NULLABLE_MONEY_SCHEMA,
        warranty_expires_on: NULLABLE_DATE_SCHEMA,
        expires_on: NULLABLE_DATE_SCHEMA,
        tags: {
          type: "array",
          items: { type: "string", minLength: 1, maxLength: 64 },
          maxItems: 50,
        },
        custom_fields: { type: ["object", "null"] },
        external_id: { type: ["string", "null"], maxLength: 200 },
      },
      required: ["item_id"],
      additionalProperties: false,
    },
    annotations: UPDATE_ANNOTATIONS,
  },
  {
    name: "archive_item",
    description:
      "Archive an inventory item and its active maintenance plans. Archiving hides the item without permanently deleting it. Requires write:item.",
    inputSchema: {
      type: "object",
      properties: {
        item_id: UUID_SCHEMA,
      },
      required: ["item_id"],
      additionalProperties: false,
    },
    annotations: ARCHIVE_ANNOTATIONS,
  },
  {
    name: "create_project",
    description:
      "Create a project in a property. Returns the created project. Requires write:project.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: UUID_SCHEMA,
        name: { type: "string", minLength: 1, maxLength: 200 },
        description: NULLABLE_TEXT_SCHEMA,
        status: { enum: ["planned", "active", "on_hold", "completed", "cancelled"] },
        priority: { enum: ["low", "medium", "high", "urgent"] },
        budget_cents: NULLABLE_MONEY_SCHEMA,
        start_date: NULLABLE_DATE_SCHEMA,
        target_date: NULLABLE_DATE_SCHEMA,
        tags: {
          type: "array",
          items: { type: "string", minLength: 1, maxLength: 60 },
          maxItems: 50,
        },
        external_id: { type: ["string", "null"], maxLength: 200 },
      },
      required: ["property_id", "name"],
      additionalProperties: false,
    },
    annotations: CREATE_ANNOTATIONS,
  },
];

export const RESOURCES: readonly McpResourceDefinition[] = [];

export const RESOURCE_TEMPLATES: readonly McpResourceTemplateDefinition[] = [
  {
    uriTemplate: "hearth://properties/{propertyId}/taxonomy",
    name: "property_taxonomy",
    description:
      "Reference data needed to interpret inventory queries for a property: location hierarchy, item categories, and custom field definitions.",
    mimeType: "application/json",
  },
];

export const TOOL_DEFINITIONS_BY_NAME: ReadonlyMap<string, McpToolDefinition> = new Map(
  TOOL_DEFINITIONS.map((tool) => [tool.name, tool]),
);
