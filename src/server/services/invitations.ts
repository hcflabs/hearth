import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { addDays, isBefore } from "date-fns";
import { db } from "@/server/db";
import { account, user } from "@/server/db/schema/auth";
import {
  invitations,
  properties,
  propertyMembers,
  type PropertyMemberRole,
} from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { auth } from "@/server/auth";
import { config } from "@/server/config";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";
import { writeAudit } from "./audit";
import { parsePropertyRole, requireAppAdmin, requirePropertyAccess, type PropertyRole } from "./authorization";

export type Invitation = typeof invitations.$inferSelect;

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export interface InvitationView {
  id: string;
  email: string;
  propertyId: string;
  role: PropertyRole;
  status: InvitationStatus;
  invitedBy: string | null;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface InvitationMeta {
  id: string;
  email: string;
  role: PropertyRole;
  status: InvitationStatus;
  expiresAt: Date;
  propertyId: string;
  propertyName: string;
  propertySlug: string;
}

export interface CreateInvitationInput {
  email: string;
  role: PropertyRole | string;
}

export interface CreateInvitationResult {
  invitation: Invitation;
  token: string;
  url: string;
}

export interface AcceptInvitationInput {
  name: string;
  password: string;
  email?: string;
}

export interface AcceptInvitationResult {
  userId: string;
  propertyId: string;
  propertySlug: string;
  email: string;
  createdUser: boolean;
}

const INVITE_TTL_DAYS = 7;
const MIN_PASSWORD_LENGTH = 8;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function hashesMatch(rawHash: string, storedHash: string): boolean {
  const left = Buffer.from(rawHash, "hex");
  const right = Buffer.from(storedHash, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new ValidationError("Enter a valid email address.", {
      email: ["Enter a valid email address."],
    });
  }
  return email;
}

export function invitationStatus(invitation: {
  acceptedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
}, now: Date = new Date()): InvitationStatus {
  if (invitation.acceptedAt) return "accepted";
  if (invitation.revokedAt) return "revoked";
  if (isBefore(invitation.expiresAt, now)) return "expired";
  return "pending";
}

export function toInvitationView(invitation: Invitation, now: Date = new Date()): InvitationView {
  return {
    id: invitation.id,
    email: invitation.email,
    propertyId: invitation.propertyId,
    role: parsePropertyRole(invitation.role),
    status: invitationStatus(invitation, now),
    invitedBy: invitation.invitedBy,
    expiresAt: invitation.expiresAt,
    acceptedAt: invitation.acceptedAt,
    revokedAt: invitation.revokedAt,
    createdAt: invitation.createdAt,
  };
}

function invitationUrl(rawToken: string): string {
  const base = config.APP_URL.replace(/\/+$/g, "");
  return `${base}/invite/${rawToken}`;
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
 * Creates a single-use invitation for an email + property role. App admins
 * only. The raw token is returned exactly once; only its sha256 hash is stored.
 */
export async function createInvitation(
  actor: Actor,
  propertyId: string,
  input: CreateInvitationInput,
): Promise<CreateInvitationResult> {
  requireAppAdmin(actor);
  await requirePropertyAccess(actor, propertyId, "owner", "write");
  await assertActiveProperty(propertyId);

  const email = normalizeEmail(typeof input.email === "string" ? input.email : "");
  const role: PropertyRole = parsePropertyRole(input.role);

  const now = new Date();

  const existingPending = await db
    .select()
    .from(invitations)
    .where(
      and(
        eq(invitations.propertyId, propertyId),
        eq(invitations.email, email),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
      ),
    );
  if (existingPending.some((row) => invitationStatus(row, now) === "pending")) {
    throw new ConflictError("There's already a pending invite for that email.");
  }

  const existingUserRows = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .limit(1);
  const existingUser = existingUserRows[0];
  if (existingUser) {
    const membership = await db
      .select({ id: propertyMembers.id })
      .from(propertyMembers)
      .where(
        and(
          eq(propertyMembers.propertyId, propertyId),
          eq(propertyMembers.userId, existingUser.id),
        ),
      )
      .limit(1);
    if (membership[0]) {
      throw new ConflictError("That person is already part of this property.");
    }
  }

  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(token);
  const expiresAt = addDays(now, INVITE_TTL_DAYS);

  const inserted = await db
    .insert(invitations)
    .values({
      email,
      propertyId,
      role,
      tokenHash,
      invitedBy: actor.userId,
      expiresAt,
    })
    .returning();
  const invitation = inserted[0];
  if (!invitation) throw new Error("Invitation insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "invitation.create",
    entityType: "invitation",
    entityId: invitation.id,
    diff: { email, role, expiresAt: expiresAt.toISOString() },
  });

  return { invitation, token, url: invitationUrl(token) };
}

/** Lists invitations for a property with computed status, never token hashes. */
export async function listInvitations(
  actor: Actor,
  propertyId: string,
): Promise<InvitationView[]> {
  requireAppAdmin(actor);
  await requirePropertyAccess(actor, propertyId, "owner", "read");
  await assertActiveProperty(propertyId);

  const rows = await db
    .select()
    .from(invitations)
    .where(eq(invitations.propertyId, propertyId))
    .orderBy(desc(invitations.createdAt));

  const now = new Date();
  return rows.map((row) => toInvitationView(row, now));
}

/** Revokes a pending invitation. Accepting or revoking twice is rejected/kept calm. */
export async function revokeInvitation(
  actor: Actor,
  invitationId: string,
  expectedPropertyId?: string,
): Promise<InvitationView> {
  requireAppAdmin(actor);
  const rows = await db.select().from(invitations).where(eq(invitations.id, invitationId)).limit(1);
  const invitation = rows[0];
  if (!invitation) throw new NotFoundError("We couldn't find that invitation.");
  if (expectedPropertyId && invitation.propertyId !== expectedPropertyId) {
    throw new NotFoundError("We couldn't find that invitation.");
  }

  await requirePropertyAccess(actor, invitation.propertyId, "owner", "write");

  if (invitation.acceptedAt) {
    throw new ConflictError("That invitation has already been accepted.");
  }
  if (invitation.revokedAt) {
    return toInvitationView(invitation);
  }

  const updatedRows = await db
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(eq(invitations.id, invitation.id))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that invitation.");

  await writeAudit(actor, {
    propertyId: invitation.propertyId,
    action: "invitation.revoke",
    entityType: "invitation",
    entityId: invitation.id,
    diff: { email: invitation.email, role: invitation.role },
  });

  return toInvitationView(updated);
}

/**
 * Server-side token lookup for the /invite/[token] page. Returns null for
 * unknown tokens; known tokens include status so the page can explain
 * expired/revoked/used states without revealing the hash.
 */
export async function getInvitationByToken(rawToken: string): Promise<InvitationMeta | null> {
  if (!rawToken || rawToken.length > 200) return null;
  const tokenHash = hashToken(rawToken);
  const rows = await db
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      revokedAt: invitations.revokedAt,
      propertyId: invitations.propertyId,
      propertyName: properties.name,
      propertySlug: properties.slug,
      tokenHash: invitations.tokenHash,
    })
    .from(invitations)
    .innerJoin(properties, eq(invitations.propertyId, properties.id))
    .where(eq(invitations.tokenHash, tokenHash))
    .limit(1);

  const row = rows[0];
  if (!row || !hashesMatch(tokenHash, row.tokenHash)) return null;

  return {
    id: row.id,
    email: row.email,
    role: parsePropertyRole(row.role),
    status: invitationStatus(row),
    expiresAt: row.expiresAt,
    propertyId: row.propertyId,
    propertyName: row.propertyName,
    propertySlug: row.propertySlug,
  };
}

function assertPassword(password: string): void {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      { password: [`Use at least ${MIN_PASSWORD_LENGTH} characters.`] },
    );
  }
}

function assertName(name: string): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed) {
    throw new ValidationError("Tell us your name so we know who you are.", {
      name: ["A name is required."],
    });
  }
  if (trimmed.length > 160) {
    throw new ValidationError("That name is a little too long.", {
      name: ["Keep the name under 160 characters."],
    });
  }
  return trimmed;
}

/**
 * Accepts a single-use invitation. Bypasses ALLOW_SIGNUP only for the invited
 * email: if no account exists, a credential user is created; if one exists it
 * is reused. Membership creation and marking the invite accepted happen in one
 * transaction with a row lock so a token can only be redeemed once.
 */
export async function acceptInvitation(
  rawToken: string,
  input: AcceptInvitationInput,
): Promise<AcceptInvitationResult> {
  if (!rawToken || typeof rawToken !== "string" || rawToken.length > 200) {
    throw new ValidationError("This invite link isn't valid.");
  }

  const tokenHash = hashToken(rawToken);
  const lookup = await db
    .select({
      invitation: invitations,
      propertySlug: properties.slug,
    })
    .from(invitations)
    .innerJoin(properties, eq(invitations.propertyId, properties.id))
    .where(eq(invitations.tokenHash, tokenHash))
    .limit(1);

  const found = lookup[0];
  if (!found || !hashesMatch(tokenHash, found.invitation.tokenHash)) {
    throw new ValidationError("This invite link isn't valid.");
  }

  const invitation = found.invitation;

  if (invitation.revokedAt) {
    throw new ValidationError("This invite has been revoked. Ask for a fresh link.");
  }
  if (invitation.acceptedAt) {
    throw new ValidationError("This invite has already been used. Try signing in instead.");
  }
  if (isBefore(invitation.expiresAt, new Date())) {
    throw new ValidationError("This invite has expired. Ask for a fresh link.");
  }

  if (input.email !== undefined) {
    const supplied = normalizeEmail(input.email);
    if (supplied !== invitation.email) {
      throw new ValidationError("This invite was sent to a different email address.", {
        email: ["Use the email address this invite was sent to."],
      });
    }
  }

  const name = assertName(input.name);
  assertPassword(input.password);

  const ctx = await auth.$context;
  const passwordHash = await ctx.password.hash(input.password);

  const outcome = await db.transaction(async (tx) => {
    const lockedRows = await tx
      .select()
      .from(invitations)
      .where(eq(invitations.id, invitation.id))
      .limit(1)
      .for("update");
    const locked = lockedRows[0];
    if (!locked) throw new ValidationError("This invite link isn't valid.");

    if (locked.revokedAt) {
      throw new ValidationError("This invite has been revoked. Ask for a fresh link.");
    }
    if (locked.acceptedAt) {
      throw new ValidationError("This invite has already been used. Try signing in instead.");
    }
    if (isBefore(locked.expiresAt, new Date())) {
      throw new ValidationError("This invite has expired. Ask for a fresh link.");
    }

    const existingUsers = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, locked.email))
      .limit(1);
    const existing = existingUsers[0];

    let userId: string;
    let createdUser = false;
    if (existing) {
      userId = existing.id;
    } else {
      userId = randomUUID();
      createdUser = true;
      await tx.insert(user).values({
        id: userId,
        name,
        email: locked.email,
        role: "user",
        emailVerified: false,
      });
      await tx.insert(account).values({
        id: randomUUID(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: passwordHash,
      });
    }

    await tx
      .insert(propertyMembers)
      .values({
        propertyId: locked.propertyId,
        userId,
        role: locked.role as PropertyMemberRole,
        createdBy: locked.invitedBy ?? null,
      })
      .onConflictDoNothing();

    const updatedRows = await tx
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(eq(invitations.id, locked.id))
      .returning({ id: invitations.id });
    if (updatedRows.length === 0) {
      throw new ValidationError("This invite has already been used. Try signing in instead.");
    }

    return { userId, createdUser, propertySlug: found.propertySlug, email: locked.email, propertyId: locked.propertyId };
  });

  if (outcome.createdUser) {
    await writeAudit(
      { userId: outcome.userId },
      {
        propertyId: null,
        action: "user.create",
        entityType: "user",
        entityId: outcome.userId,
        diff: { email: outcome.email, via: "invitation", invitationId: invitation.id },
      },
    );
  }

  await writeAudit(
    { userId: outcome.userId },
    {
      propertyId: outcome.propertyId,
      action: "invitation.accept",
      entityType: "invitation",
      entityId: invitation.id,
      diff: {
        email: outcome.email,
        role: invitation.role,
        createdUser: outcome.createdUser,
        invitedBy: invitation.invitedBy,
      },
    },
  );

  return {
    userId: outcome.userId,
    propertyId: outcome.propertyId,
    propertySlug: outcome.propertySlug,
    email: outcome.email,
    createdUser: outcome.createdUser,
  };
}

export type { PropertyRole };

export interface AdminInvitationView extends InvitationView {
  propertyName: string;
  propertySlug: string;
}

/**
 * Lists every invitation across all properties for /admin/invitations.
 * App admins only; never includes token hashes.
 */
export async function listAllInvitations(actor: Actor): Promise<AdminInvitationView[]> {
  if (!actor.isAdmin) {
    throw new ForbiddenError("Only app admins can see every invitation.");
  }

  const rows = await db
    .select({
      invitation: invitations,
      propertyName: properties.name,
      propertySlug: properties.slug,
    })
    .from(invitations)
    .innerJoin(properties, eq(invitations.propertyId, properties.id))
    .orderBy(desc(invitations.createdAt));

  const now = new Date();
  return rows.map((row) => ({
    ...toInvitationView(row.invitation, now),
    propertyName: row.propertyName,
    propertySlug: row.propertySlug,
  }));
}
