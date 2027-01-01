import { ValidationError } from "@/server/http/errors";

/**
 * Canonical Hearth API-key scope vocabulary (docs/mcp/api-key-scopes.md).
 * Every datamodel table is covered by exactly one scope type; `all` is the
 * wildcard type accepted in scope strings but not listed here.
 */
export const SCOPE_TYPES = [
  "user",
  "property",
  "property_member",
  "invitation",
  "api_token",
  "location",
  "category",
  "item",
  "item_link",
  "item_room_link",
  "field_definition",
  "maintenance_plan",
  "maintenance_log",
  "loan",
  "project",
  "task",
  "expense",
  "metric",
  "metric_reading",
  "dataset",
  "dataset_row",
  "room",
  "room_project",
  "room_media",
  "room_change",
  "pet",
  "pet_weight",
  "pet_health",
  "pet_vaccination",
  "pet_insurance",
  "pet_emergency_vet",
  "pet_handling",
  "pet_file",
  "share_booklet",
  "attachment",
  "audit",
  "system",
] as const;

export type ScopeType = (typeof SCOPE_TYPES)[number];
export type ScopeAction = "read" | "write";
export type ApiTokenScope = `${ScopeAction}:${ScopeType | "all"}`;
export type LegacyScope = ScopeAction;
export const LEGACY_SCOPES = ["read", "write"] as const;

/** Values accepted on input or from pre-migration rows. */
export type ScopeInput = ApiTokenScope | LegacyScope;

export const MAX_TOKEN_SCOPES = 128;

const SCOPE_TYPE_SET: ReadonlySet<string> = new Set(SCOPE_TYPES);
const SCOPE_PATTERN = /^(read|write):(all|[a-z][a-z0-9_]{0,39})$/;

export function isScopeType(value: unknown): value is ScopeType {
  return typeof value === "string" && SCOPE_TYPE_SET.has(value);
}

/**
 * Converts one legacy or canonical scope string to its canonical form.
 * Returns null for anything unrecognized so callers can ignore stored values
 * (forward compatibility) or reject input (strict creation).
 */
export function canonicalizeScopeValue(value: unknown): ApiTokenScope | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === "read") return "read:all";
  if (normalized === "write") return "write:all";

  const match = SCOPE_PATTERN.exec(normalized);
  if (!match) return null;
  const action = match[1] as ScopeAction;
  const type = match[2]!;
  if (type !== "all" && !isScopeType(type)) return null;
  return `${action}:${type}` as ApiTokenScope;
}

/**
 * Runtime parser for scopes coming out of storage. Legacy values are promoted
 * to their wildcard equivalents and unknown/unparseable entries are ignored.
 */
export function normalizeStoredScopes(input: unknown): ApiTokenScope[] {
  if (!Array.isArray(input)) return [];
  const scopes: ApiTokenScope[] = [];
  for (const value of input) {
    const canonical = canonicalizeScopeValue(value);
    if (!canonical || scopes.includes(canonical)) continue;
    scopes.push(canonical);
    if (scopes.length >= MAX_TOKEN_SCOPES) break;
  }
  return scopes;
}

/**
 * Strict parser for scopes supplied when creating or updating a key.
 * Omitted/null scopes default to read-only (`["read:all"]`); an explicit empty
 * list is rejected. Legacy `read`/`write` aliases are canonicalized.
 */
export function normalizeNewScopes(input: unknown): ApiTokenScope[] {
  if (input === undefined || input === null) return ["read:all"];
  if (!Array.isArray(input)) {
    throw new ValidationError("That scope list isn't valid.", {
      scopes: ["Use an array of read:<type> or write:<type> scopes."],
    });
  }
  if (input.length === 0) {
    throw new ValidationError("Pick at least one scope, or omit scopes for read-only.", {
      scopes: ["Pick at least one scope, or omit scopes for read-only."],
    });
  }
  if (input.length > MAX_TOKEN_SCOPES) {
    throw new ValidationError(`Keep this key to ${MAX_TOKEN_SCOPES} scopes or fewer.`, {
      scopes: [`Use at most ${MAX_TOKEN_SCOPES} scopes.`],
    });
  }

  const scopes: ApiTokenScope[] = [];
  for (const value of input) {
    const canonical = canonicalizeScopeValue(value);
    if (!canonical) {
      const shown = typeof value === "string" ? value.slice(0, 40) : String(value);
      throw new ValidationError("That scope isn't valid.", {
        scopes: [
          `"${shown}" isn't a valid scope. Use read:<type> or write:<type>, like read:item or write:all.`,
        ],
      });
    }
    if (!scopes.includes(canonical)) scopes.push(canonical);
  }
  return scopes;
}

function scopeGrants(held: ApiTokenScope, required: ApiTokenScope): boolean {
  if (held === required) return true;
  if (held === "write:all") return true;
  if (required === "read:all") return false;
  if (required === "write:all") return false;

  const heldAction = held.slice(0, held.indexOf(":")) as ScopeAction;
  const heldType = held.slice(held.indexOf(":") + 1);
  const requiredAction = required.slice(0, required.indexOf(":")) as ScopeAction;
  const requiredType = required.slice(required.indexOf(":") + 1);

  if (requiredAction === "read") {
    if (held === "read:all") return true;
    return heldAction === "write" && (heldType === requiredType || heldType === "all");
  }
  return heldAction === "write" && (heldType === requiredType || heldType === "all");
}

/** True when the held scopes satisfy one required canonical scope. */
export function hasApiTokenScope(scopes: unknown, required: ApiTokenScope): boolean {
  return normalizeStoredScopes(scopes).some((held) => scopeGrants(held, required));
}

/** Coarse HTTP check: any recognized read or write scope counts as read. */
export function hasAnyReadScope(scopes: unknown): boolean {
  return normalizeStoredScopes(scopes).length > 0;
}

/** Coarse HTTP check: any recognized write scope counts as write. */
export function hasAnyWriteScope(scopes: unknown): boolean {
  return normalizeStoredScopes(scopes).some((scope) => scope.startsWith("write:"));
}
