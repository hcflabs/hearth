# Hearth MCP server specification (v1)

Status: implemented reference — describes the shipped MCP server and its tool
contract. For setup and key management, see [`docs/mcp-server.md`](mcp-server.md);
for the scope catalog, see [`docs/mcp/api-key-scopes.md`](mcp/api-key-scopes.md).

## 1. Purpose and scope

Hearth is a self-hosted household operations app holding inventory, maintenance,
loans, projects, metrics, datasets, and audit history for one household's
properties. This document defines a small, scope-gated Model Context Protocol
(MCP) server that makes that home data available to local AI clients. Reads
are allowed for keys holding `read:<type>` scopes; the four guarded write
tools require `write:<type>` scopes.

Hearth has **no IoT/device telemetry, sensor states, or scenes** — there are no
device tables, state machines, or scene definitions in this repository. The
closest analogue is the metrics/readings ledger (`metrics`, `metric_readings`)
and maintenance schedules. The inventory in section 2 is the complete set of
home-data sources that actually exist in the codebase.

This specification covers:

- every home-data source in the repository and its retrieving module/function;
- the MCP primitive chosen for each source (tool, resource, or nothing);
- exact tool/resource names, descriptions, input JSON Schemas, and return shapes;
- authentication, property scoping, sensitivity, and redaction;
- the target MCP protocol revision and transport.

The implementation lives in `src/server/mcp/` and `src/server/services/mcp.ts`;
the tool surface is verified end-to-end by `tests/integration/mcp-stdio.test.ts`
(which parses the tool definitions in section 5) and the unit suites
`tests/unit/mcp-surface.test.ts` and `tests/unit/mcp-handlers.test.ts`.

## 2. Source inventory

All paths are relative to the repository root. "Data" describes what a caller
could learn from the source. "Primitive" is the v1 MCP decision.

| # | Source / data | Module, function or query | What it contains | Primitive (v1) |
|---|---|---|---|---|
| 1 | Homes / properties | `src/server/services/properties.ts`: `listAccessibleProperties`, `listPropertySummaries`, `getProperty`, `getPropertyBySlug` | Property records (name, slug, kind, address fields, currency, timezone, notes), caller role, member/item counts | **tool** `get_overview` portfolio mode (includes role, member count, address fields and totals) |
| 2 | Property members | `src/server/services/properties.ts`: `listMembers` | Member names, emails, roles (owner/editor/viewer) | nothing (owner-only PII; configuration, not home data) |
| 3 | Invitations | `src/server/services/invitations.ts`: `listInvitations`, `listAllInvitations` | Invitee emails, roles, token hashes, status | nothing v1 |
| 4 | API tokens | `src/server/services/tokens.ts`: `listTokenKeys`, `verifyApiToken` | Token metadata, prefix, scopes, property binding; auth material | nothing exposed as a tool; `verifyApiToken` is used by the server auth resolver |
| 5 | Inventory items | `src/server/services/inventory/items.ts`: `listItems`, `getItem` | Item identity, quantity, condition, status, serial/SKU/barcode/asset tag, model, purchase/valuation/insurance money, warranty/expiry dates, tags, custom fields, location/category/container links | **tool** `search_items`, `get_item` |
| 6 | Locations | `src/server/services/inventory/locations.ts`: `listLocations` | Location hierarchy and kinds, item counts | **resource** `hearth://properties/{propertyId}/taxonomy` |
| 7 | Item categories | `src/server/services/inventory/categories.ts`: `listCategories` | Category names, descriptions, colors, item counts | **resource** `hearth://properties/{propertyId}/taxonomy` |
| 8 | Custom field definitions | `src/server/services/inventory/fieldDefinitions.ts`: `listFieldDefinitions` | Per-property custom field schema (key, label, type, options, required) | **resource** `hearth://properties/{propertyId}/taxonomy` |
| 9 | Item links and container hierarchy | `src/server/services/inventory/links.ts`: `listLinks`; `items.parentItemId` | Relations (`accessory_of`, `component_of`, `spare_for`, `related`) and container parent | included in **tool** `get_item`; no standalone tool |
| 10 | Item labels / QR | `src/server/services/inventory/labels.ts`: `getItemLabel`, `ensureAssetTag` | Asset tag, deep link URL, generated QR PNG data URL | nothing v1 (`assetTag` is already on the item; label generation writes audit and returns binary data) |
| 11 | Loans | `src/server/services/inventory/loans.ts`: `listLoans`, `listPropertyLoans` | Item, borrower name/contact, loaned/due/returned dates, notes, overdue flag | **tool** `list_loans`; item-scoped loans also in `get_item` |
| 12 | Maintenance plans | `src/server/services/inventory/maintenance.ts`: `listPlans`, `getPlan` | Plan name, instructions, parts, provider/contact, interval, last/next due, cost, due state | **tool** `list_maintenance`; item-scoped plans also in `get_item` |
| 13 | Maintenance logs | `src/server/services/inventory/maintenance.ts`: `listRecentLogs`, `listLogs` | Performed date, item/plan, cost, notes, performer | **tool** `list_maintenance` (`view: "logs"`); recent item logs also in `get_item` |
| 14 | Attachments metadata and files | `src/server/services/inventory/attachments.ts`: `listAttachments`, `getAttachment`, `readAttachmentFile`, `readAttachmentThumbnail` | File metadata (kind, filename, caption, MIME type, size, primary flag, entity) and stored bytes/thumbnails | **tool** `list_attachments` (metadata only; file bytes/thumbnails out of scope v1) |
| 15 | Insurance / valuation report | `src/server/services/inventory/reports.ts`: `getInsuranceReport` | Totals by currency, grouped valuation rows, missing photo/receipt counts | **tool** `get_insurance_report` |
| 16 | Projects | `src/server/services/projects.ts`: `listProjects`, `getProject` | Project name, description, status, priority, budget/actual/remaining summary, dates, tags | **tool** `list_projects`, `get_project` |
| 17 | Tasks | `src/server/services/projects.ts`: `listTasks`, `getTask` | Task title, description, status, assignee id, due date, estimated cost | included in **tool** `get_project`; overdue count in `get_overview` |
| 18 | Project expenses | `src/server/services/projects.ts`: `listExpenses` | Expense description, amount, date, category, task/attachment links | included in **tool** `get_project` |
| 19 | Metrics | `src/server/services/metrics.ts`: `listMetrics`, `getMetric` | Metric definition, kind, unit, aggregation, target, latest reading, target delta | **tool** `list_metrics` |
| 20 | Metric readings and series | `src/server/services/metrics.ts`: `listReadings`, `getMetricSeries` | Reading values/dates/notes and bucketed aggregates | **tool** `get_metric_data` |
| 21 | Datasets | `src/server/services/datasets.ts`: `listDatasets`, `getDataset` | Dataset name, description, typed column schema, row count | **tool** `list_datasets`, `query_dataset` |
| 22 | Dataset rows | `src/server/services/datasets.ts`: `listRows` | Row JSON data and external id | **tool** `query_dataset` |
| 23 | Overview and alerts | `src/server/services/overview.ts`: `getOverview`, `getPortfolioOverview` | Totals, counts, alert queue (maintenance/warranty/expiry/low stock/loans), recent audit per property | **tool** `get_overview` |
| 24 | Audit events | `src/server/services/audit.ts`: `listAuditEvents` (admin-only); `overview.recentAuditFor`; new `listPropertyAuditEvents` | Audit trail: action, entity, actor, diff, timestamp | **tool** `list_audit_events` |
| 25 | System status and non-secret config | `src/server/services/system.ts`: `getSystemStatus`; `src/server/config.ts` | App name, environment, feature/provider booleans, upload/import limits, alert windows | nothing v1 (removed from MCP; `/admin/system` UI only) |
| 26 | Own account and sessions | `src/server/services/account.ts`: `getOwnProfile`, `listOwnSessions` | Own name/email, session metadata and tokens | nothing v1 (account/security data, not home data) |
| 27 | Admin user management | `src/server/services/users.ts`: `adminListUsers`, `adminCreateUser`, `adminSetRole`, `adminBanUser`, `adminResetPassword`, etc. | User accounts, roles, ban state | nothing v1 |
| 28 | Import / export | `src/server/services/importExport/bundle.ts`: `exportBundle`, `importBundle`; `csv.ts`: `exportModuleCsv`; `import.ts`: `dryRunImport`, `commitImport` | Whole-property bundle (including attachment zip), per-module CSV, dry-run/commit imports | nothing v1 (import is a write; bundle export is large and includes seeded/secret-adjacent data) |
| 29 | File storage and image processing | `src/server/storage/files.ts`, `src/server/storage/images.ts` | Storage paths/keys, file IO, EXIF stripping, thumbnails | internal only; surfaced through attachment metadata |
| 30 | Demo fixtures | `src/server/demo/seed.ts` | Static demo dataset used by the static build | nothing (not a runtime data source) |
| 31 | Auth sessions, accounts, verification | `src/server/db/schema/auth.ts`, Better Auth config | Password hashes, OAuth access/refresh/id tokens, session tokens, verification values | nothing (secrets must never be returned) |

## 3. Design rules for the surface

1. **Read-first surface with guarded writes.** The 14 read tools are
   read-only. Four guarded write tools (item create/update/archive and project
   create) are exposed; each requires its `write:<type>` scope. No
   create/update/delete/import/loan/maintenance-log writes beyond these are
   exposed yet.
2. **Thin adapters only.** Every tool maps to an existing service function or
   one of the small new functions listed in section 7. No SQL or business logic
   is duplicated in the MCP layer.
3. **Property-scoped by default.** Every property query goes through the
   existing `requirePropertyAccess`/`getEffectiveRole` authorization path.
4. **One parameterized tool per query shape.** Filters, paging, date windows,
   and grouping are schema parameters rather than one tool per filter.
5. **Small surface.** 18 tools (14 read + 4 write) and 1 resource template. No
   tool for admin/account/token management, imports, exports, or binary file
   content.
6. **Bounded responses.** List limits are capped at 200; metric series capped at
   5,000 buckets by the existing service; dataset rows capped at 200 per page.
7. **Input names are `snake_case`; returned payloads keep Hearth's existing
   camelCase field names.** This avoids lossy field rewriting and keeps every
   tool output traceable to its service return type.
8. **Errors are structured, not thrown.** A failed call returns MCP
   `isError: true` plus one JSON text block:
   `{ "error": { "code": "...", "message": "...", "issues"?: {...} } }`.
   Codes are the set used by `src/server/http/errors.ts` mapped through
   `src/server/http/api.ts`: `validation_error`, `unauthorized`, `forbidden`,
   `not_found`, `conflict`, `rate_limited`, `internal`. No stack traces.

## 4. Protocol and transport

- **MCP protocol revision:** `2025-11-25` (negotiated during `initialize`).
  The server advertises `2025-11-25` and accepts older client revisions
  supported by the official SDK (`2025-06-18`, `2025-03-26`, `2024-11-05`).
  Implementation dependency: `@modelcontextprotocol/sdk` (^1.32, which
  supports through `2025-11-25`).
- **Transport:** **stdio only** (newline-delimited JSON-RPC on stdin/stdout).
  - The repo is a Next.js app; there is no existing long-lived MCP/SSE server
    framework. Stdio is the correct v1 transport for local AI clients on a
    self-hosted single-household instance.
  - stdout is reserved for protocol messages. All diagnostics go to stderr.
  - The process must start with no side effects on import, complete the
    `initialize`/`initialized` handshake, and shut down cleanly on SIGINT/SIGTERM
    (closing the Postgres pool).
- **Capabilities advertised:** `tools` (`listChanged: false`), `resources`
  (`subscribe: false`, `listChanged: false`). No `prompts`, `sampling`,
  `elicitation`, `roots`, or completions in v1.
- **HTTP / SSE / Streamable HTTP:** out of scope for v1. A later revision may
  add a Streamable HTTP endpoint (for example a Next.js route handler under
  `/api/mcp`) using `Authorization: Bearer <api token>`; it must reuse the same
  tool handlers and actor resolution defined here.

### 4.1 Server configuration

| Environment variable | Required | Meaning |
|---|---|---|
| `HEARTH_API_TOKEN` | yes | Raw Hearth API token (`hsk_...`) used to authenticate the MCP session. Must be active (not revoked/expired) and carry at least one recognized scope (`read:<type>`, `write:<type>`, or their `all` wildcards; new keys default to `read:all`). May be property-scoped; if so, every call is confined to that property. |
| `DATABASE_URL`, `BETTER_AUTH_SECRET`, and other keys in `src/server/config.ts` | yes (as today) | Existing app config loaded through `loadConfig`/`config`. No new config keys are introduced by v1. |

Startup contract:

- Resolve the token once via `verifyApiToken(rawToken)` (`src/server/services/tokens.ts`)
  and keep the resulting `Actor` for the session.
- Missing `HEARTH_API_TOKEN`, an invalid/revoked/expired token, or a token with
  no recognized scope: print a plain message to stderr and exit non-zero before
  serving requests.
- Never accept passwords or session cookies for MCP auth; never echo or log the
  raw token. `Authorization`-style values must be redacted from logs.

## 5. Tools

Shared type references used below:

- `Item` = row of `items` (see `src/server/db/schema/inventory.ts`).
- `ItemListRow` = `Item` plus `categoryName`, `locationName`,
  `attachmentCount`, `nextMaintenanceDue`.
- `MaintenancePlanView` = `maintenance_plans` row plus `itemName`, `dueState`
  (`overdue` | `upcoming` | `active` | `none`).
- `MaintenanceLogView` = `{ id, planId, planName, itemId, itemName,
  performedOn, costCents, notes, performedBy, createdAt }`.
- `LoanView` = `item_loans` row plus `isOverdue`; `PropertyLoanView` adds
  `itemName`.
- `ProjectView` = projects row (budgetCents replaced by summary) plus
  `{ budgetCents, actualCents, remainingCents, percentUsed, overBudget }`.
- `MetricView` = metric definition plus `latestValue`, `latestRecordedOn`,
  `targetDelta`.
- `DatasetView` = dataset fields plus `columns: DatasetColumn[]`, `rowCount`.
- `DatasetRowView` = `{ id, datasetId, propertyId, data, externalId, createdBy,
  updatedBy, createdAt, updatedAt, archivedAt }`.
- `AttachmentPublic` = `{ id, entityType, entityId, kind, filename, caption,
  mimeType, sizeBytes, isPrimary, sortOrder, uploadedBy, createdAt }`
  (`storageKey` and `thumbnailStorageKey` omitted).
- UUID inputs are `type: "string"`, `format: "uuid"`. Dates are
  `type: "string"`, `format: "date"` (`YYYY-MM-DD`). Money is integer minor
  units (cents), bounded `0..1000000000000`.

All read-only tools set MCP annotations:
`{ "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }`.
Write tools set per-tool annotations: `create_item` and `create_project`
`{ "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false, "openWorldHint": false }`,
`update_item`
`{ "readOnlyHint": false, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }`,
and `archive_item`
`{ "readOnlyHint": false, "destructiveHint": true, "idempotentHint": true, "openWorldHint": false }`.

### 5.1 `get_overview`

Description: "Get a household overview: inventory counts and money totals by
currency, active projects, overdue tasks, maintenance/warranty/expiry/low-stock
and loan alerts. With `property_id`, also includes that property's 10 most
recent audit events. Omit `property_id` for a portfolio overview across every
accessible property, including each property's role, member count, item count,
address fields and total inventory value (portfolio mode does not include
recent audit events)."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" }
  },
  "additionalProperties": false
}
```

Return:
- With `property_id`: `Overview` — `{ inventoryCount, currency,
  totalValueCents, totalsByCurrency, activeProjects, overdueTasks,
  maintenanceDue, warrantiesExpiring, expiringItems, lowStock, openLoans,
  alerts, recentAudit }`. `totalValueCents` is the current value of active
  inventory in the property's currency and matches `totalsByCurrency[currency].currentValueCents`.
- Without `property_id`: `PortfolioOverview` — `{ properties: [
  PropertyPortfolioSummary ], alerts, totalsByCurrency }`. Each property
  summary carries `role`, `memberCount`, address fields, item count and
  `totalValueCents` in its own currency; cross-property totals stay grouped by
  currency. Portfolio mode does not include `recentAudit`.

Maps to: `getOverview(actor, property_id)` or `getPortfolioOverview(actor)`
(`src/server/services/overview.ts`).

### 5.2 `search_items`

Description: "Search and filter inventory items for a property. Supports text
search (`q`), location subtree, category, status, condition, tag, warranty
window, maintenance-due, attachment presence, value range, sorting and
pagination. Returns paged item summaries."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" },
    "q": { "type": "string", "minLength": 1, "maxLength": 200 },
    "location_id": { "type": "string", "format": "uuid" },
    "category_id": { "type": "string", "format": "uuid" },
    "status": { "enum": ["owned", "loaned", "sold", "disposed", "lost"] },
    "condition": { "enum": ["new", "good", "fair", "poor", "unknown"] },
    "tag": { "type": "string", "minLength": 1, "maxLength": 64 },
    "warranty_before": { "type": "string", "format": "date" },
    "maintenance_due": { "type": "boolean" },
    "has_attachments": { "type": "boolean" },
    "min_value_cents": { "type": "integer", "minimum": 0, "maximum": 1000000000000 },
    "max_value_cents": { "type": "integer", "minimum": 0, "maximum": 1000000000000 },
    "page": { "type": "integer", "minimum": 1, "default": 1 },
    "limit": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 },
    "sort": {
      "enum": [
        "name", "-name", "createdAt", "-createdAt", "updatedAt", "-updatedAt",
        "currentValueCents", "-currentValueCents", "purchaseDate",
        "-purchaseDate", "warrantyExpiresOn", "-warrantyExpiresOn",
        "assetTag", "-assetTag"
      ],
      "default": "-updatedAt"
    }
  },
  "required": ["property_id"],
  "additionalProperties": false
}
```

Return: `{ "items": ItemListRow[], "total": 0, "page": 1, "limit": 50 }`.

Maps to: `listItems(actor, property_id, query)` (`src/server/services/inventory/items.ts`).

### 5.3 `get_item`

Description: "Get one inventory item with its full record, item links, loans,
maintenance plans and the 20 most recent maintenance logs for that item. Use
`list_attachments` for its files/photo metadata."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "item_id": { "type": "string", "format": "uuid" }
  },
  "required": ["item_id"],
  "additionalProperties": false
}
```

Return: `{ "item": Item, "links": ItemLinkView[], "loans": LoanView[],
"maintenancePlans": MaintenancePlanView[], "recentMaintenanceLogs":
MaintenanceLogView[] }`.

Maps to: new composite `getItemDetail(actor, item_id)` (section 7) calling
`getItem` (`items.ts`), `listLinks` (`links.ts`), `listLoans` (`loans.ts`),
`listPlans(actor, propertyId, "all", item_id)` and
`listRecentLogs(actor, propertyId, { itemId: item_id, limit: 20 })`
(`maintenance.ts`).

### 5.4 `list_maintenance`

Description: "List maintenance plans or recent maintenance logs for a property.
`view: \"plans\"` (default) lists maintenance plans, optionally filtered by due
state (`overdue`, `upcoming`, `active` use Hearth's alert window
`MAINTENANCE_UPCOMING_DAYS`) or item. `view: \"logs\"` lists recent completed
maintenance logs newest first, optionally restricted by item; `filter` applies
only to plans."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" },
    "view": { "enum": ["plans", "logs"], "default": "plans" },
    "filter": { "enum": ["overdue", "upcoming", "active"] },
    "item_id": { "type": "string", "format": "uuid" },
    "limit": { "type": "integer", "minimum": 1, "maximum": 200 }
  },
  "required": ["property_id"],
  "additionalProperties": false
}
```

Return:
- `view: "plans"` (default): `{ "plans": MaintenancePlanView[], "total": 0,
  "limit": 100 }` where `total` is the count before applying `limit`. `limit`
  defaults to 100 for plans.
- `view: "logs"`: `{ "logs": MaintenanceLogView[] }`, newest first. `limit`
  defaults to 50 for logs.

Maps to: `listPlans(actor, property_id, filter, item_id)` with adapter-level
`limit` slicing, or `listRecentLogs(actor, property_id, { itemId, limit })`
(`src/server/services/inventory/maintenance.ts`).

### 5.5 `list_loans`

Description: "List item loans for a property, optionally filtered by status
(`open`, `returned`, `overdue`) or item. Includes borrower and due-date
information."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" },
    "status": { "enum": ["open", "returned", "overdue"] },
    "item_id": { "type": "string", "format": "uuid" }
  },
  "required": ["property_id"],
  "additionalProperties": false
}
```

Return: `{ "loans": PropertyLoanView[] }`.

Maps to: `listPropertyLoans(actor, property_id)` (`src/server/services/inventory/loans.ts`)
with adapter-level filtering over that already property-scoped result:
`open` = `returnedOn === null`, `returned` = `returnedOn !== null`,
`overdue` = `isOverdue === true`, plus `item_id` match. Using
`listPropertyLoans` (rather than `listLoans(item_id)`) guarantees the returned
item belongs to the requested property.

### 5.6 `list_projects`

Description: "List projects for a property with budget/actual/remaining
summaries, optionally filtered by status, priority and text search."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" },
    "status": { "enum": ["planned", "active", "on_hold", "completed", "cancelled"] },
    "priority": { "enum": ["low", "medium", "high", "urgent"] },
    "search": { "type": "string", "minLength": 1, "maxLength": 200 },
    "include_archived": { "type": "boolean", "default": false }
  },
  "required": ["property_id"],
  "additionalProperties": false
}
```

Return: `{ "projects": ProjectView[] }`.

Maps to: `listProjects(actor, property_id, query)` (`src/server/services/projects.ts`).

### 5.7 `get_project`

Description: "Get one project with its summary, active tasks and expenses."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "project_id": { "type": "string", "format": "uuid" }
  },
  "required": ["project_id"],
  "additionalProperties": false
}
```

Return: `{ "project": ProjectView, "tasks": Task[], "expenses":
ProjectExpense[] }`.

Maps to: new composite `getProjectDetail(actor, project_id)` (section 7)
calling `getProject`, `listTasks`, `listExpenses`
(`src/server/services/projects.ts`).

### 5.8 `list_metrics`

Description: "List metric definitions for a property with their latest value,
latest recorded date and delta against target."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" }
  },
  "required": ["property_id"],
  "additionalProperties": false
}
```

Return: `{ "metrics": MetricView[] }`.

Maps to: `listMetrics(actor, property_id)` (`src/server/services/metrics.ts`).

### 5.9 `get_metric_data`

Description: "Read a metric's time series or raw readings. `view: \"series\"`
returns bucketed aggregates (`from` and `to` required, `bucket` day/week/month;
`limit` is ignored) and enforces the service's 5,000-bucket cap. `view:
\"readings\"` returns raw readings, optionally date-filtered and capped by
`limit` (`bucket` is ignored)."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "metric_id": { "type": "string", "format": "uuid" },
    "view": { "enum": ["series", "readings"], "default": "series" },
    "from": { "type": "string", "format": "date" },
    "to": { "type": "string", "format": "date" },
    "bucket": { "enum": ["day", "week", "month"], "default": "day" },
    "limit": { "type": "integer", "minimum": 1, "maximum": 500, "default": 200 }
  },
  "required": ["metric_id"],
  "additionalProperties": false
}
```

Validation: `view: "series"` requires both `from` and `to`.

Return:
- Series: `{ "metric": MetricView, "view": "series", "series": [
  { "bucketStart": "YYYY-MM-DD", "value": 0 | null } ] }`.
- Readings: `{ "metric": MetricView, "view": "readings", "readings":
  ReadingView[], "total": 0, "limit": 200, "truncated": false }` (`total` is
  the untruncated count; adapter applies `limit`).

Maps to: `getMetric(actor, metric_id)` + `getMetricSeries(actor, metric_id,
{ from, to, bucket })` or `listReadings(actor, metric_id, { from, to })`
(`src/server/services/metrics.ts`), with adapter `limit` slicing.

### 5.10 `list_datasets`

Description: "List datasets stored for a property, including their typed column
schemas and row counts."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" }
  },
  "required": ["property_id"],
  "additionalProperties": false
}
```

Return: `{ "datasets": DatasetView[] }` (`DatasetView` includes `columns` and
`rowCount`).

Maps to: `listDatasets(actor, property_id)` (`src/server/services/datasets.ts`).

### 5.11 `query_dataset`

Description: "Read one page of rows from a dataset, with its column schema.
`search` matches the row JSON or external id."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "dataset_id": { "type": "string", "format": "uuid" },
    "search": { "type": "string", "minLength": 1, "maxLength": 200 },
    "limit": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 },
    "offset": { "type": "integer", "minimum": 0, "default": 0 }
  },
  "required": ["dataset_id"],
  "additionalProperties": false
}
```

Return: `{ "dataset": { "id", "name", "description", "columns", "rowCount" },
"rows": DatasetRowView[], "total": 0, "limit": 50, "offset": 0 }`.

Maps to: `getDataset(actor, dataset_id)` + `listRows(actor, dataset_id,
{ search, limit, offset })` (`src/server/services/datasets.ts`).

### 5.12 `list_attachments`

Description: "List file/photo metadata attached to a property entity (item,
loan, maintenance log, project, task, expense, metric or dataset row). Returns
metadata only; file contents and thumbnails are not downloaded."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" },
    "entity_type": {
      "enum": ["item", "maintenance_log", "item_loan", "project", "task",
               "project_expense", "metric", "dataset_row"]
    },
    "entity_id": { "type": "string", "format": "uuid" }
  },
  "required": ["property_id", "entity_type", "entity_id"],
  "additionalProperties": false
}
```

Return: `{ "attachments": AttachmentPublic[] }` — internal `storageKey` and
`thumbnailStorageKey` are stripped.

Maps to: `listAttachments(actor, { propertyId, entityType, entityId })`
(`src/server/services/inventory/attachments.ts`) + `toPublicAttachment`
sanitizer (section 7).

### 5.13 `list_audit_events`

Description: "List audit events newest first. App admins may query across the
whole instance or filter by property; other callers must provide a
`property_id` and see that property's events only. `action` is a substring
match."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" },
    "actor_id": { "type": "string", "format": "uuid" },
    "entity_type": {
      "enum": [
        "item", "item_link", "item_loan", "item_field_definition",
        "location", "item_category", "maintenance_plan", "maintenance_log",
        "project", "task", "project_expense", "metric", "dataset",
        "dataset_row", "property", "user", "invitation", "api_token",
        "pet", "pet_weight_entry", "pet_health_record", "pet_vaccination",
        "pet_insurance_policy", "pet_emergency_vet",
        "pet_handling_instructions", "pet_file", "share_booklet", "room",
        "room_change", "room_media_asset", "room_project_link"
      ]
    },
    "action": { "type": "string", "minLength": 1, "maxLength": 200 },
    "from": { "type": "string", "format": "date-time" },
    "to": { "type": "string", "format": "date-time" },
    "limit": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 },
    "offset": { "type": "integer", "minimum": 0, "default": 0 }
  },
  "additionalProperties": false
}
```

Return: `{ "events": AdminAuditView[], "total": 0, "limit": 50, "offset": 0 }`
where each event is `{ id, propertyId, propertyName, actorId, actorName,
action, entityType, entityId, diff, createdAt }`.

Validation: if the actor is not an app admin, `property_id` is required.
If the actor's token is property-bound, that property is forced as the filter
and a conflicting `property_id` is rejected, including for app admins.

Maps to: `listAuditEvents(actor, query)` for admins
(`src/server/services/audit.ts`); new `listPropertyAuditEvents(actor,
property_id, query)` for property-scoped non-admin reads (section 7).

### 5.14 `get_insurance_report`

Description: "Build the valuation/insurance schedule for a property. Returns
money totals by currency, groups of item valuation rows by category or
location, and counts of items missing a photo or receipt."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" },
    "location_id": { "type": "string", "format": "uuid" },
    "category_id": { "type": "string", "format": "uuid" },
    "status": { "enum": ["owned", "loaned", "sold", "disposed", "lost"] },
    "missing_documents": { "type": "boolean" },
    "group_by": { "enum": ["category", "location"], "default": "category" }
  },
  "required": ["property_id"],
  "additionalProperties": false
}
```

Return: `InsuranceReportData` — `{ currency, groupBy, totalsByCurrency, groups:
[{ key, items: InsuranceReportRow[] }], missingPhotoCount, missingReceiptCount }`.

Maps to: `getInsuranceReport(actor, property_id, filters)`
(`src/server/services/inventory/reports.ts`).

### 5.15 `create_item`

Description: "Create an inventory item in a property. Returns the created item. Requires write:item."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" },
    "name": { "type": "string", "minLength": 1, "maxLength": 200 },
    "description": { "type": ["string", "null"], "maxLength": 5000 },
    "category_id": { "type": ["string", "null"], "format": "uuid" },
    "location_id": { "type": ["string", "null"], "format": "uuid" },
    "parent_item_id": { "type": ["string", "null"], "format": "uuid" },
    "status": { "enum": ["owned", "loaned", "sold", "disposed", "lost"] },
    "condition": { "enum": ["new", "good", "fair", "poor", "unknown"] },
    "quantity": {
      "oneOf": [
        { "type": ["number", "null"], "minimum": 0, "maximum": 1000000000 },
        { "type": "string", "minLength": 1, "maxLength": 40 }
      ]
    },
    "unit": { "type": ["string", "null"], "maxLength": 40 },
    "notes": { "type": ["string", "null"], "maxLength": 5000 },
    "serial_number": { "type": ["string", "null"], "maxLength": 200 },
    "sku": { "type": ["string", "null"], "maxLength": 200 },
    "barcode": { "type": ["string", "null"], "maxLength": 200 },
    "asset_tag": { "type": ["string", "null"], "maxLength": 200 },
    "model": { "type": ["string", "null"], "maxLength": 200 },
    "manufacturer": { "type": ["string", "null"], "maxLength": 200 },
    "brand": { "type": ["string", "null"], "maxLength": 200 },
    "purchase_date": { "type": ["string", "null"], "format": "date" },
    "purchase_cost_cents": { "type": ["integer", "null"], "minimum": 0, "maximum": 1000000000000 },
    "current_value_cents": { "type": ["integer", "null"], "minimum": 0, "maximum": 1000000000000 },
    "warranty_expires_on": { "type": ["string", "null"], "format": "date" },
    "expires_on": { "type": ["string", "null"], "format": "date" },
    "tags": {
      "type": "array",
      "items": { "type": "string", "minLength": 1, "maxLength": 64 },
      "maxItems": 50
    },
    "custom_fields": { "type": ["object", "null"] },
    "external_id": { "type": ["string", "null"], "maxLength": 200 }
  },
  "required": ["property_id", "name"],
  "additionalProperties": false
}
```

Return: `{ "item": Item }`.

Maps to: `createItem(actor, property_id, input)`
(`src/server/services/inventory/items.ts`), translating snake_case inputs to
camelCase service fields. Requires `write:item`; the service enforces editor
role and property binding and writes an audit event.

### 5.16 `update_item`

Description: "Update fields on an existing inventory item. Only supplied fields change; provide at least one field besides item_id. Returns the updated item. Requires write:item."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "item_id": { "type": "string", "format": "uuid" },
    "name": { "type": "string", "minLength": 1, "maxLength": 200 },
    "description": { "type": ["string", "null"], "maxLength": 5000 },
    "category_id": { "type": ["string", "null"], "format": "uuid" },
    "location_id": { "type": ["string", "null"], "format": "uuid" },
    "parent_item_id": { "type": ["string", "null"], "format": "uuid" },
    "status": { "enum": ["owned", "loaned", "sold", "disposed", "lost"] },
    "condition": { "enum": ["new", "good", "fair", "poor", "unknown"] },
    "quantity": {
      "oneOf": [
        { "type": ["number", "null"], "minimum": 0, "maximum": 1000000000 },
        { "type": "string", "minLength": 1, "maxLength": 40 }
      ]
    },
    "unit": { "type": ["string", "null"], "maxLength": 40 },
    "notes": { "type": ["string", "null"], "maxLength": 5000 },
    "serial_number": { "type": ["string", "null"], "maxLength": 200 },
    "sku": { "type": ["string", "null"], "maxLength": 200 },
    "barcode": { "type": ["string", "null"], "maxLength": 200 },
    "asset_tag": { "type": ["string", "null"], "maxLength": 200 },
    "model": { "type": ["string", "null"], "maxLength": 200 },
    "manufacturer": { "type": ["string", "null"], "maxLength": 200 },
    "brand": { "type": ["string", "null"], "maxLength": 200 },
    "purchase_date": { "type": ["string", "null"], "format": "date" },
    "purchase_cost_cents": { "type": ["integer", "null"], "minimum": 0, "maximum": 1000000000000 },
    "current_value_cents": { "type": ["integer", "null"], "minimum": 0, "maximum": 1000000000000 },
    "warranty_expires_on": { "type": ["string", "null"], "format": "date" },
    "expires_on": { "type": ["string", "null"], "format": "date" },
    "tags": {
      "type": "array",
      "items": { "type": "string", "minLength": 1, "maxLength": 64 },
      "maxItems": 50
    },
    "custom_fields": { "type": ["object", "null"] },
    "external_id": { "type": ["string", "null"], "maxLength": 200 }
  },
  "required": ["item_id"],
  "additionalProperties": false
}
```

Validation: at least one field besides `item_id` must be supplied; otherwise a
`validation_error` ("Nothing to update.") is returned.

Return: `{ "item": Item }`.

Maps to: `updateItem(actor, item_id, input)`
(`src/server/services/inventory/items.ts`). Requires `write:item`.

### 5.17 `archive_item`

Description: "Archive an inventory item and its active maintenance plans. Archiving hides the item without permanently deleting it. Requires write:item."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "item_id": { "type": "string", "format": "uuid" }
  },
  "required": ["item_id"],
  "additionalProperties": false
}
```

Return: `{ "ok": true }`.

Maps to: `archiveItem(actor, item_id)`
(`src/server/services/inventory/items.ts`), which also archives the item's
active maintenance plans and writes an audit event. Requires `write:item`.

### 5.18 `create_project`

Description: "Create a project in a property. Returns the created project. Requires write:project."

Input schema:

```json
{
  "type": "object",
  "properties": {
    "property_id": { "type": "string", "format": "uuid" },
    "name": { "type": "string", "minLength": 1, "maxLength": 200 },
    "description": { "type": ["string", "null"], "maxLength": 5000 },
    "status": { "enum": ["planned", "active", "on_hold", "completed", "cancelled"] },
    "priority": { "enum": ["low", "medium", "high", "urgent"] },
    "budget_cents": { "type": ["integer", "null"], "minimum": 0, "maximum": 1000000000000 },
    "start_date": { "type": ["string", "null"], "format": "date" },
    "target_date": { "type": ["string", "null"], "format": "date" },
    "tags": {
      "type": "array",
      "items": { "type": "string", "minLength": 1, "maxLength": 60 },
      "maxItems": 50
    },
    "external_id": { "type": ["string", "null"], "maxLength": 200 }
  },
  "required": ["property_id", "name"],
  "additionalProperties": false
}
```

Return: `{ "project": ProjectView }`.

Maps to: `createProject(actor, property_id, input)`
(`src/server/services/projects.ts`). Requires `write:project`; the service
enforces editor role, validates date order and writes an audit event.

## 6. Resources

Resources are read-only, addressed by URI. No subscriptions/notifications in v1.

### 6.1 `hearth://properties/{propertyId}/taxonomy`

- **Name:** `property_taxonomy`
- **Description:** "Reference data needed to interpret inventory queries for a
  property: location hierarchy, item categories, and custom field definitions."
- **MIME type:** `application/json`
- **URI template:** `hearth://properties/{propertyId}/taxonomy` (param
  `propertyId` UUID; requires property read access).
- **Return:**
  ```json
  {
    "propertyId": "uuid",
    "locations": [ { "id": "uuid", "propertyId": "uuid", "parentId": null,
      "name": "...", "kind": "room", "notes": null, "sortOrder": 0,
      "itemCount": 0 } ],
    "categories": [ { "id": "uuid", "propertyId": "uuid", "name": "...",
      "description": null, "color": null, "sortOrder": 0,
      "itemCount": 0 } ],
    "fieldDefinitions": [ { "id": "uuid", "propertyId": "uuid", "key": "...",
      "label": "...", "type": "text", "options": null, "required": false,
      "sortOrder": 0 } ]
  }
  ```
- **Maps to:** new `getPropertyTaxonomy(actor, propertyId)` (section 7)
  composing `listLocations` (`inventory/locations.ts`), `listCategories`
  (`inventory/categories.ts`), `listFieldDefinitions`
  (`inventory/fieldDefinitions.ts`).

No fixed resources are exposed; `tools/list`, `resources/list`, and
`resources/templates/list` return the 18-tool / 1-template surface above.

## 7. New functions (mapping summary)

Everything else is an existing function. New functions are thin and must not
duplicate query logic.

| New function | Location | Purpose |
|---|---|---|
| `resolveMcpActor()` | `src/server/mcp/auth.ts` | Read `HEARTH_API_TOKEN`, call `verifyApiToken`, fail fast to stderr if missing/invalid. |
| `getItemDetail(actor, itemId)` | `src/server/services/mcp.ts` | Compose `getItem`, `listLinks`, `listLoans`, `listPlans(..., "all", itemId)`, `listRecentLogs(..., { itemId, limit: 20 })`. |
| `getProjectDetail(actor, projectId)` | `src/server/services/mcp.ts` | Compose `getProject`, `listTasks`, `listExpenses`. |
| `getPropertyTaxonomy(actor, propertyId)` | `src/server/services/mcp.ts` | Enforce property read access, then compose `listLocations`, `listCategories`, `listFieldDefinitions`. |
| `toPublicAttachment(attachment)` | `src/server/services/mcp.ts` | Drop `storageKey` and `thumbnailStorageKey` from attachment rows. |
| `listPropertyAuditEvents(actor, propertyId, query)` | `src/server/services/audit.ts` | Property-scoped audit read with `requirePropertyAccess(actor, propertyId, "viewer", "read")`; same filters/paging/shape as `listAuditEvents`, no admin requirement. |

Adapter-level filtering/limits (not new domain functions) are allowed for:
`limit` slicing on plans/readings, `status`/`item_id` filtering on property
loans, and input-name mapping (`snake_case` → existing camelCase parameters).

### 7.1 Tool → implementation map

| Tool | Existing / new function |
|---|---|
| `get_overview` | `getOverview` / `getPortfolioOverview` |
| `search_items` | `listItems` |
| `get_item` | `getItemDetail` (new) |
| `list_maintenance` | `listPlans` / `listRecentLogs` |
| `list_loans` | `listPropertyLoans` |
| `list_projects` | `listProjects` |
| `get_project` | `getProjectDetail` (new) |
| `list_metrics` | `listMetrics` / `getMetric` |
| `get_metric_data` | `getMetricSeries` / `listReadings` |
| `list_datasets` | `listDatasets` |
| `query_dataset` | `getDataset` + `listRows` |
| `list_attachments` | `listAttachments` + `toPublicAttachment` (new) |
| `list_audit_events` | `listAuditEvents` / `listPropertyAuditEvents` (new) |
| `get_insurance_report` | `getInsuranceReport` |
| `create_item` | `createItem` |
| `update_item` | `updateItem` |
| `archive_item` | `archiveItem` |
| `create_project` | `createProject` |
| resource taxonomy | `getPropertyTaxonomy` (new) |

## 8. Authentication, scope, sensitivity, redaction

### 8.1 Authentication and authorization

- **Credential:** a Hearth API token created in Settings → API token keys
  (`tokens.ts`: prefix `hsk_`, SHA-256 hash stored, optional expiry, canonical
  `read:<type>` / `write:<type>` scopes, optional property binding). The token
  is supplied through `HEARTH_API_TOKEN`; it is not passed on individual MCP
  calls. New keys default to `["read:all"]`; writes are opt-in per type.
- **Actor resolution:** `verifyApiToken` returns `Actor { userId, isAdmin,
  token: { scopes, propertyId } }` or `null`. Invalid/revoked/expired tokens
  fail startup.
- **Enforcement:** every service call invokes `requirePropertyAccess` /
  `getEffectiveRole`. Rules preserved from `src/server/services/authorization.ts`:
  - app admins have implicit read/write on every property;
  - owners/editors/viewers can read; every write needs editor;
  - a property-scoped token can only touch its bound property, including for
    app admins (enforced by `getEffectiveRole`; tools that bypass it, such as
    admin audit reads, must apply the same binding explicitly);
  - a recognized read scope (`read:<type>`, `write:<type>`, or `all` wildcard)
    is required to read; a `write:<type>` or `write:all` scope is required for
    each write tool (write implies read on that type);
  - scope checks are all-of for every type a tool returns or changes and run
    before the handler; missing scopes return `insufficient_scope` with
    `required_scopes` and `missing_scopes`;
  - callers who cannot see a property receive `not_found`/`forbidden` without
    revealing whether another property exists.
- **Guarded writes.** `create_item`, `update_item`, `archive_item` require
  `write:item`; `create_project` requires `write:project`. Every write goes
  through the same service functions as the HTTP API, so editor-role checks,
  property binding, validation, and audit attribution still apply.
- **Property-scoped tokens for AI clients are recommended.** A token limited to
  the household property with only `read:all` is the least-privilege default;
  add the narrowest `write:<type>` scopes needed.
- **Audit scope:** `list_audit_events` allows admins a global view but gives
  non-admins only property-scoped events. Per-object scope requirements are
  defined in `docs/mcp/api-key-scopes.md`.

### 8.2 Sensitive data and redaction

| Class | Examples in Hearth | Handling |
|---|---|---|
| Secrets / auth material | `account.password`, OAuth `accessToken`/`refreshToken`/`idToken`, session `token`, `api_tokens.tokenHash`, `invitations.tokenHash`, `BETTER_AUTH_SECRET`, OAuth/SMTP env values | Never returned by any tool/resource. Tokens are not tools. Recursive output scrubber drops keys matching `password`, `secret`, `token`, `hash`, `authorization`, `cookie`, `apiKey` (case-insensitive) as a defense in depth. |
| Internal storage details | `attachments.storageKey`, `thumbnailStorageKey`, filesystem paths | Stripped by `toPublicAttachment`; upload root and storage paths are not exposed. |
| Personal data | Property addresses; borrower names/contacts (`item_loans`); maintenance provider/contact; member names/emails (not exposed v1); actor names in audit | Returned only to callers with property read access. Never logs token/secret values. |
| Financial / insurance data | Purchase, current, replacement, insured values; project budgets/actuals/expenses; valuations | Returned only under property read access; totals stay grouped by currency (no FX merging). |
| High-value item identifiers | Serial numbers, receipt numbers, barcodes, SKU, asset tags | Authorized data; returned in item results. |
| Audit trail | `audit_events.diff` (before/after values) | Property viewers/admins only; admin global reads require `isAdmin`. |
| Dataset contents | Arbitrary user-entered JSON in `dataset_rows.data` | Property read access only; paged with max 200 rows per call. |

Additional rules:

- **No binary/attachment bytes in v1.** File contents and thumbnails never cross
  the MCP boundary; only filenames, MIME types, captions, kinds, sizes.
- **Error messages** use Hearth's calm user-facing messages from services,
  stripped of any secret/path details; stack traces are never returned or
  logged to stdout.
- **Logging** goes to stderr only; log tool name, duration, actor user id, and
  error code — never the API token, authorization header, or full payload.
- **No cross-property leakage:** property-scoped token filtering is applied to
  `get_overview` portfolio results as well as in the standard authorization
  functions.

## 9. Out of scope for v1

- Write/mutation tools beyond item create/update/archive and project create:
  item bulk actions and purge, category/location/field-definition CRUD, loans
  create/return, maintenance plan/log writes, project update/archive, task/
  expense writes, metric/reading writes, dataset/row writes, attachments
  upload/delete, and property/member/invitation/token/user administration.
- Attachment download, thumbnail fetch, or any binary content over MCP.
- Import (dry-run or commit), CSV export, and JSON bundle export (including
  ZIP attachment bundles).
- HTTP/SSE/Streamable HTTP transport, OAuth authorization-server flow for
  remote MCP clients, multi-user sessions, and network rate limiting.
- MCP prompts, sampling, elicitation, roots, completions, resource
  subscriptions, and list-changed notifications.
- Item QR label generation (`getItemLabel`, which also writes an audit event).
- Member/email listing, invitation listing, API token listing, own-account
  sessions, and admin user management.
- Cross-property item/project/metric search (every domain query is per
  property; only `get_overview` without `property_id` is portfolio-wide).
- Natural-language search, vector embeddings, arbitrary SQL, or unsanitized
  dataset queries.
- Caching and persistent server-side query results.

## 10. Verification

- A server using the official MCP SDK starts over stdio with `HEARTH_API_TOKEN`
  and completes the `initialize`/`initialized` handshake.
- `tools/list` returns exactly the 18 tools in section 5 with matching schemas,
  names, descriptions, and annotations (read-only hints for read tools;
  per-tool write annotations for write tools).
- `resources/templates/list` exposes the 1 resource template in section 6 and
  `resources/list` returns no fixed resources.
- Each handler is a thin adapter over the mapped existing function or one of
  the new functions in section 7; no duplicated SQL/business logic.
- Invalid input returns a structured `isError: true` JSON error with no stack
  trace; missing/invalid token fails startup with a stderr message.
- No secrets, hashes, storage keys, or binary content appear in tool/resource
  output; property scoping and token property binding are enforced.
- Tests cover happy path, invalid input, empty data, and an end-to-end stdio
  handshake, and a smoke script exercises at least two tools
  (`scripts/mcp_smoke.sh`).
