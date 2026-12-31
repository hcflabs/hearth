import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/http/errors";
import { errorResult, mapError } from "@/server/mcp/errors";
import { RESOURCE_TEMPLATES, RESOURCES, TOOL_DEFINITIONS } from "@/server/mcp/schemas";
import { scrubSecrets } from "@/server/mcp/scrub";
import { validateToolInput } from "@/server/mcp/validate";

const EXPECTED_TOOLS = [
  "list_properties",
  "get_overview",
  "search_items",
  "get_item",
  "list_maintenance",
  "list_maintenance_logs",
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
];

describe("MCP tool surface", () => {
  it("exposes exactly the 16 read-only tools from the spec", () => {
    expect(TOOL_DEFINITIONS.map((tool) => tool.name)).toEqual(EXPECTED_TOOLS);
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.annotations).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
  });

  it("exposes the fixed system resource and the taxonomy template", () => {
    expect(RESOURCES.map((resource) => resource.uri)).toEqual(["hearth://system/status"]);
    expect(RESOURCES[0]?.name).toBe("system_status");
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
