import type { Actor, TokenScope } from "@/server/auth/types";
import { hasAnyReadScope, hasAnyWriteScope } from "@/server/auth/scopes";
import { ForbiddenError } from "@/server/http/errors";
import { requireActor } from "@/server/http/response";

export type PetAccessMode = "read" | "write";

export interface EvaluatePetAccessInput {
  mode: PetAccessMode;
  token?: { scopes: TokenScope[]; propertyId: string | null };
  isAdmin?: boolean;
}

/**
 * Pure pet authorization evaluation. Pets are household-level: property roles
 * do not apply, and property-scoped API tokens are rejected.
 */
export function evaluatePetAccess({ mode, token }: EvaluatePetAccessInput): void {
  if (!token) return;

  if (token.propertyId !== null) {
    throw new ForbiddenError("Pets aren't tied to a property; use an account-wide token.");
  }

  const allowed =
    mode === "write"
      ? hasAnyWriteScope(token.scopes)
      : hasAnyReadScope(token.scopes);

  if (!allowed) {
    throw new ForbiddenError(
      mode === "write"
        ? "This API key can only read, not change things."
        : "This API key can't read pets.",
    );
  }
}

/**
 * Enforces authenticated household access to pet endpoints. Throws 401 for
 * unauthenticated callers and 403 for property-scoped or under-scoped tokens.
 */
export function requirePetAccess(actor: Actor | null, mode: PetAccessMode): Actor {
  requireActor(actor);
  evaluatePetAccess({ mode, token: actor.token, isAdmin: actor.isAdmin });
  return actor;
}

/** App-admin-only guard used by purge operations and other destructive paths. */
export function requirePetAdmin(actor: Actor): void {
  if (!actor.isAdmin) {
    throw new ForbiddenError("Only app admins can permanently delete pet records.");
  }
}
