import type { Actor, TokenScope } from "@/server/auth/types";
import { assertScopes, type ScopeType } from "@/server/auth/scopes";
import { ForbiddenError } from "@/server/http/errors";
import { requireActor } from "@/server/http/response";

export type PetAccessMode = "read" | "write";

export interface EvaluatePetAccessInput {
  mode: PetAccessMode;
  token?: { scopes: TokenScope[]; propertyId: string | null };
  isAdmin?: boolean;
  scopeType?: ScopeType;
}

/**
 * Pure pet authorization evaluation. Pets are household-level: property roles
 * do not apply, and property-scoped API tokens are rejected. Account-wide
 * tokens must hold the per-type read/write scope for the pet data being used.
 */
export function evaluatePetAccess({
  mode,
  token,
  scopeType = "pet",
}: EvaluatePetAccessInput): void {
  if (!token) return;

  if (token.propertyId !== null) {
    throw new ForbiddenError("Pets aren't tied to a property; use an account-wide token.");
  }

  assertScopes(
    { userId: "pet-token", isAdmin: false, token },
    [`${mode}:${scopeType}`],
  );
}

/**
 * Enforces authenticated household access to pet endpoints. Throws 401 for
 * unauthenticated callers and 403 for property-scoped or under-scoped tokens.
 */
export function requirePetAccess(
  actor: Actor | null,
  mode: PetAccessMode,
  scopeType: ScopeType = "pet",
): Actor {
  requireActor(actor);
  evaluatePetAccess({ mode, token: actor.token, isAdmin: actor.isAdmin, scopeType });
  return actor;
}

/** App-admin-only guard used by purge operations and other destructive paths. */
export function requirePetAdmin(actor: Actor): void {
  if (!actor.isAdmin) {
    throw new ForbiddenError("Only app admins can permanently delete pet records.");
  }
}
