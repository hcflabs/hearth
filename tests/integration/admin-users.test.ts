import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";
import {
  adminBanUser,
  adminCreateUser,
  adminListUsers,
  adminResetPassword,
  adminRevokeSessions,
  adminSetRole,
  adminUnbanUser,
} from "@/server/services/users";
import { createTokenKey, verifyApiToken } from "@/server/services/tokens";
import { auth } from "@/server/auth";
import { getActor } from "@/server/auth/actor";
import {
  GET as listUsersRoute,
  POST as createUserRoute,
} from "@/app/api/v1/admin/users/route";
import { DELETE as revokeSessionsRoute } from "@/app/api/v1/admin/users/[userId]/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdEmails: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t6-admin-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({
    id,
    name: `Admin Test ${label}`,
    email,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  createdEmails.push(email);
  return { id, actor: { userId: id, isAdmin }, email };
}

function trackEmail(label: string): string {
  const email = `t6-admin-${label}-${randomUUID()}@hearth.test`;
  createdEmails.push(email);
  return email;
}

async function cleanup(): Promise<void> {
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
    await db.delete(account).where(inArray(account.userId, createdUserIds));
    await db.delete(session).where(inArray(session.userId, createdUserIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.userId, createdUserIds));
    await db.update(properties).set({ createdBy: null }).where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  if (createdEmails.length > 0) {
    const rows = await db.select({ id: user.id }).from(user).where(inArray(user.email, createdEmails));
    const ids = rows.map((row) => row.id);
    if (ids.length > 0) {
      await db.delete(auditEvents).where(inArray(auditEvents.actorId, ids));
      await db.delete(apiTokens).where(inArray(apiTokens.userId, ids));
      await db.delete(account).where(inArray(account.userId, ids));
      await db.delete(session).where(inArray(session.userId, ids));
      await db.delete(propertyMembers).where(inArray(propertyMembers.userId, ids));
      await db.update(properties).set({ createdBy: null }).where(inArray(properties.createdBy, ids));
      await db.delete(user).where(inArray(user.id, ids));
    }
  }
  createdUserIds.length = 0;
  createdEmails.length = 0;
}

let admin: TestUser;
let member: TestUser;

beforeAll(async () => {
  admin = await makeUser("admin", true);
  member = await makeUser("member", false);
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("admin user management", () => {
  it("lists users for admins only and never exposes password hashes", async () => {
    await expect(adminListUsers(member.actor)).rejects.toBeInstanceOf(ForbiddenError);

    const users = await adminListUsers(admin.actor);
    const adminRow = users.find((row) => row.id === admin.id);
    expect(adminRow).toBeTruthy();
    expect(adminRow?.role).toBe("admin");
    expect(adminRow?.banned).toBe(false);
    expect(JSON.stringify(users)).not.toContain("passwordHash");

    const filtered = await adminListUsers(admin.actor, { search: member.email });
    expect(filtered.some((row) => row.id === member.id)).toBe(true);
    expect(filtered.every((row) => row.email.includes(member.email) || row.name.includes("member")))
      .toBe(true);
  });

  it("creates credential users with a role and audits it", async () => {
    const email = trackEmail("created");
    const created = await adminCreateUser(admin.actor, {
      name: "New Neighbour",
      email,
      password: "new-neighbour-password",
      role: "admin",
    });
    createdUserIds.push(created.id);

    expect(created.email).toBe(email);
    expect(created.role).toBe("admin");

    const stored = await db.select().from(user).where(eq(user.id, created.id)).limit(1);
    expect(stored[0]?.role).toBe("admin");
    const accounts = await db
      .select()
      .from(account)
      .where(and(eq(account.userId, created.id), eq(account.providerId, "credential")));
    expect(accounts).toHaveLength(1);

    const signedIn = await auth.api.signInEmail({
      body: { email, password: "new-neighbour-password" },
    });
    expect(signedIn.user.email).toBe(email);

    const audits = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, created.id), eq(auditEvents.action, "user.create")));
    expect(audits).toHaveLength(1);
    expect(audits[0]?.actorId).toBe(admin.id);

    await expect(
      adminCreateUser(admin.actor, {
        name: "Duplicate",
        email,
        password: "duplicate-password",
        role: "user",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      adminCreateUser(admin.actor, {
        name: "Short Password",
        email: trackEmail("short"),
        password: "short",
        role: "user",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      adminCreateUser(member.actor, {
        name: "Not Allowed",
        email: trackEmail("forbidden"),
        password: "forbidden-password",
        role: "user",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("changes roles and writes an audit event", async () => {
    const target = await makeUser("role-target", false);

    await expect(adminSetRole(member.actor, target.id, "admin")).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(adminSetRole(admin.actor, randomUUID(), "admin")).rejects.toBeInstanceOf(
      NotFoundError,
    );

    const promoted = await adminSetRole(admin.actor, target.id, "admin");
    expect(promoted.role).toBe("admin");
    const stored = await db.select().from(user).where(eq(user.id, target.id)).limit(1);
    expect(stored[0]?.role).toBe("admin");

    const audits = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, target.id), eq(auditEvents.action, "user.role")));
    expect(audits).toHaveLength(1);
    expect(audits[0]?.diff).toMatchObject({ from: "user", to: "admin" });

    await expect(adminSetRole(admin.actor, admin.id, "user")).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("bans a user, deletes sessions, revokes keys, and audits the ban", async () => {
    const email = trackEmail("ban-target");
    const created = await adminCreateUser(admin.actor, {
      name: "Ban Target",
      email,
      password: "ban-target-password",
      role: "user",
    });
    createdUserIds.push(created.id);

    const signedIn = await auth.api.signInEmail({
      body: { email, password: "ban-target-password" },
    });
    expect(signedIn.token).toBeTruthy();

    const targetActor: Actor = { userId: created.id, isAdmin: false };
    const { token } = await createTokenKey(targetActor, { name: "victim key", scopes: ["read"] });
    expect(await verifyApiToken(token)).not.toBeNull();

    await expect(adminBanUser(member.actor, created.id, "Not allowed")).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(adminBanUser(admin.actor, admin.id, "Self")).rejects.toBeInstanceOf(ConflictError);

    const banned = await adminBanUser(admin.actor, created.id, "Too many alarms");
    expect(banned.banned).toBe(true);
    expect(banned.banReason).toBe("Too many alarms");

    const stored = await db.select().from(user).where(eq(user.id, created.id)).limit(1);
    expect(stored[0]?.banned).toBe(true);
    expect(stored[0]?.banReason).toBe("Too many alarms");

    const sessions = await db.select().from(session).where(eq(session.userId, created.id));
    expect(sessions).toHaveLength(0);

    const tokens = await db.select().from(apiTokens).where(eq(apiTokens.userId, created.id));
    expect(tokens.length).toBe(1);
    expect(tokens[0]?.revokedAt).not.toBeNull();
    expect(await verifyApiToken(token)).toBeNull();

    const audits = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, created.id), eq(auditEvents.action, "user.ban")));
    expect(audits).toHaveLength(1);
    expect(audits[0]?.diff).toMatchObject({ reason: "Too many alarms", sessionsRevoked: 1 });

    const unbanned = await adminUnbanUser(admin.actor, created.id);
    expect(unbanned.banned).toBe(false);
    const afterUnban = await db.select().from(user).where(eq(user.id, created.id)).limit(1);
    expect(afterUnban[0]?.banned).toBe(false);
    expect(afterUnban[0]?.banReason).toBeNull();
  });

  it("revokes all sessions for a user and audits it", async () => {
    const email = trackEmail("session-target");
    const created = await adminCreateUser(admin.actor, {
      name: "Session Target",
      email,
      password: "session-target-password",
      role: "user",
    });
    createdUserIds.push(created.id);

    await auth.api.signInEmail({ body: { email, password: "session-target-password" } });
    await auth.api.signInEmail({ body: { email, password: "session-target-password" } });
    const before = await db.select().from(session).where(eq(session.userId, created.id));
    expect(before.length).toBeGreaterThanOrEqual(2);

    await expect(adminRevokeSessions(member.actor, created.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    const revoked = await adminRevokeSessions(admin.actor, created.id);
    expect(revoked).toBeGreaterThanOrEqual(2);
    const after = await db.select().from(session).where(eq(session.userId, created.id));
    expect(after).toHaveLength(0);

    const audits = await db
      .select()
      .from(auditEvents)
      .where(
        and(eq(auditEvents.entityId, created.id), eq(auditEvents.action, "user.revoke_sessions")),
      );
    expect(audits).toHaveLength(1);
  });

  it("resets a user's password", async () => {
    const email = trackEmail("reset-target");
    const created = await adminCreateUser(admin.actor, {
      name: "Reset Target",
      email,
      password: "original-password",
      role: "user",
    });
    createdUserIds.push(created.id);

    await expect(adminResetPassword(member.actor, created.id, "new-password")).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(adminResetPassword(admin.actor, created.id, "short")).rejects.toBeInstanceOf(
      ValidationError,
    );

    await adminResetPassword(admin.actor, created.id, "replacement-password");
    const signedIn = await auth.api.signInEmail({
      body: { email, password: "replacement-password" },
    });
    expect(signedIn.user.id).toBe(created.id);

    const audits = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, created.id), eq(auditEvents.action, "user.reset_password")));
    expect(audits).toHaveLength(1);
  });
});

describe("admin user API routes", () => {
  it("enforces admin access over session and Bearer auth", async () => {
    const unauthenticated = await listUsersRoute(
      new Request("http://localhost:3000/api/v1/admin/users"),
    );
    expect(unauthenticated.status).toBe(401);

    const adminKey = await createTokenKey(admin.actor, { name: "admin route", scopes: ["write:user"] });
    const adminBearer = { authorization: `Bearer ${adminKey.token}` };

    const listed = await listUsersRoute(
      new Request("http://localhost:3000/api/v1/admin/users", { headers: adminBearer }),
    );
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as { users: Array<{ id: string }> };
    expect(listedBody.users.some((row) => row.id === admin.id)).toBe(true);

    const createdEmail = trackEmail("route-created");
    const createdResponse = await createUserRoute(
      new Request("http://localhost:3000/api/v1/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminBearer },
        body: JSON.stringify({
          name: "Route Created",
          email: createdEmail,
          password: "route-created-password",
          role: "user",
        }),
      }),
    );
    expect(createdResponse.status).toBe(201);
    const createdBody = (await createdResponse.json()) as { user: { id: string; email: string } };
    expect(createdBody.user.email).toBe(createdEmail);
    createdUserIds.push(createdBody.user.id);

    const memberKey = await createTokenKey(member.actor, { name: "member route", scopes: ["read"] });
    const forbidden = await listUsersRoute(
      new Request("http://localhost:3000/api/v1/admin/users", {
        headers: { authorization: `Bearer ${memberKey.token}` },
      }),
    );
    expect(forbidden.status).toBe(403);

    const memberActor = await getActor(
      new Request("http://localhost:3000/api/v1/admin/users", {
        headers: { authorization: `Bearer ${memberKey.token}` },
      }),
    );
    expect(memberActor?.isAdmin).toBe(false);

    const revokeResponse = await revokeSessionsRoute(
      new Request(`http://localhost:3000/api/v1/admin/users/${createdBody.user.id}`, {
        method: "DELETE",
        headers: adminBearer,
      }),
      { params: Promise.resolve({ userId: createdBody.user.id }) },
    );
    expect(revokeResponse.status).toBe(200);

    // Creating the route user leaves a credential account behind for cleanup.
    const createdRow = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, createdEmail))
      .limit(1);
    if (createdRow[0] && !createdUserIds.includes(createdRow[0].id)) {
      createdUserIds.push(createdRow[0].id);
    }
  });
});
