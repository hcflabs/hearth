import { describe, expect, it } from "vitest";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, InsufficientScopeError, UnauthenticatedError } from "@/server/http/errors";
import { requirePetAccess, requirePetAdmin } from "@/server/services/pets/authorization";

const actor: Actor = { userId: "user-1", isAdmin: false };
const admin: Actor = { userId: "admin-1", isAdmin: true };

describe("requirePetAccess", () => {
  it("rejects unauthenticated callers with 401", () => {
    expect(() => requirePetAccess(null, "read")).toThrow(UnauthenticatedError);
  });

  it("allows session actors to read and write pets", () => {
    expect(requirePetAccess(actor, "read")).toBe(actor);
    expect(requirePetAccess(actor, "write")).toBe(actor);
    expect(requirePetAccess(admin, "write")).toBe(admin);
  });

  it("rejects property-scoped tokens even when scopes allow", () => {
    const tokenActor: Actor = {
      userId: "user-1",
      isAdmin: false,
      token: { scopes: ["read", "write"], propertyId: "property-1" },
    };
    expect(() => requirePetAccess(tokenActor, "read")).toThrow(ForbiddenError);
    expect(() => requirePetAccess(tokenActor, "write")).toThrow(/account-wide token/);
  });

  it("enforces account-wide token scopes", () => {
    const readActor: Actor = {
      userId: "user-1",
      isAdmin: false,
      token: { scopes: ["read"], propertyId: null },
    };
    const writeActor: Actor = {
      userId: "user-1",
      isAdmin: false,
      token: { scopes: ["write"], propertyId: null },
    };
    expect(requirePetAccess(readActor, "read")).toBe(readActor);
    expect(() => requirePetAccess(readActor, "write")).toThrow(InsufficientScopeError);
    expect(requirePetAccess(writeActor, "read")).toBe(writeActor);
    expect(requirePetAccess(writeActor, "write")).toBe(writeActor);
  });

  it("allows only app admins to purge", () => {
    expect(() => requirePetAdmin(admin)).not.toThrow();
    expect(() => requirePetAdmin(actor)).toThrow(ForbiddenError);
    const adminWriteToken: Actor = {
      userId: "admin-1",
      isAdmin: true,
      token: { scopes: ["read", "write"], propertyId: null },
    };
    expect(() => requirePetAdmin(requirePetAccess(adminWriteToken, "write"))).not.toThrow();
    const adminReadToken: Actor = {
      userId: "admin-1",
      isAdmin: true,
      token: { scopes: ["read"], propertyId: null },
    };
    expect(() => requirePetAccess(adminReadToken, "write")).toThrow(InsufficientScopeError);
  });
});
