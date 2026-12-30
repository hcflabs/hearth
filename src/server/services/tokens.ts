import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { user } from "@/server/db/schema/auth";
import { apiTokens, properties } from "@/server/db/schema/properties";
import type { Actor, TokenScope } from "@/server/auth/types";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import { writeAudit } from "./audit";
import { requirePropertyAccess } from "./authorization";

export type ApiToken = typeof apiTokens.$inferSelect;
export type ApiTokenStatus = "active" | "revoked" | "expired";

export interface TokenKeyView {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: TokenScope[];
  propertyId: string | null;
  propertyName: string | null;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  status: ApiTokenStatus;
}

export interface CreateTokenKeyInput {
  name: string;
  scopes: TokenScope[];
  propertyId?: string | null;
  expiresAt?: Date | string | null;
}

export interface CreateTokenKeyResult {
  token: string;
  record: ApiToken;
}

const TOKEN_PREFIX = "hsk_";
const TOKEN_PREFIX_LENGTH = 8;
const MAX_TOKEN_LENGTH = 200;
const MAX_NAME_LENGTH = 100;
const VALID_SCOPES: readonly TokenScope[] = ["read", "write"];

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function hashesMatch(rawHash: string, storedHash: string): boolean {
  const left = Buffer.from(rawHash, "hex");
  const right = Buffer.from(storedHash, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function normalizeScopes(input: unknown): TokenScope[] {
  if (!Array.isArray(input) || input.length === 0) {
    throw new ValidationError("Choose what this key can do.", {
      scopes: ["Pick at least one of read or write."],
    });
  }
  const scopes: TokenScope[] = [];
  for (const value of input) {
    if (typeof value !== "string" || !(VALID_SCOPES as readonly string[]).includes(value)) {
      throw new ValidationError("Choose read, write, or both.", {
        scopes: ["Scopes must be read or write."],
      });
    }
    const scope = value as TokenScope;
    if (!scopes.includes(scope)) scopes.push(scope);
  }
  return scopes;
}

function normalizeName(input: unknown): string {
  const name = typeof input === "string" ? input.trim() : "";
  if (!name) {
    throw new ValidationError("Give this key a name.", { name: ["A name is required."] });
  }
  if (name.length > MAX_NAME_LENGTH) {
    throw new ValidationError("That name is a little too long.", {
      name: [`Keep the name under ${MAX_NAME_LENGTH} characters.`],
    });
  }
  return name;
}

function normalizeExpiry(input: Date | string | null | undefined): Date | null {
  if (input === null || input === undefined || input === "") return null;
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError("Use a real date for the expiry.", {
      expiresAt: ["That expiry date isn't valid."],
    });
  }
  if (date.getTime() <= Date.now()) {
    throw new ValidationError("Choose an expiry in the future.", {
      expiresAt: ["Expiry must be later than now."],
    });
  }
  return date;
}

export function tokenStatus(
  token: { revokedAt: Date | null; expiresAt: Date | null },
  now: Date = new Date(),
): ApiTokenStatus {
  if (token.revokedAt) return "revoked";
  if (token.expiresAt && token.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

function toTokenView(
  token: ApiToken,
  propertyName: string | null = null,
  now: Date = new Date(),
): TokenKeyView {
  return {
    id: token.id,
    name: token.name,
    tokenPrefix: token.tokenPrefix,
    scopes: token.scopes,
    propertyId: token.propertyId,
    propertyName,
    lastUsedAt: token.lastUsedAt,
    expiresAt: token.expiresAt,
    revokedAt: token.revokedAt,
    createdAt: token.createdAt,
    status: tokenStatus(token, now),
  };
}

async function assertActiveProperty(propertyId: string): Promise<void> {
  const rows = await db
    .select({ id: properties.id })
    .from(properties)
    .where(and(eq(properties.id, propertyId), isNull(properties.archivedAt)))
    .limit(1);
  if (rows.length === 0) {
    throw new NotFoundError("We couldn't find that property.");
  }
}

/**
 * Creates a named API key for the caller. The raw token is returned exactly
 * once (`hsk_` + 32 random bytes, base64url); only its sha256 hash and first
 * eight characters are stored. A property-scoped key may only target a
 * property the caller can already access.
 */
export async function createTokenKey(
  actor: Actor,
  input: CreateTokenKeyInput,
): Promise<CreateTokenKeyResult> {
  const name = normalizeName(input.name);
  const scopes = normalizeScopes(input.scopes);
  const expiresAt = normalizeExpiry(input.expiresAt);

  let propertyId: string | null = null;
  if (input.propertyId !== null && input.propertyId !== undefined && input.propertyId !== "") {
    if (typeof input.propertyId !== "string") {
      throw new ValidationError("Choose a property for this key.", {
        propertyId: ["Choose a valid property."],
      });
    }
    propertyId = input.propertyId;
    await requirePropertyAccess(actor, propertyId, "viewer", "read");
    await assertActiveProperty(propertyId);
  }

  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const tokenHash = hashToken(token);
  const tokenPrefix = token.slice(0, TOKEN_PREFIX_LENGTH);

  const inserted = await db
    .insert(apiTokens)
    .values({
      userId: actor.userId,
      name,
      tokenPrefix,
      tokenHash,
      scopes,
      propertyId,
      expiresAt,
    })
    .returning();
  const record = inserted[0];
  if (!record) throw new Error("API token insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "token.create",
    entityType: "api_token",
    entityId: record.id,
    diff: {
      name,
      scopes,
      propertyId,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
    },
  });

  return { token, record };
}

/**
 * Lists the caller's own keys with computed status. Never returns the token
 * hash — only the short prefix so the UI can tell keys apart.
 */
export async function listTokenKeys(actor: Actor): Promise<TokenKeyView[]> {
  const rows = await db
    .select({
      token: apiTokens,
      propertyName: properties.name,
    })
    .from(apiTokens)
    .leftJoin(properties, eq(apiTokens.propertyId, properties.id))
    .where(eq(apiTokens.userId, actor.userId))
    .orderBy(desc(apiTokens.createdAt));

  const now = new Date();
  return rows.map((row) => toTokenView(row.token, row.propertyName ?? null, now));
}

/** Revokes one of the caller's keys. Revoking twice is calm and idempotent. */
export async function revokeTokenKey(actor: Actor, tokenId: string): Promise<TokenKeyView> {
  const rows = await db
    .select({ token: apiTokens, propertyName: properties.name })
    .from(apiTokens)
    .leftJoin(properties, eq(apiTokens.propertyId, properties.id))
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, actor.userId)))
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find that key.");

  if (row.token.revokedAt) {
    return toTokenView(row.token, row.propertyName ?? null);
  }

  const updatedRows = await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(eq(apiTokens.id, row.token.id))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that key.");

  await writeAudit(actor, {
    propertyId: updated.propertyId,
    action: "token.revoke",
    entityType: "api_token",
    entityId: updated.id,
    diff: { name: updated.name, tokenPrefix: updated.tokenPrefix },
  });

  return toTokenView(updated, row.propertyName ?? null);
}

/**
 * Resolves a raw `Authorization: Bearer hsk_...` token into an Actor. Checks
 * the sha256 hash in constant time, rejects revoked or expired keys and banned
 * users, then stamps last_used_at. Returns null for anything unknown.
 */
export async function verifyApiToken(raw: string): Promise<Actor | null> {
  if (typeof raw !== "string" || raw.length > MAX_TOKEN_LENGTH) return null;
  if (!raw.startsWith(TOKEN_PREFIX)) return null;

  const tokenHash = hashToken(raw);
  const rows = await db
    .select({
      token: apiTokens,
      user: {
        id: user.id,
        role: user.role,
        banned: user.banned,
        banExpires: user.banExpires,
      },
    })
    .from(apiTokens)
    .innerJoin(user, eq(apiTokens.userId, user.id))
    .where(eq(apiTokens.tokenHash, tokenHash))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (!hashesMatch(tokenHash, row.token.tokenHash)) return null;

  const now = new Date();
  if (row.token.revokedAt) return null;
  if (row.token.expiresAt && row.token.expiresAt.getTime() <= now.getTime()) return null;

  const banActive =
    row.user.banned && (!row.user.banExpires || row.user.banExpires.getTime() > now.getTime());
  if (banActive) return null;

  await db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, row.token.id));

  return {
    userId: row.user.id,
    isAdmin: row.user.role === "admin",
    token: {
      scopes: row.token.scopes,
      propertyId: row.token.propertyId,
    },
  };
}

/** Revokes every active key for a user (used when an admin bans someone). */
export async function revokeAllTokensForUser(userId: string, now: Date = new Date()): Promise<number> {
  const rows = await db
    .update(apiTokens)
    .set({ revokedAt: now })
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .returning({ id: apiTokens.id });
  return rows.length;
}
