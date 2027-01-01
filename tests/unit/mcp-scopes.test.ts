import { describe, expect, it } from "vitest";
import type { Actor } from "@/server/auth/types";
import {
  MAX_TOKEN_SCOPES,
  SCOPE_TYPES,
  hasAnyReadScope,
  hasAnyWriteScope,
  hasApiTokenScope,
  normalizeNewScopes,
  normalizeStoredScopes,
} from "@/server/auth/scopes";
import { InsufficientScopeError, NotFoundError, ValidationError } from "@/server/http/errors";
import { errorPayload, errorResult, mapError } from "@/server/mcp/errors";
import {
  assertMcpScopes,
  hasScope,
  requiredScopesForResource,
  TOOL_REQUIRED_SCOPES,
} from "@/server/mcp/scopes";
import { TOOL_DEFINITIONS } from "@/server/mcp/schemas";
import { createTokenSchema } from "@/server/validation/tokens";

function tokenActor(scopes: unknown): Actor {
  return {
    userId: "user-1",
    isAdmin: false,
    token: { scopes: scopes as never, propertyId: null },
  };
}

describe("scope catalog", () => {
  it("has 37 unique catalog types and no wildcard entry", () => {
    expect(SCOPE_TYPES).toHaveLength(37);
    expect(new Set(SCOPE_TYPES).size).toBe(37);
    expect(SCOPE_TYPES).not.toContain("all");
    expect(SCOPE_TYPES).toEqual(
      expect.arrayContaining([
        "user",
        "property",
        "item",
        "project",
        "task",
        "maintenance_plan",
        "maintenance_log",
        "attachment",
        "audit",
        "system",
      ]),
    );
  });
});

describe("scope parsing and normalization", () => {
  it("defaults omitted or null scopes to read:all", () => {
    expect(normalizeNewScopes(undefined)).toEqual(["read:all"]);
    expect(normalizeNewScopes(null)).toEqual(["read:all"]);
  });

  it("canonicalizes legacy aliases, trims, lowercases, and deduplicates", () => {
    expect(normalizeNewScopes(["read", "write"])).toEqual(["read:all", "write:all"]);
    expect(normalizeNewScopes([" READ:Item ", "write:item", "write:item"])).toEqual([
      "read:item",
      "write:item",
    ]);
    expect(createTokenSchema.parse({ name: "x" }).scopes).toEqual(["read:all"]);
    expect(createTokenSchema.parse({ name: "x", scopes: null }).scopes).toEqual(["read:all"]);
    expect(
      createTokenSchema.parse({
        name: "x",
        scopes: [" READ:Item ", "read:item", "write:item", "read"],
      }).scopes,
    ).toEqual(["read:item", "write:item", "read:all"]);
  });

  it("rejects empty, unknown, malformed, and too many scopes on creation", () => {
    expect(() => normalizeNewScopes([])).toThrow(ValidationError);
    expect(() => normalizeNewScopes([])).toThrow(
      /Pick at least one scope, or omit scopes for read-only\./,
    );
    expect(() => normalizeNewScopes(["read:bogus"])).toThrow(ValidationError);
    expect(() => normalizeNewScopes(["admin"])).toThrow(ValidationError);
    expect(() => normalizeNewScopes(["read:"])).toThrow(ValidationError);
    expect(() => normalizeNewScopes(Array(MAX_TOKEN_SCOPES + 1).fill("read:item"))).toThrow(
      ValidationError,
    );

    expect(() => createTokenSchema.parse({ name: "x", scopes: [] })).toThrow();
    expect(() => createTokenSchema.parse({ name: "x", scopes: ["read:unknown"] })).toThrow();
    expect(() => createTokenSchema.parse({ name: "x", scopes: ["admin"] })).toThrow();
  });

  it("ignores unknown stored entries and accepts legacy aliases at read time", () => {
    expect(
      normalizeStoredScopes(["read", "write", "read:item", "bogus", "READ:PROJECT"]),
    ).toEqual(["read:all", "write:all", "read:item", "read:project"]);
    expect(normalizeStoredScopes(["bogus"])).toEqual([]);
    expect(normalizeStoredScopes(undefined)).toEqual([]);
  });
});

describe("scope implication rules", () => {
  it("allows read-only item keys to read items and blocks writes and other types", () => {
    expect(hasScope(["read:item"], "read:item")).toBe(true);
    expect(hasScope(["read:item"], "write:item")).toBe(false);
    expect(hasScope(["read:item"], "read:project")).toBe(false);
    expect(hasScope(["read:item"], "write:project")).toBe(false);
  });

  it("makes write:item imply read:item while denying other object types", () => {
    expect(hasScope(["write:item"], "read:item")).toBe(true);
    expect(hasScope(["write:item"], "write:item")).toBe(true);
    expect(hasScope(["write:item"], "read:project")).toBe(false);
    expect(hasScope(["write:item"], "write:project")).toBe(false);
  });

  it("handles allow and deny for projects as well", () => {
    expect(hasScope(["read:project"], "read:project")).toBe(true);
    expect(hasScope(["read:project"], "write:project")).toBe(false);
    expect(hasScope(["write:project"], "read:project")).toBe(true);
    expect(hasScope(["write:project"], "write:project")).toBe(true);
    expect(hasScope(["write:project"], "write:item")).toBe(false);
  });

  it("treats read:all and write:all as wildcards", () => {
    expect(hasScope(["read:all"], "read:item")).toBe(true);
    expect(hasScope(["read:all"], "read:project")).toBe(true);
    expect(hasScope(["read:all"], "write:item")).toBe(false);
    expect(hasScope(["read:all"], "write:project")).toBe(false);
    expect(hasScope(["write:all"], "read:item")).toBe(true);
    expect(hasScope(["write:all"], "write:item")).toBe(true);
    expect(hasScope(["write:all"], "write:project")).toBe(true);
  });

  it("interprets legacy stored values as coarse wildcards", () => {
    expect(hasScope(["read"], "read:item")).toBe(true);
    expect(hasScope(["read"], "read:project")).toBe(true);
    expect(hasScope(["read"], "write:item")).toBe(false);
    expect(hasScope(["write"], "write:item")).toBe(true);
    expect(hasScope(["write"], "write:project")).toBe(true);
    expect(hasScope(["write"], "read:project")).toBe(true);
  });

  it("handles the empty scope set and coarse HTTP helpers", () => {
    expect(hasScope([], "read:item")).toBe(false);
    expect(hasApiTokenScope(["read:item"], "read:item")).toBe(true);
    expect(hasAnyReadScope(["read:item"])).toBe(true);
    expect(hasAnyReadScope(["write:item"])).toBe(true);
    expect(hasAnyReadScope(["read"])).toBe(true);
    expect(hasAnyReadScope(["write"])).toBe(true);
    expect(hasAnyReadScope([])).toBe(false);
    expect(hasAnyReadScope(["bogus"])).toBe(false);
    expect(hasAnyWriteScope(["read:all"])).toBe(false);
    expect(hasAnyWriteScope(["write:item"])).toBe(true);
    expect(hasAnyWriteScope(["write"])).toBe(true);
    expect(hasAnyWriteScope(["write:all"])).toBe(true);
  });
});

describe("MCP scope enforcement", () => {
  it("allows every read with read:all and denies every write type", () => {
    const readOnly = tokenActor(["read:all"]);
    expect(() => assertMcpScopes(readOnly, ["read:item", "read:project"])).not.toThrow();
    for (const type of SCOPE_TYPES) {
      expect(() => assertMcpScopes(readOnly, [`write:${type}`])).toThrow(InsufficientScopeError);
    }
  });

  it("allows write:item mutation and still blocks other types", () => {
    const itemWriter = tokenActor(["read:all", "write:item"]);
    expect(() => assertMcpScopes(itemWriter, ["write:item"])).not.toThrow();
    expect(() => assertMcpScopes(itemWriter, ["read:item", "read:project"])).not.toThrow();
    expect(() => assertMcpScopes(itemWriter, ["write:project"])).toThrow(InsufficientScopeError);

    const itemOnly = tokenActor(["write:item"]);
    expect(() => assertMcpScopes(itemOnly, ["write:item"])).not.toThrow();
    expect(() => assertMcpScopes(itemOnly, ["read:item"])).not.toThrow();
    expect(() => assertMcpScopes(itemOnly, ["read:project"])).toThrow(InsufficientScopeError);
    expect(() => assertMcpScopes(itemOnly, ["write:project"])).toThrow(InsufficientScopeError);
  });

  it("reports the required and missing scopes on denial", () => {
    const readOnly = tokenActor(["read:all"]);
    let caught: unknown;
    try {
      assertMcpScopes(readOnly, ["write:item"]);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(InsufficientScopeError);
    const error = caught as InsufficientScopeError;
    expect(error.status).toBe(403);
    expect(error.code).toBe("INSUFFICIENT_SCOPE");
    expect(error.requiredScopes).toEqual(["write:item"]);
    expect(error.missingScopes).toEqual(["write:item"]);
    expect(error.message).toContain("write:item");
    expect(error.message).not.toContain("hsk_");
  });

  it("applies all-of requirements to composed tools", () => {
    expect(() =>
      assertMcpScopes(tokenActor(["read:item"]), TOOL_REQUIRED_SCOPES.get_item),
    ).toThrow(InsufficientScopeError);

    let missing: string[] = [];
    try {
      assertMcpScopes(tokenActor(["read:item"]), TOOL_REQUIRED_SCOPES.get_item);
    } catch (error) {
      missing = (error as InsufficientScopeError).missingScopes;
    }
    expect(missing).toEqual(
      expect.arrayContaining(["read:loan", "read:maintenance_plan", "read:maintenance_log"]),
    );

    expect(() =>
      assertMcpScopes(
        tokenActor(["read:item", "read:loan", "read:maintenance_plan", "read:maintenance_log"]),
        TOOL_REQUIRED_SCOPES.get_item,
      ),
    ).not.toThrow();
    expect(() =>
      assertMcpScopes(tokenActor(["read:item"]), TOOL_REQUIRED_SCOPES.search_items),
    ).not.toThrow();
  });

  it("accepts every tool definition entry and leaves no unknown map keys", () => {
    expect(Object.keys(TOOL_REQUIRED_SCOPES).sort()).toEqual(
      TOOL_DEFINITIONS.map((tool) => tool.name).sort(),
    );
    expect(TOOL_REQUIRED_SCOPES.search_items).toEqual(["read:item"]);
    expect(TOOL_REQUIRED_SCOPES.list_projects).toEqual(["read:project"]);
    expect(TOOL_REQUIRED_SCOPES.list_maintenance).toEqual([
      "read:maintenance_plan",
      "read:maintenance_log",
    ]);
    expect(Object.keys(TOOL_REQUIRED_SCOPES)).not.toEqual(
      expect.arrayContaining(["list_properties", "list_maintenance_logs"]),
    );
    expect(TOOL_REQUIRED_SCOPES.get_overview).toEqual(
      expect.arrayContaining([
        "read:property",
        "read:property_member",
        "read:item",
        "read:maintenance_plan",
        "read:loan",
        "read:project",
        "read:task",
        "read:audit",
      ]),
    );
  });

  it("maps the taxonomy resource URI to required scopes and rejects removed resources", () => {
    expect(
      requiredScopesForResource(
        "hearth://properties/11111111-1111-4111-8111-111111111111/taxonomy",
      ),
    ).toEqual(["read:location", "read:category", "read:field_definition"]);
    expect(() => requiredScopesForResource("hearth://system/status")).toThrow(NotFoundError);
    expect(() => requiredScopesForResource("hearth://unknown/thing")).toThrow(NotFoundError);
  });

  it("allows session actors and legacy scoped actors with compatible semantics", () => {
    expect(() =>
      assertMcpScopes({ userId: "user-1", isAdmin: false }, ["write:item"]),
    ).not.toThrow();
    expect(() =>
      assertMcpScopes(tokenActor(["read"]), ["read:item", "read:project"]),
    ).not.toThrow();
    expect(() => assertMcpScopes(tokenActor(["read"]), ["write:item"])).toThrow(
      InsufficientScopeError,
    );
    expect(() =>
      assertMcpScopes(tokenActor(["write"]), ["write:item", "write:project"]),
    ).not.toThrow();
  });
});

describe("insufficient scope error shape", () => {
  it("maps to the documented MCP error payload without leaking data", () => {
    const error = new InsufficientScopeError(
      "This API key doesn't have permission to change items. It needs write:item.",
      ["write:item"],
      ["write:item"],
    );
    const mapped = mapError(error);
    expect(mapped).toEqual({
      code: "insufficient_scope",
      message: "This API key doesn't have permission to change items. It needs write:item.",
      requiredScopes: ["write:item"],
      missingScopes: ["write:item"],
    });

    const payload = errorPayload(mapped);
    expect(payload).toEqual({
      error: {
        code: "insufficient_scope",
        message: "This API key doesn't have permission to change items. It needs write:item.",
        required_scopes: ["write:item"],
        missing_scopes: ["write:item"],
      },
    });

    const result = errorResult(mapped);
    expect(result.isError).toBe(true);
    const block = result.content[0];
    expect(block && block.type === "text" ? JSON.parse(block.text) : null).toEqual(payload);
  });
});
