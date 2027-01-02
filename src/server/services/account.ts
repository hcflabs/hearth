import { assertScopes } from "@/server/auth/scopes";
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "@/server/db";
import { session, user } from "@/server/db/schema/auth";
import type { Actor } from "@/server/auth/types";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import { writeAudit } from "./audit";

export interface OwnProfile {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: Date;
}

export interface OwnSessionView {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
}

export async function getOwnProfile(actor: Actor): Promise<OwnProfile | null> {
  assertScopes(actor, ["read:user"]);
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(eq(user.id, actor.userId))
    .limit(1);
  return rows[0] ?? null;
}

/** Updates the signed-in person's display name and writes an audit event. */
export async function updateOwnProfile(actor: Actor, nameInput: unknown): Promise<OwnProfile> {
  assertScopes(actor, ["write:user"]);
  const name = typeof nameInput === "string" ? nameInput.trim() : "";
  if (!name) {
    throw new ValidationError("Tell us your name.", { name: ["A name is required."] });
  }
  if (name.length > 160) {
    throw new ValidationError("That name is a little too long.", {
      name: ["Keep the name under 160 characters."],
    });
  }

  const rows = await db
    .update(user)
    .set({ name, updatedAt: new Date() })
    .where(eq(user.id, actor.userId))
    .returning({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    });
  const updated = rows[0];
  if (!updated) throw new NotFoundError("We couldn't find your account.");

  await writeAudit(actor, {
    propertyId: null,
    action: "user.profile",
    entityType: "user",
    entityId: updated.id,
    diff: { name },
  });

  return updated;
}

/** Lists the caller's own active sessions (no session tokens). */
export async function listOwnSessions(actor: Actor): Promise<OwnSessionView[]> {
  assertScopes(actor, ["read:user"]);
  return db
    .select({
      id: session.id,
      userAgent: session.userAgent,
      ipAddress: session.ipAddress,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      expiresAt: session.expiresAt,
    })
    .from(session)
    .where(eq(session.userId, actor.userId))
    .orderBy(desc(session.updatedAt));
}

/** Revokes one of the caller's sessions. */
export async function revokeOwnSession(
  actor: Actor,
  sessionId: string,
): Promise<boolean> {
  assertScopes(actor, ["write:user"]);
  if (!sessionId) {
    throw new ValidationError("Tell us which session to sign out.");
  }
  const revoked = await db
    .delete(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, actor.userId)))
    .returning({ id: session.id });
  return revoked.length > 0;
}

/** Signs the caller out of every session except the current one. */
export async function revokeOtherOwnSessions(
  actor: Actor,
  currentSessionId: string | null,
): Promise<number> {
  assertScopes(actor, ["write:user"]);
  const condition =
    currentSessionId && currentSessionId.length > 0
      ? and(eq(session.userId, actor.userId), ne(session.id, currentSessionId))
      : eq(session.userId, actor.userId);
  const revoked = await db.delete(session).where(condition).returning({ id: session.id });
  return revoked.length;
}
