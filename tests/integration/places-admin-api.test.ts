import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import { invitations, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { auth } from "@/server/auth";
import { createCredentialUser } from "@/server/auth/users";
import { addMember, canManageProperty, createProperty } from "@/server/services/properties";
import { createInvitation } from "@/server/services/invitations";
import {
  PATCH as patchPropertyRoute,
  DELETE as deletePropertyRoute,
} from "@/app/api/v1/properties/[propertyId]/route";
import {
  GET as listMembersRoute,
  POST as addMemberRoute,
  PATCH as patchMemberRoute,
  DELETE as deleteMemberRoute,
} from "@/app/api/v1/properties/[propertyId]/members/route";
import {
  GET as listInvitationsRoute,
  POST as createInvitationRoute,
  DELETE as revokeInvitationRoute,
} from "@/app/api/v1/properties/[propertyId]/invitations/route";

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];
const createdEmails: string[] = [];

async function makeCredentialUser(label: string, role: "admin" | "user") {
  const email = `places-${label}-${randomUUID()}@hearth.test`;
  createdEmails.push(email);
  const created = await createCredentialUser({
    email,
    name: `Places ${label}`,
    password: "places-test-password",
    role,
  });
  createdUserIds.push(created.id);
  const signIn = await auth.api.signInEmail({
    body: { email, password: "places-test-password" },
    returnHeaders: true,
  });
  const cookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(cookie).toContain("=");
  return { id: created.id, email, cookie, actor: { userId: created.id, isAdmin: role === "admin" } as Actor };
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
  createdUserIds.length = 0;
  createdPropertyIds.length = 0;
  createdEmails.length = 0;
}

let admin: Awaited<ReturnType<typeof makeCredentialUser>>;
let owner: Awaited<ReturnType<typeof makeCredentialUser>>;
let propertyId: string;
let invitationId: string;

function routeContext(id: string) {
  return { params: Promise.resolve({ propertyId: id }) };
}

function jsonRequest(url: string, method: string, cookie: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json", cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function expectForbidden(response: Response) {
  expect(response.status).toBe(403);
  const body = (await response.json()) as { error: { code: string; message: string } };
  expect(body.error.code).toBe("forbidden");
  expect(body.error.message).toBeTruthy();
}

beforeAll(async () => {
  await cleanup();
  admin = await makeCredentialUser("admin", "admin");
  owner = await makeCredentialUser("owner", "user");
  const property = await createProperty(admin.actor, {
    name: `Admin Places ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyId = property.id;
  createdPropertyIds.push(propertyId);
  await addMember(admin.actor, propertyId, owner.id, "owner");
  const { invitation } = await createInvitation(admin.actor, propertyId, {
    email: `places-invitee-${randomUUID()}@hearth.test`,
    role: "viewer",
  });
  invitationId = invitation.id;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("places management API is app-admin only", () => {
  it("returns the 403 forbidden envelope to a non-admin owner on every management endpoint", async () => {
    const base = `http://localhost:3000/api/v1/properties/${propertyId}`;

    await expectForbidden(
      await patchPropertyRoute(
        jsonRequest(base, "PATCH", owner.cookie, { name: "Owner rename" }),
        routeContext(propertyId),
      ),
    );
    await expectForbidden(
      await deletePropertyRoute(
        jsonRequest(base, "DELETE", owner.cookie),
        routeContext(propertyId),
      ),
    );

    await expectForbidden(
      await listMembersRoute(jsonRequest(`${base}/members`, "GET", owner.cookie), routeContext(propertyId)),
    );
    await expectForbidden(
      await addMemberRoute(
        jsonRequest(`${base}/members`, "POST", owner.cookie, { userId: owner.id, role: "viewer" }),
        routeContext(propertyId),
      ),
    );
    await expectForbidden(
      await patchMemberRoute(
        jsonRequest(`${base}/members`, "PATCH", owner.cookie, { userId: owner.id, role: "editor" }),
        routeContext(propertyId),
      ),
    );
    await expectForbidden(
      await deleteMemberRoute(
        jsonRequest(`${base}/members?userId=${owner.id}`, "DELETE", owner.cookie),
        routeContext(propertyId),
      ),
    );

    await expectForbidden(
      await listInvitationsRoute(
        jsonRequest(`${base}/invitations`, "GET", owner.cookie),
        routeContext(propertyId),
      ),
    );
    await expectForbidden(
      await createInvitationRoute(
        jsonRequest(`${base}/invitations`, "POST", owner.cookie, {
          email: `places-new-${randomUUID()}@hearth.test`,
          role: "viewer",
        }),
        routeContext(propertyId),
      ),
    );
    await expectForbidden(
      await revokeInvitationRoute(
        jsonRequest(`${base}/invitations?invitationId=${invitationId}`, "DELETE", owner.cookie),
        routeContext(propertyId),
      ),
    );
  });

  it("keeps reading the property open to the non-admin owner", async () => {
    const { GET } = await import("@/app/api/v1/properties/[propertyId]/route");
    const response = await GET(
      jsonRequest(`http://localhost:3000/api/v1/properties/${propertyId}`, "GET", owner.cookie),
      routeContext(propertyId),
    );
    expect(response.status).toBe(200);
  });

  it("lets admins load and save places settings at the API level", async () => {
    const base = `http://localhost:3000/api/v1/properties/${propertyId}`;

    const patched = await patchPropertyRoute(
      jsonRequest(base, "PATCH", admin.cookie, { city: "Admin City" }),
      routeContext(propertyId),
    );
    expect(patched.status).toBe(200);
    const patchedBody = (await patched.json()) as { property: { city: string } };
    expect(patchedBody.property.city).toBe("Admin City");

    const members = await listMembersRoute(
      jsonRequest(`${base}/members`, "GET", admin.cookie),
      routeContext(propertyId),
    );
    expect(members.status).toBe(200);

    const listedInvites = await listInvitationsRoute(
      jsonRequest(`${base}/invitations`, "GET", admin.cookie),
      routeContext(propertyId),
    );
    expect(listedInvites.status).toBe(200);

    const revoked = await revokeInvitationRoute(
      jsonRequest(`${base}/invitations?invitationId=${invitationId}`, "DELETE", admin.cookie),
      routeContext(propertyId),
    );
    expect(revoked.status).toBe(200);
  });

  it("reports canManageProperty false for non-admin owners and true for admins", async () => {
    expect(await canManageProperty(owner.actor, propertyId)).toBe(false);
    expect(await canManageProperty(admin.actor, propertyId)).toBe(true);
  });
});