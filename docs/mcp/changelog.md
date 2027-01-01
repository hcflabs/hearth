# Hearth MCP surface changelog

## 2026-12-31 — Scoped keys enforced; guarded write tools

- **Per-key scopes enforced at the MCP boundary.** All tools and resources
  declare required `read:<type>`/`write:<type>` scopes in
  `src/server/mcp/scopes.ts`; denials return `insufficient_scope` with
  `required_scopes` and `missing_scopes` before any handler or query runs. New
  keys default to `["read:all"]`; legacy `read`/`write` keys normalize to
  `read:all`/`write:all` via migration `0008`.
- **Added guarded write tools.** `create_item` (`write:item`), `update_item`
  (`write:item`), `archive_item` (`write:item`), and `create_project`
  (`write:project`). They are thin adapters over the existing services, so role,
  property-binding, validation, and audit behavior is unchanged.
- **User docs.** [`docs/mcp-server.md`](../mcp-server.md) now documents key
  creation, per-type scopes, defaults, the `insufficient_scope` error body, and
  the legacy-key migration note, with read-only and write-scoped examples.

## 2026-12-31 — Prune and consolidate tools per audit

Applied the KEEP/MERGE/REMOVE verdicts from
[`tool-audit.md`](tool-audit.md) and the scope catalog in
[`api-key-scopes.md`](api-key-scopes.md).

### Removed and replaced

- **Removed `list_properties`** — replaced by `get_overview` portfolio mode
  (omit `property_id`). The portfolio property list now includes `role`,
  `memberCount`, address fields, `inventoryCount` and `totalValueCents`.
- **Removed `list_maintenance_logs`** — replaced by `list_maintenance` with
  `view: "logs"` (`view: "plans"` remains the default and keeps `filter`).
- **Removed resource `hearth://system/status` (`system_status`)** — no MCP
  replacement; `/admin/system` remains the UI source for the same non-secret
  configuration summary.
- **Removed dead enum choices** — `list_loans.status = "all"` (omit `status`),
  `list_maintenance.filter = "all"` (omit `filter`), and
  `get_insurance_report.group_by = "currency"` (`totalsByCurrency` already
  reports per-currency totals).

### Tightened

- `list_audit_events.entity_type` now validates against the `AuditEntityType`
  enum instead of accepting arbitrary strings, and `actor_id` is validated as a
  UUID.
- `get_metric_data` documents that `bucket` applies only to `view: "series"`
  and `limit` only to `view: "readings"`.
- `get_overview` documents that `recentAudit` is present only in single-property
  mode, not in portfolio mode.

### Scopes

- Every remaining tool declares its required scopes in `TOOL_REQUIRED_SCOPES`
  (`src/server/mcp/scopes.ts`); the pruned `list_maintenance` requires both
  `read:maintenance_plan` and `read:maintenance_log`. Removed tools have no
  scope entry. The `system` scope type remains in the catalog for future
  derived resources.
