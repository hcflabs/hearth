import { assertScopes } from "@/server/auth/scopes";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { account, session, user } from "@/server/db/schema/auth";
import type { Actor, CredentialRole } from "@/server/auth/types";
import { auth } from "@/server/auth";
import { createCredentialUser } from "@/server/auth/users";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";
import { writeAudit } from "./audit";
import { revokeAllTokensForUser } from "./tokens";

export interface AdminUserView {
  id: string;
  name: string;
  email: string;
  role: CredentialRole;
  banned: boolean;
  banReason: string | null;
  createdAt: Date;
  lastSeenAt: Date | null;
}

export interface AdminListUsersQuery {
  search?: string;
}

export interface AdminCreateUserInput {
  name: string;
  email: string;
  password: string;
  role?: CredentialRole;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const CREDENTIAL_ROLES: readonly CredentialRole[] = ["user", "admin"];

function requireAdmin(actor: Actor): void {
  if (!actor.isAdmin) {
    throw new ForbiddenError("Only app admins can manage people.");
  }
}

function parseCredentialRole(value: unknown, fallback: CredentialRole = "user"): CredentialRole {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string" || !(CREDENTIAL_ROLES as readonly string[]).includes(value)) {
    throw new ValidationError("Choose either member or admin.", {
      role: ["Role must be user or admin."],
    });
  }
  return value as CredentialRole;
}

function normalizeEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new ValidationError("Enter a valid email address.", {
      email: ["Enter a valid email address."],
    });
  }
  return email;
}

function normalizeName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) {
    throw new ValidationError("Tell us their name.", { name: ["A name is required."] });
  }
  if (name.length > 160) {
    throw new ValidationError("That name is a little too long.", {
      name: ["Keep the name under 160 characters."],
    });
  }
  return name;
}

function assertPassword(value: unknown): string {
  if (typeof value !== "string" || value.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      { password: [`Use at least ${MIN_PASSWORD_LENGTH} characters.`] },
    );
  }
  return value;
}

function toAdminUserView(
  row: {
    id: string;
    name: string;
    email: string;
    role: string;
    banned: boolean;
    banReason: string | null;
    createdAt: Date;
  },
  lastSeenAt: Date | null,
): AdminUserView {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role === "admin" ? "admin" : "user",
    banned: row.banned,
    banReason: row.banReason,
    createdAt: row.createdAt,
    lastSeenAt,
  };
}

async function findUserRow(userId: string) {
  const rows = await db.select().from(user).where(eq(user.id, userId)).limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find that person.");
  return row;
}

/**
 * Lists every user for the admin people table. App admins only. Never selects
 * credential accounts, so no password hashes can leak.
 */
export async function adminListUsers(
  actor: Actor,
  query: AdminListUsersQuery = {},
): Promise<AdminUserView[]> {
  assertScopes(actor, ["read:user"]);
  requireAdmin(actor);

  const search = typeof query.search === "string" ? query.search.trim() : "";
  const pattern = search ? `%${search.replace(/[%_]/g, (char) => `\\${char}`)}%` : null;

  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      banReason: user.banReason,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(search && pattern ? or(ilike(user.name, pattern), ilike(user.email, pattern)) : undefined)
    .orderBy(desc(user.createdAt));

  const lastSeenRows = await db
    .select({
      userId: session.userId,
      lastSeenAt: sql<Date | string | null>`max(${session.updatedAt})`,
    })
    .from(session)
    .groupBy(session.userId);
  const lastSeen = new Map(
    lastSeenRows.map((row) => [
      row.userId,
      row.lastSeenAt ? new Date(row.lastSeenAt) : null,
    ]),
  );

  return rows.map((row) => toAdminUserView(row, lastSeen.get(row.id) ?? null));
}

/** Creates a credential user from the admin table and records an audit event. */
export async function adminCreateUser(
  actor: Actor,
  input: AdminCreateUserInput,
): Promise<AdminUserView> {
  assertScopes(actor, ["write:user"]);
  requireAdmin(actor);

  const name = normalizeName(input.name);
  const email = normalizeEmail(input.email);
  const password = assertPassword(input.password);
  const role = parseCredentialRole(input.role, "user");

  const created = await createCredentialUser({ name, email, password, role });

  await writeAudit(actor, {
    propertyId: null,
    action: "user.create",
    entityType: "user",
    entityId: created.id,
    diff: { email, name, role, via: "admin" },
  });

  const row = await findUserRow(created.id);
  return toAdminUserView(row, null);
}

/** Changes a user's global role. Guards against an admin demoting themselves. */
export async function adminSetRole(
  actor: Actor,
  userId: string,
  roleInput: CredentialRole | string,
): Promise<AdminUserView> {
  assertScopes(actor, ["write:user"]);
  requireAdmin(actor);
  const role = parseCredentialRole(roleInput, "user");

  const existing = await findUserRow(userId);
  if (actor.userId === userId && role !== existing.role) {
    throw new ConflictError("You can't change your own role. Ask another admin.");
  }
  if (existing.role === role) {
    return toAdminUserView(existing, null);
  }

  const updatedRows = await db
    .update(user)
    .set({ role, updatedAt: new Date() })
    .where(eq(user.id, userId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that person.");

  await writeAudit(actor, {
    propertyId: null,
    action: "user.role",
    entityType: "user",
    entityId: updated.id,
    diff: { email: updated.email, from: existing.role, to: role },
  });

  return toAdminUserView(updated, null);
}

/**
 * Bans a user: flips the flag with a reason, ends their sessions, revokes their
 * API keys, and writes an audit event.
 */
export async function adminBanUser(
  actor: Actor,
  userId: string,
  reason?: string,
): Promise<AdminUserView> {
  assertScopes(actor, ["write:user"]);
  requireAdmin(actor);
  if (actor.userId === userId) {
    throw new ConflictError("You can't ban yourself.");
  }

  const existing = await findUserRow(userId);
  const cleanedReason = typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 500) : null;

  const updatedRows = await db
    .update(user)
    .set({ banned: true, banReason: cleanedReason, banExpires: null, updatedAt: new Date() })
    .where(eq(user.id, userId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that person.");

  const revokedSessions = await db
    .delete(session)
    .where(eq(session.userId, userId))
    .returning({ id: session.id });
  const revokedTokens = await revokeAllTokensForUser(userId);

  await writeAudit(actor, {
    propertyId: null,
    action: "user.ban",
    entityType: "user",
    entityId: updated.id,
    diff: {
      email: updated.email,
      previous: existing.banned,
      reason: cleanedReason,
      sessionsRevoked: revokedSessions.length,
      tokensRevoked: revokedTokens,
    },
  });

  return toAdminUserView(updated, null);
}

/** Lifts a ban so the person can sign in again. */
export async function adminUnbanUser(actor: Actor, userId: string): Promise<AdminUserView> {
  assertScopes(actor, ["write:user"]);
  requireAdmin(actor);
  const existing = await findUserRow(userId);

  const updatedRows = await db
    .update(user)
    .set({ banned: false, banReason: null, banExpires: null, updatedAt: new Date() })
    .where(eq(user.id, userId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that person.");

  if (existing.banned) {
    await writeAudit(actor, {
      propertyId: null,
      action: "user.unban",
      entityType: "user",
      entityId: updated.id,
      diff: { email: updated.email, reason: existing.banReason },
    });
  }

  return toAdminUserView(updated, null);
}

/** Signs a user out everywhere by deleting their session rows. */
export async function adminRevokeSessions(actor: Actor, userId: string): Promise<number> {
  assertScopes(actor, ["write:user"]);
  requireAdmin(actor);
  const existing = await findUserRow(userId);

  const revoked = await db
    .delete(session)
    .where(eq(session.userId, userId))
    .returning({ id: session.id });

  await writeAudit(actor, {
    propertyId: null,
    action: "user.revoke_sessions",
    entityType: "user",
    entityId: existing.id,
    diff: { email: existing.email, sessionsRevoked: revoked.length },
  });

  return revoked.length;
}

/** Sets a new password on a user's credential account (admin reset). */
export async function adminResetPassword(
  actor: Actor,
  userId: string,
  passwordInput: string,
): Promise<void> {
  assertScopes(actor, ["write:user"]);
  requireAdmin(actor);
  const password = assertPassword(passwordInput);
  const existing = await findUserRow(userId);

  const accounts = await db
    .select()
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
    .limit(1);
  const credentialAccount = accounts[0];
  if (!credentialAccount) {
    throw new ConflictError("That person doesn't sign in with a password.");
  }

  const ctx = await auth.$context;
  const passwordHash = await ctx.password.hash(password);
  await db
    .update(account)
    .set({ password: passwordHash, updatedAt: new Date() })
    .where(eq(account.id, credentialAccount.id));

  await writeAudit(actor, {
    propertyId: null,
    action: "user.reset_password",
    entityType: "user",
    entityId: existing.id,
    diff: { email: existing.email, via: "admin" },
  });
}
