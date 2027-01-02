import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import { invitations, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import {
  ConflictError,
  ForbiddenError,
  ValidationError,
} from "@/server/http/errors";
import { loadRecordForActor } from "@/server/services/recordAccess";
import {
  acceptInvitation,
  createInvitation,
  getInvitationByToken,
  listInvitations,
  revokeInvitation,
} from "@/server/services/invitations";
import {
  createProperty,
  addMember,
} from "@/server/services/properties";
import { createCredentialUser } from "@/server/auth/users";
import { auth } from "@/server/auth";
import { getActor } from "@/server/auth/actor";
import { POST as createInvitationRoute, GET as listInvitationsRoute } from "@/app/api/v1/properties/[propertyId]/invitations/route";
import { DELETE as revokeInvitationRoute } from "@/app/api/v1/properties/[propertyId]/invitations/route";
import { POST as acceptInvitationRoute } from "@/app/api/v1/invitations/[token]/accept/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];
const createdEmails: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t5-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  createdEmails.push(email);
  return { id, actor: { userId: id, isAdmin }, email };
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(invitations).where(inArray(invitations.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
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
      await db.delete(account).where(inArray(account.userId, ids));
      await db.delete(session).where(inArray(session.userId, ids));
      await db.delete(propertyMembers).where(inArray(propertyMembers.userId, ids));
      await db.delete(user).where(inArray(user.id, ids));
    }
  }
  createdUserIds.length = 0;
  createdPropertyIds.length = 0;
  createdEmails.length = 0;
}

function inviteEmail(label: string): string {
  const email = `invite-${label}-${randomUUID()}@hearth.test`;
  createdEmails.push(email);
  return email;
}

let admin: TestUser;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: { id: string; slug: string };
let propertyB: { id: string; slug: string };

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Maple Lane ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Harbor Flat ${randomUUID().slice(0, 6)}`,
    kind: "rental",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("invite creation and listing", () => {
  it("creates a single-use hashed token that expires in seven days and audits it", async () => {
    const email = inviteEmail("create");
    const { invitation, token, url } = await createInvitation(admin.actor, propertyA.id, {
      email: email.toUpperCase(),
      role: "editor",
    });

    expect(invitation.email).toBe(email);
    expect(invitation.tokenHash).not.toBe(token);
    expect(invitation.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(url).toBe(`http://localhost:3000/invite/${token}`);

    const days = (invitation.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);

    const audit = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityType, "invitation"), eq(auditEvents.entityId, invitation.id)));
    expect(audit.some((row) => row.action === "invitation.create")).toBe(true);
  });

  it("lists invitations with status and never exposes token hashes", async () => {
    const { invitation } = await createInvitation(admin.actor, propertyA.id, {
      email: inviteEmail("list"),
      role: "viewer",
    });

    const listed = await listInvitations(admin.actor, propertyA.id);
    const row = listed.find((item) => item.id === invitation.id);
    expect(row).toBeTruthy();
    expect(row?.status).toBe("pending");
    expect("tokenHash" in (row as object)).toBe(false);
  });

  it("prevents duplicate pending invites for the same email and property", async () => {
    const email = inviteEmail("dup");
    await createInvitation(admin.actor, propertyA.id, { email, role: "viewer" });
    await expect(
      createInvitation(admin.actor, propertyA.id, { email, role: "editor" }),
    ).rejects.toThrow(ConflictError);
  });
});

describe("invite acceptance", () => {
  it("creates a user and membership from an invite exactly once", async () => {
    const email = inviteEmail("accept");
    const { token, invitation } = await createInvitation(admin.actor, propertyA.id, {
      email,
      role: "editor",
    });

    const accepted = await acceptInvitation(token, {
      name: "New Person",
      password: "correct horse battery",
    });
    expect(accepted.propertyId).toBe(propertyA.id);
    expect(accepted.propertySlug).toBe(propertyA.slug);
    expect(accepted.createdUser).toBe(true);
    createdUserIds.push(accepted.userId);

    await expect(
      acceptInvitation(token, { name: "Again", password: "correct horse battery" }),
    ).rejects.toThrow(ValidationError);

    const userRow = await db.query.user.findFirst({ where: eq(user.email, email) });
    expect(userRow?.role).toBe("user");
    expect(userRow?.id).toBe(accepted.userId);

    const membership = await db.query.propertyMembers.findFirst({
      where: and(
        eq(propertyMembers.userId, accepted.userId),
        eq(propertyMembers.propertyId, propertyA.id),
      ),
    });
    expect(membership?.role).toBe("editor");

    const updated = await db.query.invitations.findFirst({
      where: eq(invitations.id, invitation.id),
    });
    expect(updated?.acceptedAt).toBeTruthy();

    const credential = await db.query.account.findFirst({
      where: and(eq(account.userId, accepted.userId), eq(account.providerId, "credential")),
    });
    expect(credential?.password).toBeTruthy();

    const audit = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, propertyA.id));
    expect(audit.some((row) => row.action === "invitation.accept")).toBe(true);
  });

  it("rejects expired, revoked, wrong-email, and unknown tokens", async () => {
    const expiredEmail = inviteEmail("expired");
    const expired = await createInvitation(admin.actor, propertyA.id, {
      email: expiredEmail,
      role: "viewer",
    });
    await db
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(invitations.id, expired.invitation.id));

    await expect(
      acceptInvitation(expired.token, {
        name: "Late Person",
        password: "correct horse battery",
      }),
    ).rejects.toThrow(/expired/i);

    const revokedEmail = inviteEmail("revoked");
    const revoked = await createInvitation(admin.actor, propertyA.id, {
      email: revokedEmail,
      role: "viewer",
    });
    await revokeInvitation(admin.actor, revoked.invitation.id);
    await expect(
      acceptInvitation(revoked.token, {
        name: "Revoked Person",
        password: "correct horse battery",
      }),
    ).rejects.toThrow(/withdrawn|revoked/i);

    const wrongEmail = inviteEmail("wrong-email");
    const wrong = await createInvitation(admin.actor, propertyA.id, {
      email: wrongEmail,
      role: "viewer",
    });
    await expect(
      acceptInvitation(wrong.token, {
        name: "Wrong Person",
        email: "someone-else@hearth.test",
        password: "correct horse battery",
      }),
    ).rejects.toThrow(/different email/i);

    await expect(
      acceptInvitation("not-a-real-token", {
        name: "Nobody",
        password: "correct horse battery",
      }),
    ).rejects.toThrow(/invite link/i);
  });

  it("adds an existing account to the property without creating a duplicate user", async () => {
    const email = inviteEmail("existing");
    const existing = await createCredentialUser({
      email,
      name: "Existing Person",
      password: "existing-password",
    });
    createdUserIds.push(existing.id);

    const { token } = await createInvitation(admin.actor, propertyA.id, {
      email,
      role: "viewer",
    });
    const accepted = await acceptInvitation(token, {
      name: "Another Name",
      password: "another-password",
    });

    expect(accepted.createdUser).toBe(false);
    expect(accepted.userId).toBe(existing.id);

    const rows = await db.select().from(user).where(eq(user.email, email));
    expect(rows).toHaveLength(1);

    const membership = await db.query.propertyMembers.findFirst({
      where: and(
        eq(propertyMembers.userId, existing.id),
        eq(propertyMembers.propertyId, propertyA.id),
      ),
    });
    expect(membership?.role).toBe("viewer");
  });
});

describe("authorization and revocation", () => {
  it("restricts creating, listing, and revoking invites to app admins", async () => {
    const email = inviteEmail("perm");
    await expect(
      createInvitation(editor.actor, propertyA.id, { email, role: "viewer" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      createInvitation(outsider.actor, propertyA.id, { email, role: "viewer" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(listInvitations(viewer.actor, propertyA.id)).rejects.toThrow(ForbiddenError);
    await expect(listInvitations(outsider.actor, propertyA.id)).rejects.toThrow(ForbiddenError);

    // Non-admin owners can no longer manage invitations, even for their own place.
    await expect(
      createInvitation(owner.actor, propertyA.id, { email, role: "viewer" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(listInvitations(owner.actor, propertyA.id)).rejects.toThrow(ForbiddenError);
    await expect(
      createInvitation(owner.actor, propertyB.id, { email, role: "viewer" }),
    ).rejects.toThrow(ForbiddenError);

    // App admins may manage every property.
    const adminInvite = await createInvitation(admin.actor, propertyB.id, {
      email,
      role: "viewer",
    });

    await expect(revokeInvitation(editor.actor, adminInvite.invitation.id)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(revokeInvitation(owner.actor, adminInvite.invitation.id)).rejects.toThrow(
      ForbiddenError,
    );
    await revokeInvitation(admin.actor, adminInvite.invitation.id);
  });

  it("marks revoked and accepted invites and rejects revoking an accepted invite", async () => {
    const email = inviteEmail("state");
    const { token, invitation } = await createInvitation(admin.actor, propertyA.id, {
      email,
      role: "viewer",
    });

    const revoked = await revokeInvitation(admin.actor, invitation.id);
    expect(revoked.status).toBe("revoked");

    const listed = await listInvitations(admin.actor, propertyA.id);
    expect(listed.find((item) => item.id === invitation.id)?.status).toBe("revoked");

    const email2 = inviteEmail("state2");
    const second = await createInvitation(admin.actor, propertyA.id, {
      email: email2,
      role: "viewer",
    });
    expect(token).toBeTruthy();
    const accepted = await acceptInvitation(second.token, {
      name: "State Person",
      password: "correct horse battery",
      email: email2,
    });
    createdUserIds.push(accepted.userId);
    await expect(revokeInvitation(admin.actor, second.invitation.id)).rejects.toThrow(
      ConflictError,
    );
  });

  it("resolves pending invite metadata from a raw token", async () => {
    const email = inviteEmail("meta");
    const { token, invitation } = await createInvitation(admin.actor, propertyA.id, {
      email,
      role: "editor",
    });

    const meta = await getInvitationByToken(token);
    expect(meta).not.toBeNull();
    expect(meta?.email).toBe(email);
    expect(meta?.role).toBe("editor");
    expect(meta?.status).toBe("pending");
    expect(meta?.propertySlug).toBe(propertyA.slug);
    expect(meta?.propertyName).toBeTruthy();

    const unknown = await getInvitationByToken("nope");
    expect(unknown).toBeNull();

    const listed = await listInvitations(admin.actor, propertyA.id);
    expect(listed.find((item) => item.id === invitation.id)?.status).toBe("pending");
  });
});

describe("invitation API routes", () => {
  it("handles create, list, accept, and revoke through route handlers", async () => {
    const routeAdminEmail = inviteEmail("route-admin");
    const routeAdmin = await createCredentialUser({
      email: routeAdminEmail,
      name: "Route Admin",
      password: "route-admin-password",
      role: "admin",
    });
    createdUserIds.push(routeAdmin.id);

    const signIn = await auth.api.signInEmail({
      body: { email: routeAdminEmail, password: "route-admin-password" },
      returnHeaders: true,
    });
    const sessionCookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(sessionCookie).toContain("=");

    const unauth = await createInvitationRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail("unauth"), role: "viewer" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(unauth.status).toBe(401);

    const inviteeEmail = inviteEmail("route-invitee");
    const created = await createInvitationRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: sessionCookie },
        body: JSON.stringify({ email: inviteeEmail, role: "editor" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as {
      invitation: { id: string; email: string };
      token: string;
      url: string;
    };
    expect(createdBody.invitation.email).toBe(inviteeEmail);
    expect(createdBody.token).toBeTruthy();
    expect(createdBody.url).toContain(createdBody.token);

    const listedResponse = await listInvitationsRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/invitations`, {
        headers: { cookie: sessionCookie },
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(listedResponse.status).toBe(200);
    const listedBody = (await listedResponse.json()) as {
      invitations: Array<Record<string, unknown>>;
    };
    const listedRow = listedBody.invitations.find(
      (item) => item.id === createdBody.invitation.id,
    );
    expect(listedRow).toBeTruthy();
    expect(listedRow?.tokenHash).toBeUndefined();

    const acceptedResponse = await acceptInvitationRoute(
      new Request(
        `http://localhost:3000/api/v1/invitations/${createdBody.token}/accept`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Route Invitee",
            email: inviteeEmail,
            password: "route-invitee-password",
          }),
        },
      ),
      { params: Promise.resolve({ token: createdBody.token }) },
    );
    expect(acceptedResponse.status).toBe(200);
    const acceptedBody = (await acceptedResponse.json()) as {
      ok: boolean;
      propertySlug: string;
      signedIn: boolean;
    };
    expect(acceptedBody.ok).toBe(true);
    expect(acceptedBody.propertySlug).toBe(propertyA.slug);
    expect(acceptedBody.signedIn).toBe(true);

    const setCookie = acceptedResponse.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(setCookie).toContain("=");
    const actor = await getActor(
      new Request("http://localhost:3000/", { headers: { cookie: setCookie } }),
    );
    expect(actor).not.toBeNull();
    expect(actor?.userId).toBeTruthy();
    if (actor) createdUserIds.push(actor.userId);

    // Accepted invitation can be confirmed by the new member's access.
    await expect(
      loadRecordForActor(actor!, "property", propertyA.id, "write"),
    ).resolves.toMatchObject({ id: propertyA.id });

    const secondInviteEmail = inviteEmail("route-revoke");
    const second = await createInvitationRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: sessionCookie },
        body: JSON.stringify({ email: secondInviteEmail, role: "viewer" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    const secondBody = (await second.json()) as { invitation: { id: string } };

    const revoked = await revokeInvitationRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${propertyA.id}/invitations?invitationId=${secondBody.invitation.id}`,
        { method: "DELETE", headers: { cookie: sessionCookie } },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(revoked.status).toBe(200);
  });
});
