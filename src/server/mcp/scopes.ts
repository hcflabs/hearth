import type { Actor } from "@/server/auth/types";
import {
  assertScopes,
  hasApiTokenScope,
  scopeDeniedMessage,
  type ApiTokenScope,
} from "@/server/auth/scopes";
import { NotFoundError } from "@/server/http/errors";
export { scopeDeniedMessage };

export type ToolName =
  | "get_overview"
  | "search_items"
  | "get_item"
  | "list_maintenance"
  | "list_loans"
  | "list_projects"
  | "get_project"
  | "list_metrics"
  | "get_metric_data"
  | "list_datasets"
  | "query_dataset"
  | "list_attachments"
  | "list_audit_events"
  | "get_insurance_report"
  | "create_item"
  | "update_item"
  | "archive_item"
  | "create_project";

/**
 * All-of scope requirements for every MCP tool in docs/mcp/api-key-scopes.md.
 * Every definition in TOOL_DEFINITIONS must have an explicit entry; unknown or
 * missing entries fail closed at call time. Removed tools have no entry.
 */
export const TOOL_REQUIRED_SCOPES: Readonly<Record<ToolName, readonly ApiTokenScope[]>> = {
  get_overview: [
    "read:property",
    "read:property_member",
    "read:item",
    "read:maintenance_plan",
    "read:loan",
    "read:project",
    "read:task",
    "read:audit",
  ],
  search_items: ["read:item"],
  get_item: ["read:item", "read:loan", "read:maintenance_plan", "read:maintenance_log"],
  list_maintenance: ["read:maintenance_plan", "read:maintenance_log"],
  list_loans: ["read:loan"],
  list_projects: ["read:project"],
  get_project: ["read:project", "read:task", "read:expense"],
  list_metrics: ["read:metric"],
  get_metric_data: ["read:metric", "read:metric_reading"],
  list_datasets: ["read:dataset"],
  query_dataset: ["read:dataset", "read:dataset_row"],
  list_attachments: ["read:attachment"],
  list_audit_events: ["read:audit"],
  get_insurance_report: ["read:item", "read:attachment"],
  create_item: ["write:item"],
  update_item: ["write:item"],
  archive_item: ["write:item"],
  create_project: ["write:project"],
};

/** True when the held scopes satisfy one required canonical scope. */
export function hasScope(scopes: unknown, required: ApiTokenScope): boolean {
  return hasApiTokenScope(scopes, required);
}

export function requiredScopesForTool(name: string): readonly ApiTokenScope[] | undefined {
  const table = TOOL_REQUIRED_SCOPES as Readonly<
    Record<string, readonly ApiTokenScope[] | undefined>
  >;
  return table[name];
}

export function requiredScopesForResource(uri: string): readonly ApiTokenScope[] {
  if (/^hearth:\/\/properties\/[^/]+\/taxonomy$/.test(uri)) {
    return ["read:location", "read:category", "read:field_definition"];
  }
  throw new NotFoundError("We couldn't find that resource.");
}

/**
 * Authoritative MCP scope check. Session actors (no token) are not scope
 * limited. Throws InsufficientScopeError before any handler or resource loader
 * runs; unknown/missing requirements fail closed.
 */
export function assertMcpScopes(
  actor: Actor,
  requiredScopes: readonly ApiTokenScope[] | undefined,
): void {
  assertScopes(actor, requiredScopes, "This API key doesn't have permission to use this tool.");
}
