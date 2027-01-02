import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { propertyMembers } from "@/server/db/schema/properties";
import type { Actor, TokenScope } from "@/server/auth/types";
import { normalizeStoredScopes } from "@/server/auth/scopes";
import { ForbiddenError, ValidationError } from "@/server/http/errors";

export type PropertyRole = "owner" | "editor" | "viewer";
export type EffectivePropertyRole = PropertyRole | "admin";

const ROLE_RANK: Record<PropertyRole, number> = {
  viewer: 1,
  editor: 2,
  owner: 3,
};

const PROPERTY_ROLES: readonly PropertyRole[] = ["owner", "editor", "viewer"];

export function isPropertyRole(value: unknown): value is PropertyRole {
  return typeof value === "string" && (PROPERTY_ROLES as readonly string[]).includes(value);
}

export function parsePropertyRole(value: unknown): PropertyRole {
  if (!isPropertyRole(value)) {
    throw new ValidationError("Role must be owner, editor, or viewer.", {
      role: ["Choose owner, editor, or viewer."],
    });
  }
  return value;
}

export function roleAtLeast(role: PropertyRole, minRole: PropertyRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

export interface EvaluateAccessInput {
  role: EffectivePropertyRole | null;
  minRole?: PropertyRole;
  mode?: "read" | "write";
  token?: { scopes: TokenScope[]; propertyId: string | null };
}

/**
 * Pure role-matrix evaluation used by requirePropertyAccess. Kept separate so
 * the role matrix and token scope rules are unit-testable without a database.
 */
export function evaluateAccess({
  role,
  minRole = "viewer",
  mode = "read",
  token,
}: EvaluateAccessInput): EffectivePropertyRole {
  if (token) {
    const scopes = normalizeStoredScopes(token.scopes);
    const allowed =
      mode === "write"
        ? scopes.some((scope) => scope.startsWith("write:"))
        : scopes.length > 0;
    if (!allowed) {
      throw new ForbiddenError(
        mode === "write"
          ? "This API key can only read, not change things."
          : "This API key can't read this property.",
      );
    }
  }

  if (!role) {
    throw new ForbiddenError("You don't have access to this property.");
  }

  // App admins have implicit read/write access to every property.
  if (role === "admin") return "admin";

  // Any write requires at least editor; viewers are read-only.
  const requiredRole: PropertyRole =
    mode === "write" && ROLE_RANK[minRole] < ROLE_RANK.editor ? "editor" : minRole;

  if (!roleAtLeast(role, requiredRole)) {
    throw new ForbiddenError(
      mode === "write"
        ? "You can view this property, but you can't make changes."
        : "You don't have access to this property.",
    );
  }

  return role;
}

/**
 * Places configuration (editing/archiving places, members, invitations) is
 * app-admin only. Throws before any property lookup so non-admins get a calm
 * 403 without revealing whether a property exists.
 */
export function requireAppAdmin(actor: Actor): void {
  if (!actor.isAdmin) {
    throw new ForbiddenError("Only app admins can manage places.");
  }
}

/**
 * Resolves the caller's effective role for a property: app admin > owner >
 * editor > viewer. A property-scoped API token that doesn't match the target
 * property has no access. Returns null when the user has no membership.
 */
export async function getEffectiveRole(
  actor: Actor,
  propertyId: string,
): Promise<EffectivePropertyRole | null> {
  if (actor.token && actor.token.propertyId !== null && actor.token.propertyId !== propertyId) {
    return null;
  }

  if (actor.isAdmin) return "admin";

  const rows = await db
    .select({ role: propertyMembers.role })
    .from(propertyMembers)
    .where(and(eq(propertyMembers.propertyId, propertyId), eq(propertyMembers.userId, actor.userId)))
    .limit(1);

  const role = rows[0]?.role;
  return isPropertyRole(role) ? role : null;
}

/**
 * Throws ForbiddenError unless the actor may access the property at minRole
 * (and, for tokens, with the required read/write scope).
 */
export async function requirePropertyAccess(
  actor: Actor,
  propertyId: string,
  minRole: PropertyRole = "viewer",
  mode: "read" | "write" = "read",
): Promise<EffectivePropertyRole> {
  const role = await getEffectiveRole(actor, propertyId);
  return evaluateAccess({ role, minRole, mode, token: actor.token });
}
