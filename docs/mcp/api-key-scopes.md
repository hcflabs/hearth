# Hearth MCP API key scope model

Status: design specification for implementation by cards `t_dcd6da7f`
(enforcement), `t_c13bcec9` (tool manifest), and `t_c729ee06` (tests/docs).
This document defines the permission vocabulary for Hearth API keys used by
the MCP server and by `/api/v1/*`.

## 1. Summary of decisions

- Scopes are `<action>:<type>` strings with two actions (`read`, `write`) and
  a closed catalog of 37 datamodel object types (one per domain table or
  tightly coupled table group). `all` is the wildcard type.
- Every table in `src/server/db/schema/` is covered by at least one scope
  (section 3).
- **New keys default to read-only: `["read:all"]`.** Writing is always
  opt-in. Omitting `scopes` at creation yields `["read:all"]`; an explicitly
  empty array is rejected.
- `write:<type>` implies `read:<type>`. `write:all` implies `read:all`.
  `read:all` and `write:all` are stored literally and cover every current and
  future catalog type.
- Scopes are stored in the existing `api_tokens.scopes text[]` column as
  canonical `<action>:<type>` strings. A reversible migration normalizes
  legacy `read` / `write` values and adds non-empty / non-legacy constraints.
- Enforcement happens in the MCP protocol boundary before any tool handler or
  resource loader runs: `src/server/mcp/server.ts` calls
  `assertMcpScopes(actor, requiredScopes)` after input validation and before
  `TOOL_HANDLERS[name]` / `readResourcePayload`. A denied call performs no
  datamodel read or write.
- Denial is reported as `code: "insufficient_scope"` with the required and
  missing scope lists. On MCP tools it is a normal `isError: true` tool result
  with the JSON body below; on HTTP it is `403` with the same body.
- Existing keys keep working: legacy `read` behaves as `read:all`, legacy
  `write` behaves as `write:all` (which includes read). Legacy values are
  accepted by the runtime parser and normalized by migration.
- Scope never exceeds the user's own permissions. Role/membership checks and
  optional property binding in `api_tokens.property_id` still apply on top of
  scopes.

## 2. Why this granularity

The datamodel is property-centric: nearly every domain row has a non-null
`property_id` and is reached through `requirePropertyAccess` /
`getEffectiveRole`. Record narrowing is already expressed by:

1. the user's property membership and role (`owner` / `editor` / `viewer` or
   app admin), and
2. an API key's optional `property_id` binding.

The only natural additional axis for a key is **what kind of object it may
touch and whether it may read or mutate that kind**. Per-record allowlists
would duplicate `property_id` binding, and per-field scopes do not map cleanly:
`items.metadata`, `items.custom_fields`, and `dataset_rows.data` are open
JSONB blobs, and most fields share one row-level authorization path.

Therefore v1 defines scopes at `(action, object type)` granularity plus the
existing property binding. No per-record or per-field scopes are defined.
This is a deliberate, testable boundary, not an omission.

## 3. Datamodel object types and scope coverage

Canonical type names are snake_case identifiers used in scope strings. Every
table in `src/server/db/schema/` is listed exactly once. The `user` scope
covers the four Better Auth tables because sessions/accounts/verification are
authentication internals of a user account; `system` has no table and covers
the derived system-status resource.

| Scope type | Table(s) covered | Domain / notes |
| --- | --- | --- |
| `user` | `user`, `session`, `account`, `verification` | Account, own sessions, admin user management. Secrets remain redacted. |
| `property` | `properties` | Homes and portfolio summaries. |
| `property_member` | `property_members` | Per-property membership roles. |
| `invitation` | `invitations` | Invite links and status. |
| `api_token` | `api_tokens` | API key metadata/administration. Never returns hashes. |
| `location` | `locations` | Per-property location hierarchy. |
| `category` | `item_categories` | Per-property item categories. |
| `item` | `items` | Inventory items, including `items.metadata` / `custom_fields`. |
| `item_link` | `item_links` | Relations between items. |
| `item_room_link` | `item_room_links` | Item ↔ room catalog links. |
| `field_definition` | `item_field_definitions` | Custom item field schema. |
| `maintenance_plan` | `maintenance_plans` | Scheduled upkeep plans. |
| `maintenance_log` | `maintenance_logs` | Completed maintenance records. |
| `loan` | `item_loans` | Item loans and returns. |
| `project` | `projects` | Projects and budgets. |
| `task` | `tasks` | Project tasks. |
| `expense` | `project_expenses` | Project actual spend. |
| `metric` | `metrics` | Metric definitions. |
| `metric_reading` | `metric_readings` | Metric readings / series. |
| `dataset` | `datasets` | Dataset definitions and column schemas. |
| `dataset_row` | `dataset_rows` | Dataset row JSON. |
| `room` | `rooms` | Room design catalog entries. |
| `room_project` | `room_projects` | Room ↔ project links. |
| `room_media` | `room_media_assets` | Room photos/attachments metadata. |
| `room_change` | `room_changes` | Room ideas/changes. |
| `pet` | `pets` | Pet profiles (account-level, not property-bound). |
| `pet_weight` | `pet_weight_entries` | Pet weight history. |
| `pet_health` | `pet_health_records` | Pet health records. |
| `pet_vaccination` | `pet_vaccinations` | Pet vaccination records. |
| `pet_insurance` | `pet_insurance_policies` | Pet insurance policies. |
| `pet_emergency_vet` | `pet_emergency_vets` | Emergency vet contacts. |
| `pet_handling` | `pet_handling_instructions` | Pet handling notes. |
| `pet_file` | `pet_files` | Pet file metadata. |
| `share_booklet` | `share_booklets` | Saved share-booklet drafts. |
| `attachment` | `attachments` | Polymorphic attachment metadata for item, loan, maintenance log, project, task, expense, metric, dataset row. |
| `audit` | `audit_events` | Audit trail (read; writes are side effects of mutations). |
| `system` | none (derived) | `getSystemStatus()` non-secret configuration summary. |

Coverage check: 39 tables mapped to 36 table-backed types + `system` = **37
types**, each with both `read:<type>` and `write:<type>` valid. No table is
outside the catalog.

### Key relationships used by scope checks

- `properties` 1:N `locations`, `item_categories`, `items`, `maintenance_plans`,
  `maintenance_logs`, `item_loans`, `projects`, `tasks`, `project_expenses`,
  `metrics`, `metric_readings`, `datasets`, `dataset_rows`, `rooms`,
  `room_changes`, `attachments`, `audit_events`, `share_booklets`.
- `items` 1:N `maintenance_plans`, `maintenance_logs`, `item_loans`,
  `item_links`; `maintenance_logs` optionally reference a plan; archiving an
  item archives its plans.
- `projects` 1:N `tasks` and `project_expenses`; expenses optionally reference a
  task and an attachment.
- `metrics` 1:N `metric_readings`; `datasets` 1:N `dataset_rows`.
- `rooms` 1:N `room_changes`, `room_media_assets`, `room_projects`;
  `room_projects` points at an internal project or external URL.
- `attachments` and `audit_events` are polymorphic (`entity_type` + `entity_id`).
- Pets are account-level and have no `property_id`; child pet tables cascade
  from `pets`. Property-bound tokens are rejected by pet services.
- Better Auth `user` 1:N `session` / `account`; `api_tokens` and
  `property_members` reference a user.

## 4. Scope grammar and semantics

### 4.1 Grammar

```
scope   := action ":" type
action  := "read" | "write"
type    := "all" | scope_type
scope_type := [a-z][a-z0-9_]{0,39}   ; must be in SCOPE_TYPES (37 names above)
```

- Input is trimmed and lower-cased before validation; stored values are
  lowercase canonical strings.
- A scope string must match `^(read|write):(all|[a-z][a-z0-9_]{0,39})$` and
  its type must be `all` or one of the 37 `SCOPE_TYPES`.
- Duplicate scopes are removed while preserving first-seen order.
- Maximum 128 scope entries per key (74 distinct combinations exist today).
- Unknown types are rejected when creating/updating a key. At read time,
  unknown/unparseable stored entries are ignored (forward compatibility); a
  token with no recognized scopes left fails MCP startup.

### 4.2 Meanings

| Held scope | Grants |
| --- | --- |
| `read:<type>` | Read operations on that type. |
| `write:<type>` | All mutating operations on that type, **and** read on that type. |
| `read:all` | Read on every type in `SCOPE_TYPES`, including types added in future releases. |
| `write:all` | Read and write on every type, including future types. |

- Read check for `type`: pass if the key holds `read:<type>`, `write:<type>`,
  `read:all`, or `write:all`.
- Write check for `type`: pass if the key holds `write:<type>` or `write:all`.
- `write:all` implies `read:all`; holding only `write:all` satisfies every
  read check.
- Wildcards are stored literally (`read:all`, `write:all`); they are not
  expanded at creation time, so future catalog types are automatically
  covered by an `all` key.
- Scope checks are **all-of** for composed tools: if a tool returns data of
  several types, the key must hold every listed read scope (or a wildcard).
  This prevents a type-scoped key from receiving data of a type it was not
  granted. Detailed per-tool requirements are in section 6.2.

### 4.3 Interaction with roles and property binding

Effective permission for a request is the intersection of:

1. the token owner's account role (`user` or `admin`),
2. property membership/role (`owner`/`editor`/`viewer`, or implicit admin),
3. the token's `property_id` binding (when set), and
4. the token's scopes.

A scope never grants more than the user already has. For example a
`write:item` key held by a `viewer` still cannot create items; an app-admin
user's property-bound key still only sees the bound property; a key with
`read:user` cannot read secrets because the existing scrubbers and redaction
rules still apply. Admin-only resources also keep their `actor.isAdmin` check.

## 5. Defaults

### 5.1 Newly issued keys

- **Default scope set: `["read:all"]`.** Read-only is the default for both the
  UI and the API.
- If `POST /api/v1/tokens` omits `scopes` (or sends `null`/`undefined`), the
  service stores `["read:all"]`.
- An explicitly empty array `[]` is invalid (`400 validation_error`, issue on
  `scopes`: "Pick at least one scope, or omit scopes for read-only.").
- Write access is never implicit. To grant write, the creator must include one
  or more `write:<type>` or `write:all` entries (or a legacy `write` alias,
  normalized to `write:all`). The UI defaults the access control to "Read
  only"; switching to write requires an explicit selection.
- Adding a `write:<type>` alone is allowed but grants only read+write for that
  type, not other types. For a read-everything-plus-write-one-type key, the
  creator sends `["read:all", "write:<type>"]`.

### 5.2 Missing scopes field in stored records

A stored row with an empty `scopes` array (possible only from manual data
editing or a pre-migration bug) is treated as having no permissions: it can
authenticate but every scoped MCP call is denied with `insufficient_scope`,
and MCP startup rejects a token with no recognized scopes. New rows cannot be
empty because of the migration constraint and creation validation.

## 6. Storage schema and migration

### 6.1 Type and module layout

Add the shared vocabulary in `src/server/auth/scopes.ts`:

```ts
export const SCOPE_TYPES = [ /* the 37 names in section 3 */ ] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];
export type ScopeAction = "read" | "write";
export type ApiTokenScope = `${ScopeAction}:${ScopeType | "all"}`;
export const LEGACY_SCOPES = ["read", "write"] as const; // accepted on input/read, never stored post-migration
```

Use `ApiTokenScope` as the type of `apiTokens.scopes` in
`src/server/db/schema/properties.ts` and `Actor.token.scopes` in
`src/server/auth/types.ts`. MCP-specific mapping and enforcement live
separately in `src/server/mcp/scopes.ts` (section 7).

No column is added or renamed. `api_tokens.scopes` remains
`text[] NOT NULL`; canonical strings are validated in
`src/server/services/tokens.ts` and constrained in the database as below.

### 6.2 Migration `drizzle/0008_mcp_key_scopes.sql`

```sql
-- Normalize legacy coarse scopes to canonical v2 scope strings.
UPDATE "api_tokens" AS t
SET "scopes" = ARRAY(
  SELECT DISTINCT CASE s
    WHEN 'read'  THEN 'read:all'
    WHEN 'write' THEN 'write:all'
    ELSE s
  END
  FROM unnest(t."scopes") AS s
  ORDER BY 1
)
WHERE t."scopes" && ARRAY['read', 'write']::text[];
--> statement-breakpoint
ALTER TABLE "api_tokens"
  ADD CONSTRAINT "api_tokens_scopes_nonempty_check"
  CHECK (cardinality("scopes") > 0);
--> statement-breakpoint
ALTER TABLE "api_tokens"
  ADD CONSTRAINT "api_tokens_scopes_not_legacy_check"
  CHECK (NOT ("scopes" && ARRAY['read', 'write']::text[]));
```

- Rows that are already canonical are untouched.
- `["read"]` becomes `["read:all"]`; `["write"]` becomes `["write:all"]`;
  `["read","write"]` becomes `["read:all","write:all"]`.
- The non-legacy constraint guarantees no legacy alias remains after migration.
  The app validates the full grammar and known types before insert/update; the
  DB constraint is the backstop for empty and legacy rows.

Reversible down migration `drizzle/rollbacks/0008_mcp_key_scopes.down.sql`:

```sql
ALTER TABLE "api_tokens"
  DROP CONSTRAINT IF EXISTS "api_tokens_scopes_not_legacy_check";
--> statement-breakpoint
ALTER TABLE "api_tokens"
  DROP CONSTRAINT IF EXISTS "api_tokens_scopes_nonempty_check";
--> statement-breakpoint
UPDATE "api_tokens" AS t
SET "scopes" = ARRAY(
  SELECT DISTINCT CASE
    WHEN s LIKE 'write:%' OR s = 'write' THEN 'write'
    WHEN s LIKE 'read:%' OR s = 'read' THEN 'read'
    ELSE s
  END
  FROM unnest(t."scopes") AS s
  ORDER BY 1
)
WHERE EXISTS (SELECT 1 FROM unnest(t."scopes") AS s WHERE s LIKE '%:%')
   OR t."scopes" && ARRAY['read', 'write']::text[];
```

The down migration is intentionally lossy for per-type scopes (a v1 key can
only express coarse read/write): any `read:*` or `write` maps to `read`, and
any `write:*` maps to `write`; if both kinds are present both legacy values
survive. Document this in the migration note. Apply/rollback/re-apply must be
tested as part of `t_dcd6da7f`.

### 6.3 Deploy order

1. Ship application code that accepts both canonical and legacy values in
   `normalizeStoredScopes` / `normalizeNewScopes`.
2. Run the migration.
3. Old clients may continue to send `["read"]`/`["write"]` on creation; the
   service canonicalizes before insert.

For rollback, run the down migration before rolling back to an app version
that only understands `read`/`write`, or keep the dual-accepting release
deployed.

### 6.4 Creation API and UI contract

- `src/server/validation/tokens.ts`: `tokenScopeSchema` becomes a string schema
  matching the grammar plus catalog membership; `scopes` becomes optional with
  default `["read:all"]`, max 128, min 1 when present. Legacy `read`/`write`
  remain accepted on input and canonicalize to `read:all`/`write:all`.
- `createTokenKey` normalizes scopes before insert and records canonical scopes
  in the `token.create` audit diff. `listTokenKeys` returns canonical scopes.
- Settings UI: access defaults to read-only and submits `["read:all"]`; write
  is an explicit opt-in checkbox/selector per type (with "all types" =
  `write:all`). The key list summarizes scopes (e.g. "Read all", "Read all +
  write items").
- `evaluateAccess` (`src/server/services/authorization.ts`) and
  `requirePetAccess` (`src/server/services/pets/authorization.ts`) call the
  shared scope helper instead of `scopes.includes("read"/"write")`:
  - coarse read passes if the key has any read scope or any write scope
    (write implies read);
  - coarse write passes if the key has any write scope.
  This keeps existing `/api/v1/*` and pet routes behavior-compatible with both
  legacy and canonical values. Per-type enforcement on HTTP routes is not
  added by this design; MCP is the typed enforcement boundary.

## 7. Enforcement point in the request path

### 7.1 Authoritative MCP check

All MCP tool and resource requests are enforced in
`src/server/mcp/server.ts` at the protocol boundary, **before any handler or
service call**:

**Tool call path** (`CallToolRequestSchema` handler):

1. `validateToolInput(name, arguments)` — pure schema validation, no DB.
2. If invalid → existing `validation_error` result.
3. Resolve `handler = TOOL_HANDLERS[name]`; if missing → existing
   `validation_error` result.
4. `assertMcpScopes(actor, TOOL_REQUIRED_SCOPES[name])` — throws
   `InsufficientScopeError` on missing scopes. Place steps 4–5 inside the
   existing `try` block so the error is caught and returned via `mapError` →
   `errorResult`; the assert runs before the handler is invoked.
5. Only after step 4 passes: `await handler(actor, validation.value)` →
   existing services → `requirePropertyAccess` / role checks as defense in
   depth.
6. Scrub and return.

**Resource read path** (`ReadResourceRequestSchema` handler):

1. Resolve the URI to required scopes via `requiredScopesForResource(uri)`.
   Unknown URIs get the existing `not_found`.
2. `assertMcpScopes(actor, requiredScopes)` **before** `readResourcePayload`.
3. Only after step 2 passes: `await readResourcePayload(actor, uri)`; the
   `actor.isAdmin` check for `hearth://system/status` remains inside the
   loader.

Consequences:

- A denied call executes no SQL and reads/writes no datamodel rows.
- Denial does not reveal whether a property/record exists: the scope check
  uses only the tool/URI and the key's scopes.
- Scope checks never replace property/role authorization; both must pass.
- New handlers must add their tool name to `TOOL_REQUIRED_SCOPES` (typed as
  `Record<ToolName, readonly ApiTokenScope[]>`, plus a test asserting every
  definition in `TOOL_DEFINITIONS` has an entry). Unknown keys in the map or
  missing entries fail closed.
- Tool discovery (`tools/list`, `resources/list`, `resources/templates/list`)
  is not filtered by scope; it returns the static surface, and unauthorized
  calls are denied at call time with `insufficient_scope`. This keeps the list
  stable across clients and matches the audited tool manifest.

### 7.2 Startup check (`resolveMcpActor`)

`src/server/mcp/auth.ts` currently rejects a token unless it contains literal
`read` or `write`. Replace that with:

- normalize stored scopes (accepting legacy aliases),
- if no recognized scope remains → throw `McpAuthError` ("HEARTH_API_TOKEN has
  no valid scopes. Create a new key in Settings → API token keys.") and exit
  non-zero (existing `main.ts` exit code 1),
- otherwise start the server with the canonical scopes on `actor.token.scopes`.

A read-only key must start successfully so it can serve read tools and receive
`insufficient_scope` only when it calls a tool it cannot use. Missing/invalid/
revoked/expired/banned tokens continue to fail startup as today.

### 7.3 Tool → required scopes

`TOOL_REQUIRED_SCOPES` for the current v1 read surface (all-of arrays):

| Tool | Required scopes |
| --- | --- |
| `list_properties` | `read:property`, `read:property_member`, `read:item` (member count and item count/value are derived) |
| `get_overview` | `read:property`, `read:property_member`, `read:item`, `read:maintenance_plan`, `read:loan`, `read:project`, `read:task`, `read:audit` (includes `read:property_member` because the audited merge of `list_properties` returns member counts) |
| `search_items` | `read:item` |
| `get_item` | `read:item`, `read:loan`, `read:maintenance_plan`, `read:maintenance_log` |
| `list_maintenance` | `read:maintenance_plan` |
| `list_maintenance_logs` | `read:maintenance_log` |
| `list_loans` | `read:loan` |
| `list_projects` | `read:project` |
| `get_project` | `read:project`, `read:task`, `read:expense` |
| `list_metrics` | `read:metric` |
| `get_metric_data` | `read:metric`, `read:metric_reading` |
| `list_datasets` | `read:dataset` |
| `query_dataset` | `read:dataset`, `read:dataset_row` |
| `list_attachments` | `read:attachment` |
| `list_audit_events` | `read:audit` |
| `get_insurance_report` | `read:item`, `read:attachment` (missing-document counts read attachment presence) |

Resources:

| Resource URI | Required scopes |
| --- | --- |
| `hearth://properties/{propertyId}/taxonomy` | `read:location`, `read:category`, `read:field_definition` |
| `hearth://system/status` | `read:system` (plus existing `actor.isAdmin`) |

All current tools are reads; `read:all` satisfies every row. If `t_c13bcec9`
merges or removes tools, the same per-entry scope declaration rule applies:
each KEEP/MERGE tool must have an explicit entry, and removed tools have no
entry. `get_overview` is intentionally all-of over every type it summarizes; a
key with only `read:item` cannot call it and must use `search_items` instead.

### 7.3.1 Alignment with `docs/mcp/tool-audit.md`

The audit (`t_7ebb74e9`) proposes three surface changes that affect the table
above; the names in this document's section 3 are normative where the audit's
"Scope gate" column uses informal labels (`read:items`, `read:properties`,
`read:loans`, `read:maintenance`, `read:finance`: read these as the singular
scope types defined here, with finance values covered by `read:item` and
`read:expense`, since v1 has no field-level scopes):

- `list_properties` merges into `get_overview`; `get_overview` already
  requires the union including `read:property_member`, `read:item` and
  `read:audit`.
- `list_maintenance_logs` merges into `list_maintenance` with
  `view: "plans" | "logs"`; the merged tool requires both
  `read:maintenance_plan` and `read:maintenance_log` (all-of rule).
- `hearth://system/status` is proposed for removal; if retained it requires
  `read:system` plus `actor.isAdmin`, and if removed the `system` scope type
  stays in the catalog for future derived/admin resources.
- The `list_properties` row remains in the table for the pre-audit surface and
  documents the scopes the merged `get_overview` inherits.

### 7.4 Write tools (when added)

Every mutating tool declares `write:<type>` for each type it creates, updates,
archives, or deletes, and `read:<type>` for any type it only reads. Because
`write:<type>` implies `read:<type>`, a mutating tool does not also list
`read` for types it mutates. Representative expected declarations:

| Tool (illustrative) | Required scopes |
| --- | --- |
| `create_item` / `update_item` / `archive_item` | `write:item` |
| `create_loan` / `return_loan` | `write:loan`, `write:item` (loan status updates item status) |
| `log_maintenance` | `write:maintenance_log`, `write:maintenance_plan` |
| `create_project` / `create_task` / `record_expense` | `write:project` / `write:task` / `write:expense` |
| `add_metric_reading` | `write:metric_reading` |
| `update_dataset_row` | `write:dataset_row` |

The enforcement point and error shape are identical for read and write tools.

## 8. Error semantics

### 8.1 Error type and code

Add `InsufficientScopeError extends AppError` with `status = 403` and
`code = "INSUFFICIENT_SCOPE"`, carrying `requiredScopes: string[]` and
`missingScopes: string[]`. Add `"insufficient_scope"` to `McpErrorCode`.

### 8.2 MCP tool denial

A tool call with missing scopes returns a **successful JSON-RPC response**
whose result has `isError: true` and one JSON text block:

```json
{
  "isError": true,
  "content": [
    {
      "type": "text",
      "text": "{\"error\":{\"code\":\"insufficient_scope\",\"message\":\"This API key doesn't have permission to create items. It needs write:item.\",\"required_scopes\":[\"write:item\"],\"missing_scopes\":[\"write:item\"]}}"
    }
  ]
}
```

`errorPayload`/`McpErrorInfo` are extended so `required_scopes` and
`missing_scopes` appear only for scope denials; existing error codes and
messages are unchanged. The message is calm household language naming the
needed capability, never a token value or hash.

### 8.3 MCP resource denial

The `ReadResourceRequestSchema` catch path keeps its current `McpError` with
`ErrorCode.InvalidParams` (`-32602`), JSON message and `data` containing the
same `{ "error": { ... } }` body. There is no HTTP status over stdio; the
logical status is `403`, mapped consistently for HTTP clients below.

### 8.4 HTTP denial (`/api/v1/*` and a future Streamable HTTP MCP endpoint)

If a scoped key is denied on an HTTP route (including an `InsufficientScopeError`
from a shared service check), respond `403 Forbidden` with:

```json
{
  "error": {
    "code": "insufficient_scope",
    "message": "This API key doesn't have permission to create items. It needs write:item.",
    "required_scopes": ["write:item"],
    "missing_scopes": ["write:item"]
  }
}
```

Add `INSUFFICIENT_SCOPE: "insufficient_scope"` to `ERROR_CODES` in
`src/server/http/api.ts` and `CODE_MAP` in `src/server/http/response.ts`, and
include the two scope arrays in their envelopes. When a `WWW-Authenticate`
header is applicable (Bearer auth), set
`WWW-Authenticate: Bearer error="insufficient_scope", scope="write:item"`.
`x-request-id` remains present.

### 8.5 Startup denial

Missing `HEARTH_API_TOKEN`, unknown/revoked/expired token, banned owner, or a
token whose stored scopes contain no recognized scope: write a plain message to
stderr and exit with code `1` before serving any JSON-RPC. A valid token with
insufficient scope for a particular tool does **not** fail startup; it fails
that call with `insufficient_scope`.

### 8.6 Logging and non-leakage

- Denial logs (stderr only) include `tool` or `uri`, `actorUserId`,
  `errorCode: "insufficient_scope"`, `missing_scopes`, and duration; never the
  raw token, authorization header, or payload.
- Denial happens before handler execution, so no records are loaded and no
  existence oracle is exposed. The error for a missing scope is identical
  whether or not the target property/record exists.

## 9. Backward compatibility for existing keys

| Stored legacy value | Runtime interpretation | After migration (stored) | Behavior |
| --- | --- | --- | --- |
| `["read"]` | `["read:all"]` | `["read:all"]` | All read tools allowed; all writes denied. Same as before. |
| `["write"]` | `["write:all"]` | `["write:all"]` | Reads allowed (write implies read) and all writes allowed. Same as before. |
| `["read","write"]` | `["read:all","write:all"]` | `["read:all","write:all"]` | Same as before. |
| any absent/unknown entry | ignored | unchanged | Forward-compatible; if nothing recognized, token has no permissions. |

- Token hashing, prefix, expiry, revocation, last-used stamping, property
  binding, and user-ban revocation are unchanged.
- The runtime parser in `src/server/auth/scopes.ts` accepts legacy `read` and
  `write` anywhere stored scopes are consumed, so existing unit tests that
  construct `Actor.token.scopes = ["read"]` or `["write"]` continue to work
  and a rolling deploy is safe before the migration runs.
- `/api/v1/*` and pet authorization accept canonical strings through the shared
  helper, preserving legacy behavior for coarse reads/writes. A legacy `write`
  key migrated to `write:all` keeps the same access on every route.
- Existing keys are not re-issued; raw token values never change. Only the
  stored scope array representation changes on first use/migration.
- Newly issued keys default to `["read:all"]`; the UI's previous default was
  also read-only, so default behavior is preserved while the vocabulary
  becomes explicit.

## 10. Worked examples

### 10.1 Read-only key

Create with defaults (scopes omitted):

```http
POST /api/v1/tokens
Content-Type: application/json

{ "name": "claude-desktop", "propertyId": "11111111-1111-4111-8111-111111111111" }
```

```json
{
  "token": "hsk_...",
  "key": {
    "id": "...",
    "name": "claude-desktop",
    "scopes": ["read:all"],
    "propertyId": "11111111-1111-4111-8111-111111111111",
    "status": "active"
  }
}
```

- `search_items`, `get_item`, `list_projects`, `list_audit_events`, and every
  other v1 read tool succeed (subject to the user's property role).
- If a write tool is called, e.g. `create_item` requires `write:item`:

```json
{
  "isError": true,
  "content": [{
    "type": "text",
    "text": "{\"error\":{\"code\":\"insufficient_scope\",\"message\":\"This API key doesn't have permission to create items. It needs write:item.\",\"required_scopes\":[\"write:item\"],\"missing_scopes\":[\"write:item\"]}}"
  }]
}
```

No item is created; the handler never runs.

### 10.2 Write-scoped key limited to inventory items

```http
POST /api/v1/tokens
Content-Type: application/json

{
  "name": "inventory-bot",
  "scopes": ["read:all", "write:item"],
  "propertyId": "11111111-1111-4111-8111-111111111111"
}
```

- `create_item`, `update_item`, `archive_item` pass the scope check
  (`write:item` implies read of items) and then the service checks that the
  owner is at least an editor on the bound property.
- `create_project` is denied with `required_scopes: ["write:project"]`.
- All read tools remain allowed because of `read:all`.
- A narrower key `["read:item", "write:item"]` may call `search_items` but
  gets `insufficient_scope` on `list_projects` (needs `read:project`) and on
  `get_item` (needs `read:loan`, `read:maintenance_plan`,
  `read:maintenance_log` as well), demonstrating the all-of rule for composed
  tools.

## 11. Acceptance checklist for downstream implementation

- **`t_dcd6da7f` (enforcement):** add `src/server/auth/scopes.ts` catalog and
  parser; add `src/server/mcp/scopes.ts` with `hasScope`, `TOOL_REQUIRED_SCOPES`,
  `requiredScopesForResource`, `assertMcpScopes`; call it in
  `server.ts` before handlers; normalize in `verifyApiToken` and
  `resolveMcpActor`; add `InsufficientScopeError` and error mapping; generate
  migration `0008` + rollback and add constraints; update
  `evaluateAccess`/`requirePetAccess`; unit tests cover allow/deny read/write
  for at least `item` and `project`, legacy compatibility, and startup rules.
- **`t_c13bcec9` (tool manifest):** every KEEP/MERGE tool in the audit gets an
  entry in `TOOL_REQUIRED_SCOPES`; removed tools get no entry and no dangling
  references.
- **`t_c729ee06` (tests/docs):** end-to-end tests for read-only vs scoped-write
  keys, default scopes, error body/status, and migration; user docs updated
  with the examples in section 10 and the migration note in section 9.

Definition of done for the model: every table above is covered by a scope
type; the only authoritative enforcement point for tool/resource calls is
`src/server/mcp/server.ts` before handler dispatch; denial is always
`insufficient_scope` with 403-equivalent semantics and no data access; defaults
are unambiguously `["read:all"]`; legacy keys behave identically to before.
