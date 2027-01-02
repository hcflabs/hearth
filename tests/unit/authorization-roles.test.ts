import { describe, expect, it } from "vitest";
import {
  evaluateAccess,
  isPropertyRole,
  requireAppAdmin,
  roleAtLeast,
  type EffectivePropertyRole,
} from "@/server/services/authorization";
import { ForbiddenError } from "@/server/http/errors";

describe("property role hierarchy", () => {
  const roles = ["viewer", "editor", "owner"] as const;

  it("ranks viewer < editor < owner", () => {
    expect(roleAtLeast("viewer", "viewer")).toBe(true);
    expect(roleAtLeast("viewer", "editor")).toBe(false);
    expect(roleAtLeast("viewer", "owner")).toBe(false);

    expect(roleAtLeast("editor", "viewer")).toBe(true);
    expect(roleAtLeast("editor", "editor")).toBe(true);
    expect(roleAtLeast("editor", "owner")).toBe(false);

    expect(roleAtLeast("owner", "viewer")).toBe(true);
    expect(roleAtLeast("owner", "editor")).toBe(true);
    expect(roleAtLeast("owner", "owner")).toBe(true);

    expect(roles).toHaveLength(3);
  });

  it("accepts only owner, editor, and viewer as property roles", () => {
    expect(isPropertyRole("owner")).toBe(true);
    expect(isPropertyRole("editor")).toBe(true);
    expect(isPropertyRole("viewer")).toBe(true);
    expect(isPropertyRole("admin")).toBe(false);
    expect(isPropertyRole("member")).toBe(false);
    expect(isPropertyRole(null)).toBe(false);
  });
});

describe("role matrix", () => {
  it("lets viewers read but not write", () => {
    expect(evaluateAccess({ role: "viewer", minRole: "viewer", mode: "read" })).toBe("viewer");
    expect(() =>
      evaluateAccess({ role: "viewer", minRole: "editor", mode: "read" }),
    ).toThrow(ForbiddenError);
    expect(() =>
      evaluateAccess({ role: "viewer", minRole: "viewer", mode: "write" }),
    ).toThrow(ForbiddenError);
  });

  it("lets editors read and edit, but not administer", () => {
    expect(evaluateAccess({ role: "editor", minRole: "viewer", mode: "read" })).toBe("editor");
    expect(evaluateAccess({ role: "editor", minRole: "editor", mode: "write" })).toBe("editor");
    expect(() =>
      evaluateAccess({ role: "editor", minRole: "owner", mode: "write" }),
    ).toThrow(ForbiddenError);
  });

  it("lets owners read, edit, and administer", () => {
    expect(evaluateAccess({ role: "owner", minRole: "owner", mode: "read" })).toBe("owner");
    expect(evaluateAccess({ role: "owner", minRole: "owner", mode: "write" })).toBe("owner");
  });

  it("gives app admins implicit read/write access to every property", () => {
    const roles: EffectivePropertyRole[] = ["admin"];
    expect(roles[0]).toBe("admin");
    expect(evaluateAccess({ role: "admin", minRole: "owner", mode: "read" })).toBe("admin");
    expect(evaluateAccess({ role: "admin", minRole: "owner", mode: "write" })).toBe("admin");
  });

  it("rejects callers with no membership", () => {
    expect(() =>
      evaluateAccess({ role: null, minRole: "viewer", mode: "read" }),
    ).toThrow(ForbiddenError);
    expect(() =>
      evaluateAccess({ role: null, minRole: "viewer", mode: "write" }),
    ).toThrow(ForbiddenError);
  });
});

describe("places management is app-admin only", () => {
  it("rejects non-admins even when they own the property", () => {
    expect(() => requireAppAdmin({ userId: "owner-1", isAdmin: false })).toThrow(
      ForbiddenError,
    );
    expect(() => requireAppAdmin({ userId: "owner-1", isAdmin: false })).toThrow(
      "Only app admins can manage places.",
    );
    expect(() =>
      requireAppAdmin({
        userId: "owner-1",
        isAdmin: false,
        token: { scopes: ["read", "write"], propertyId: null },
      }),
    ).toThrow(ForbiddenError);
  });

  it("allows app admins", () => {
    expect(() => requireAppAdmin({ userId: "admin-1", isAdmin: true })).not.toThrow();
  });
});

describe("token scopes", () => {
  const tokens = (scopes: ("read" | "write")[], propertyId: string | null = null) => ({
    scopes,
    propertyId,
  });

  it("prevents a read-scope key from writing even for an owner", () => {
    expect(
      evaluateAccess({
        role: "owner",
        minRole: "viewer",
        mode: "read",
        token: tokens(["read"]),
      }),
    ).toBe("owner");

    expect(() =>
      evaluateAccess({
        role: "owner",
        minRole: "viewer",
        mode: "write",
        token: tokens(["read"]),
      }),
    ).toThrow(ForbiddenError);
  });

  it("allows a write-scope key to read and write", () => {
    expect(
      evaluateAccess({
        role: "editor",
        minRole: "editor",
        mode: "write",
        token: tokens(["write"]),
      }),
    ).toBe("editor");
    expect(
      evaluateAccess({
        role: "editor",
        minRole: "viewer",
        mode: "read",
        token: tokens(["write"]),
      }),
    ).toBe("editor");
  });

  it("still applies the membership role ceiling to token requests", () => {
    expect(() =>
      evaluateAccess({
        role: "viewer",
        minRole: "editor",
        mode: "write",
        token: tokens(["read", "write"]),
      }),
    ).toThrow(ForbiddenError);
  });
});
