import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, InsufficientScopeError, NotFoundError, ValidationError } from "@/server/http/errors";
import { loadRecordForActor } from "@/server/services/recordAccess";
import {
  createTokenKey,
  listTokenKeys,
  revokeTokenKey,
  verifyApiToken,
} from "@/server/services/tokens";
import { addMember, createProperty } from "@/server/services/properties";
import { createCredentialUser } from "@/server/auth/users";
import { getActor } from "@/server/auth/actor";
import { auth } from "@/server/auth";
import {
  GET as listTokensRoute,
  POST as createTokenRoute,
} from "@/app/api/v1/tokens/route";
import { DELETE as deleteTokenRoute } from "@/app/api/v1/tokens/[tokenId]/route";
import {
  GET as getPropertyRoute,
  PATCH as patchPropertyRoute,
} from "@/app/api/v1/properties/[propertyId]/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];
const createdEmails: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t6-${label}-${randomUUID()}`;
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

function trackEmail(label: string): string {
  const email = `t6-${label}-${randomUUID()}@hearth.test`;
  createdEmails.push(email);
  return email;
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(apiTokens).where(inArray(apiTokens.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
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
  createdPropertyIds.length = 0;
  createdEmails.length = 0;
}

let admin: TestUser;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: { id: string };
let propertyB: { id: string };

beforeAll(async () => {
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  const createdA = await createProperty(admin.actor, {
    name: `Token Place A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  const createdB = await createProperty(admin.actor, {
    name: `Token Place B ${randomUUID().slice(0, 6)}`,
    kind: "rental",
  });
  propertyA = { id: createdA.id };
  propertyB = { id: createdB.id };
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  await addMember(admin.actor, propertyB.id, owner.id, "owner");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("API token keys", () => {
  it("shows the key once and enforces scope, property scope, and revocation", async () => {
    const { token, record } = await createTokenKey(editor.actor, {
      name: "script",
      scopes: ["read"],
      propertyId: propertyA.id,
    });

    expect(token.startsWith("hsk_")).toBe(true);
    expect(token).toHaveLength(4 + 43);
    expect(record.tokenHash).not.toBe(token);
    expect(record.tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(record.tokenPrefix).toBe(token.slice(0, 8));
    expect(record.scopes).toEqual(["read:all"]);
    expect(record.propertyId).toBe(propertyA.id);

    const actor = await verifyApiToken(token);
    expect(actor).not.toBeNull();
    expect(actor?.userId).toBe(editor.id);
    expect(actor?.isAdmin).toBe(false);
    expect(actor?.token?.scopes).toEqual(["read:all"]);
    expect(actor?.token?.propertyId).toBe(propertyA.id);

    await expect(
      loadRecordForActor(actor!, "property", propertyA.id, "read"),
    ).resolves.toMatchObject({ id: propertyA.id });
    await expect(
      loadRecordForActor(actor!, "property", propertyA.id, "write"),
    ).rejects.toBeInstanceOf(InsufficientScopeError);
    await expect(
      loadRecordForActor(actor!, "property", propertyB.id, "read"),
    ).rejects.toBeInstanceOf(NotFoundError);

    const revoked = await revokeTokenKey(editor.actor, record.id);
    expect(revoked.status).toBe("revoked");
    expect(await verifyApiToken(token)).toBeNull();
  });

  it("rejects expired and banned-user keys", async () => {
    const expiring = await createTokenKey(editor.actor, {
      name: "expiring",
      scopes: ["read"],
      expiresAt: new Date(Date.now() + 60_000),
    });
    await db
      .update(apiTokens)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(apiTokens.id, expiring.record.id));
    expect(await verifyApiToken(expiring.token)).toBeNull();

    const victim = await makeUser("ban-key");
    const { token } = await createTokenKey(victim.actor, { name: "victim key", scopes: ["read"] });
    expect(await verifyApiToken(token)).not.toBeNull();
    await db.update(user).set({ banned: true, banReason: "Testing" }).where(eq(user.id, victim.id));
    expect(await verifyApiToken(token)).toBeNull();
  });

  it("validates scopes, expiry, name, and property access when creating a key", async () => {
    await expect(
      createTokenKey(editor.actor, { name: "", scopes: ["read"] }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createTokenKey(editor.actor, {
        name: "bad scopes",
        scopes: ["admin" as never],
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createTokenKey(editor.actor, { name: "empty scopes", scopes: [] }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createTokenKey(editor.actor, {
        name: "past expiry",
        scopes: ["read"],
        expiresAt: new Date(Date.now() - 60_000),
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createTokenKey(editor.actor, {
        name: "no access property",
        scopes: ["read"],
        propertyId: propertyB.id,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    await expect(
      createTokenKey(outsider.actor, {
        name: "outsider key",
        scopes: ["read"],
        propertyId: propertyA.id,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const writeKey = await createTokenKey(editor.actor, {
      name: "writer",
      scopes: ["write"],
      propertyId: propertyA.id,
    });
    const writerActor = await verifyApiToken(writeKey.token);
    expect(writerActor?.token?.scopes).toEqual(["write:all"]);
    await expect(
      loadRecordForActor(writerActor!, "property", propertyA.id, "write"),
    ).resolves.toMatchObject({ id: propertyA.id });
    await expect(
      loadRecordForActor(writerActor!, "property", propertyA.id, "read"),
    ).resolves.toMatchObject({ id: propertyA.id });

    const adminKey = await createTokenKey(admin.actor, {
      name: "admin script",
      scopes: ["read", "write"],
      propertyId: propertyB.id,
    });
    expect(adminKey.token.startsWith("hsk_")).toBe(true);
    const adminActor = await verifyApiToken(adminKey.token);
    expect(adminActor?.isAdmin).toBe(true);
    expect(adminActor?.token?.propertyId).toBe(propertyB.id);

    const viewerKey = await createTokenKey(viewer.actor, {
      name: "viewer script",
      scopes: ["write"],
      propertyId: propertyA.id,
    });
    const viewerActor = await verifyApiToken(viewerKey.token);
    await expect(
      loadRecordForActor(viewerActor!, "property", propertyA.id, "read"),
    ).resolves.toMatchObject({ id: propertyA.id });
    // A viewer's key still inherits the viewer role: it cannot write.
    await expect(
      loadRecordForActor(viewerActor!, "property", propertyA.id, "write"),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("lists only own keys and never exposes the hash", async () => {
    const mine = await createTokenKey(editor.actor, { name: "mine", scopes: ["read"] });
    const ownerKey = await createTokenKey(owner.actor, { name: "owner key", scopes: ["read"] });

    const list = await listTokenKeys(editor.actor);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((item) => item.id !== ownerKey.record.id)).toBe(true);
    expect(list.some((item) => item.id === mine.record.id)).toBe(true);
    for (const item of list) {
      expect("tokenHash" in item).toBe(false);
      expect(JSON.stringify(item)).not.toContain(mine.record.tokenHash);
      expect(item.tokenPrefix.length).toBeLessThanOrEqual(8);
    }

    await expect(revokeTokenKey(editor.actor, ownerKey.record.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("enforces read/write and property scope on property API routes via Bearer auth", async () => {
    const credentialEmail = trackEmail("route-editor");
    const credential = await createCredentialUser({
      email: credentialEmail,
      name: "Route Editor",
      password: "route-editor-password",
    });
    createdUserIds.push(credential.id);
    await addMember(admin.actor, propertyA.id, credential.id, "editor");

    const signIn = await auth.api.signInEmail({
      body: { email: credentialEmail, password: "route-editor-password" },
      returnHeaders: true,
    });
    const sessionCookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(sessionCookie).toContain("=");

    const created = await createTokenRoute(
      new Request("http://localhost:3000/api/v1/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: sessionCookie },
        body: JSON.stringify({ name: "route key", scopes: ["read", "write:api_token"], propertyId: propertyA.id }),
      }),
    );
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as {
      token: string;
      key: { id: string; tokenPrefix: string; tokenHash?: string };
    };
    expect(createdBody.token.startsWith("hsk_")).toBe(true);
    expect(createdBody.key.tokenHash).toBeUndefined();
    expect(createdBody.key.tokenPrefix).toBe(createdBody.token.slice(0, 8));

    const bearer = { authorization: `Bearer ${createdBody.token}` };

    const listed = await listTokensRoute(
      new Request("http://localhost:3000/api/v1/tokens", { headers: bearer }),
    );
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as { keys: Array<{ id: string; tokenHash?: string }> };
    expect(listedBody.keys.some((item) => item.id === createdBody.key.id)).toBe(true);
    expect(listedBody.keys.every((item) => item.tokenHash === undefined)).toBe(true);

    const readAllowed = await getPropertyRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}`, { headers: bearer }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(readAllowed.status).toBe(200);

    const readOtherProperty = await getPropertyRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyB.id}`, { headers: bearer }),
      { params: Promise.resolve({ propertyId: propertyB.id }) },
    );
    expect(readOtherProperty.status).toBe(404);

    const writeWithReadKey = await patchPropertyRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...bearer },
        body: JSON.stringify({ name: "Renamed by read-only key" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(writeWithReadKey.status).toBe(403);

    const revoked = await deleteTokenRoute(
      new Request(`http://localhost:3000/api/v1/tokens/${createdBody.key.id}`, {
        method: "DELETE",
        headers: bearer,
      }),
      { params: Promise.resolve({ tokenId: createdBody.key.id }) },
    );
    expect(revoked.status).toBe(200);

    expect(
      await getActor(
        new Request("http://localhost:3000/api/v1/tokens", {
          headers: { authorization: `Bearer ${createdBody.token}` },
        }),
      ),
    ).toBeNull();

    const unauthenticated = await listTokensRoute(
      new Request("http://localhost:3000/api/v1/tokens"),
    );
    expect(unauthenticated.status).toBe(401);

    const invalidBearer = await listTokensRoute(
      new Request("http://localhost:3000/api/v1/tokens", {
        headers: { authorization: "Bearer hsk_not-a-real-token" },
      }),
    );
    expect(invalidBearer.status).toBe(401);
  });

  it("supports revoking a key through the token API route with a session cookie", async () => {
    const credentialEmail = trackEmail("route-revoke");
    const credential = await createCredentialUser({
      email: credentialEmail,
      name: "Route Revoker",
      password: "route-revoker-password",
    });
    createdUserIds.push(credential.id);

    const signIn = await auth.api.signInEmail({
      body: { email: credentialEmail, password: "route-revoker-password" },
      returnHeaders: true,
    });
    const sessionCookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";

    const created = await createTokenRoute(
      new Request("http://localhost:3000/api/v1/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: sessionCookie },
        body: JSON.stringify({ name: "session-revoke", scopes: ["read", "write"] }),
      }),
    );
    const createdBody = (await created.json()) as { token: string; key: { id: string } };

    const listed = await listTokensRoute(
      new Request("http://localhost:3000/api/v1/tokens", {
        headers: { cookie: sessionCookie },
      }),
    );
    expect(listed.status).toBe(200);

    const revoked = await deleteTokenRoute(
      new Request(`http://localhost:3000/api/v1/tokens/${createdBody.key.id}`, {
        method: "DELETE",
        headers: { cookie: sessionCookie },
      }),
      { params: Promise.resolve({ tokenId: createdBody.key.id }) },
    );
    expect(revoked.status).toBe(200);
    const revokedBody = (await revoked.json()) as { key: { status: string; revokedAt: string } };
    expect(revokedBody.key.status).toBe("revoked");
    expect(revokedBody.key.revokedAt).toBeTruthy();

    expect(await verifyApiToken(createdBody.token)).toBeNull();
  });
});

describe("API token audit trail", () => {
  it("records create and revoke events without raw keys or hashes", async () => {
    const { token, record } = await createTokenKey(editor.actor, {
      name: "audited",
      scopes: ["read"],
    });
    await revokeTokenKey(editor.actor, record.id);

    const events = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, record.id));
    const actions = events.map((event) => event.action).sort();
    expect(actions).toEqual(["token.create", "token.revoke"]);
    const serialized = JSON.stringify(events.map((event) => event.diff));
    expect(serialized).not.toContain(token);
    expect(serialized).not.toContain(record.tokenHash);
  });

  it("rejects unknown properties when creating a scoped key", async () => {
    await expect(
      createTokenKey(admin.actor, {
        name: "missing property",
        scopes: ["read"],
        propertyId: randomUUID(),
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
