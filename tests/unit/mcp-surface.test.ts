import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/http/errors";
import { errorResult, mapError } from "@/server/mcp/errors";
import { RESOURCE_TEMPLATES, RESOURCES, TOOL_DEFINITIONS } from "@/server/mcp/schemas";
import {
  requiredScopesForResource,
  requiredScopesForTool,
  TOOL_REQUIRED_SCOPES,
} from "@/server/mcp/scopes";
import { scrubSecrets } from "@/server/mcp/scrub";
import { validateToolInput } from "@/server/mcp/validate";

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
const CREATE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};
const UPDATE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
const ARCHIVE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
};

const EXPECTED_TOOLS = [
  "get_overview",
  "search_items",
  "get_item",
  "list_maintenance",
  "list_loans",
  "list_projects",
  "get_project",
  "list_metrics",
  "get_metric_data",
  "list_datasets",
  "query_dataset",
  "list_attachments",
  "list_audit_events",
  "get_insurance_report",
  "create_item",
  "update_item",
  "archive_item",
  "create_project",
];

const REMOVED_TOOLS = [
  "list_properties",
  "list_maintenance_logs",
  "system_status",
];

const WRITE_ANNOTATIONS: Record<string, unknown> = {
  create_item: CREATE_ANNOTATIONS,
  update_item: UPDATE_ANNOTATIONS,
  archive_item: ARCHIVE_ANNOTATIONS,
  create_project: CREATE_ANNOTATIONS,
};

describe("MCP tool surface", () => {
  it("exposes exactly the 18 tools from the spec with per-tool annotations", () => {
    expect(TOOL_DEFINITIONS.map((tool) => tool.name)).toEqual(EXPECTED_TOOLS);
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.annotations).toEqual(WRITE_ANNOTATIONS[tool.name] ?? READ_ONLY_ANNOTATIONS);
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
  });

  it("exposes no removed tools or resource", () => {
    for (const removed of REMOVED_TOOLS) {
      expect(TOOL_DEFINITIONS.map((tool) => tool.name)).not.toContain(removed);
    }
    expect(Object.keys(TOOL_REQUIRED_SCOPES)).not.toEqual(
      expect.arrayContaining(["list_properties", "list_maintenance_logs", "system_status"]),
    );
  });

  it("exposes only the taxonomy resource template (system status removed)", () => {
    expect(RESOURCES).toEqual([]);
    expect(RESOURCE_TEMPLATES.map((template) => template.uriTemplate)).toEqual([
      "hearth://properties/{propertyId}/taxonomy",
    ]);
    expect(RESOURCE_TEMPLATES[0]?.name).toBe("property_taxonomy");
  });
});

describe("MCP input validation", () => {
  it("rejects unknown fields and invalid formats with structured issues", () => {
    const result = validateToolInput("search_items", {
      property_id: "not-a-uuid",
      extra: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.property_id).toBeTruthy();
      expect(result.issues.extra).toBeTruthy();
    }
  });

  it("applies schema defaults before handlers run", () => {
    const result = validateToolInput("search_items", {
      property_id: "00000000-0000-4000-8000-000000000001",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toMatchObject({ page: 1, limit: 50, sort: "-updatedAt" });
    }
  });

  it("rejects missing required fields", () => {
    const result = validateToolInput("get_item", {});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.item_id).toBeTruthy();
  });

  it("rejects the removed dead enum choices", () => {
    const propertyId = "00000000-0000-4000-8000-000000000001";
    const loans = validateToolInput("list_loans", { property_id: propertyId, status: "all" });
    expect(loans.ok).toBe(false);
    if (!loans.ok) expect(loans.issues.status).toBeTruthy();

    const maintenance = validateToolInput("list_maintenance", {
      property_id: propertyId,
      filter: "all",
    });
    expect(maintenance.ok).toBe(false);
    if (!maintenance.ok) expect(maintenance.issues.filter).toBeTruthy();

    const insurance = validateToolInput("get_insurance_report", {
      property_id: propertyId,
      group_by: "currency",
    });
    expect(insurance.ok).toBe(false);
    if (!insurance.ok) expect(insurance.issues.group_by).toBeTruthy();
  });

  it("validates audit entity_type and actor_id against typed constraints", () => {
    const badEntity = validateToolInput("list_audit_events", { entity_type: "not a type" });
    expect(badEntity.ok).toBe(false);
    if (!badEntity.ok) expect(badEntity.issues.entity_type).toBeTruthy();

    const badActor = validateToolInput("list_audit_events", { actor_id: "actor-1" });
    expect(badActor.ok).toBe(false);
    if (!badActor.ok) expect(badActor.issues.actor_id).toBeTruthy();
  });

  it("accepts the merged maintenance view switch", () => {
    const propertyId = "00000000-0000-4000-8000-000000000001";
    const plans = validateToolInput("list_maintenance", { property_id: propertyId });
    expect(plans.ok).toBe(true);
    if (plans.ok) expect(plans.value).toMatchObject({ view: "plans" });

    const logs = validateToolInput("list_maintenance", {
      property_id: propertyId,
      view: "logs",
    });
    expect(logs.ok).toBe(true);
  });
});

describe("MCP required scope manifest", () => {
  it("declares scopes for every exposed tool and no removed tool", () => {
    expect(Object.keys(TOOL_REQUIRED_SCOPES).sort()).toEqual(
      TOOL_DEFINITIONS.map((tool) => tool.name).sort(),
    );
    expect(Object.keys(TOOL_REQUIRED_SCOPES)).toHaveLength(18);
    expect(requiredScopesForTool("list_properties")).toBeUndefined();
    expect(requiredScopesForTool("list_maintenance_logs")).toBeUndefined();
    expect(requiredScopesForTool("system_status")).toBeUndefined();
    for (const scopes of Object.values(TOOL_REQUIRED_SCOPES)) {
      expect(scopes.length).toBeGreaterThan(0);
      for (const scope of scopes) expect(scope).toMatch(/^(read|write):[a-z_]+$/);
    }
    expect(requiredScopesForTool("create_item")).toEqual(["write:item"]);
    expect(requiredScopesForTool("update_item")).toEqual(["write:item"]);
    expect(requiredScopesForTool("archive_item")).toEqual(["write:item"]);
    expect(requiredScopesForTool("create_project")).toEqual(["write:project"]);
  });

  it("requires all-of scopes for merged and composed tools", () => {
    expect(requiredScopesForTool("list_maintenance")).toEqual([
      "read:maintenance_plan",
      "read:maintenance_log",
    ]);
    expect(requiredScopesForTool("get_overview")).toEqual(
      expect.arrayContaining(["read:property", "read:property_member", "read:audit"]),
    );
    expect(requiredScopesForTool("get_item")).toEqual(
      expect.arrayContaining(["read:item", "read:loan", "read:maintenance_plan", "read:maintenance_log"]),
    );
  });

  it("gates the taxonomy template resource and has no system status resource", () => {
    expect(
      requiredScopesForResource("hearth://properties/11111111-1111-4111-8111-111111111111/taxonomy"),
    ).toEqual(["read:location", "read:category", "read:field_definition"]);
    expect(() => requiredScopesForResource("hearth://system/status")).toThrow();
  });
});

describe("MCP secret scrubbing", () => {
  it("drops secret-like keys at every depth while preserving normal fields", () => {
    const scrubbed = scrubSecrets({
      id: "1",
      tokenHash: "abc",
      nested: {
        password: "x",
        name: "ok",
        authorization: "Bearer y",
        items: [{ apiKey: "k", value: 2 }],
      },
    });
    expect(scrubbed).toEqual({ id: "1", nested: { name: "ok", items: [{ value: 2 }] } });
  });
});

describe("MCP errors", () => {
  it("maps AppError subclasses to spec codes and a clean JSON envelope", () => {
    const mapped = mapError(
      new ValidationError("Please check the highlighted fields.", { name: ["Required."] }),
    );
    expect(mapped.code).toBe("validation_error");
    expect(mapped.issues).toEqual({ name: ["Required."] });
    const result = errorResult(mapped);
    expect(result.isError).toBe(true);
    const first = result.content[0];
    const payload = JSON.parse(first && first.type === "text" ? first.text : "{}");
    expect(payload).toEqual({
      error: {
        code: "validation_error",
        message: "Please check the highlighted fields.",
        issues: { name: ["Required."] },
      },
    });
  });

  it("hides unknown error details as internal", () => {
    const mapped = mapError(new Error("connect ECONNREFUSED postgresql://user:pass@host"));
    expect(mapped).toEqual({
      code: "internal",
      message: "Something went wrong on our side. Try again.",
    });
  });
});
