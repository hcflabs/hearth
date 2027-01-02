import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { createProperty } from "@/server/services/properties";
import { createTokenKey } from "@/server/services/tokens";
import {
  POST as createItemRoute,
  GET as listItemsRoute,
} from "@/app/api/v1/properties/[propertyId]/items/route";
import { GET as getItemRoute } from "@/app/api/v1/items/[itemId]/route";

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<{ id: string; actor: Actor }> {
  const id = `t22-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({ id, name: `Test ${label}`, email, role: isAdmin ? "admin" : "user" });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin } };
}

let admin: { id: string; actor: Actor };
let propertyId: string;

beforeAll(async () => {
  admin = await makeUser("admin", true);
  const created = await createProperty(admin.actor, {
    name: `Hardening Place ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyId = created.id;
  createdPropertyIds.push(propertyId);
});

afterAll(async () => {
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
    await db
      .update(properties)
      .set({ createdBy: null })
      .where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
});

describe("API hardening integration", () => {
  it("rejects a read-scope token on write endpoints with a 403 envelope", async () => {
    const { token } = await createTokenKey(admin.actor, {
      name: "Read only key",
      scopes: ["read"],
      propertyId,
    });
    const req = new Request(`http://localhost/api/v1/properties/${propertyId}/items`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Should not save", condition: "good" }),
    });
    const res = await createItemRoute(req, { params: Promise.resolve({ propertyId }) });
    expect(res.status).toBe(403);
    const body = (await res.json()) as {
      error: { code: string; message: string; required_scopes?: string[]; missing_scopes?: string[] };
    };
    expect(body.error.code).toBe("insufficient_scope");
    expect(body.error.message).toBe(
      "This API key doesn't have permission to change items. It needs write:item.",
    );
    expect(body.error.required_scopes).toEqual(["write:item"]);
    expect(body.error.missing_scopes).toEqual(["write:item"]);
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("allows read-scope tokens on read endpoints", async () => {
    const { token } = await createTokenKey(admin.actor, {
      name: "Read only key 2",
      scopes: ["read"],
      propertyId,
    });
    const res = await listItemsRoute(
      new Request(`http://localhost/api/v1/properties/${propertyId}/items`, {
        headers: { authorization: `Bearer ${token}` },
      }),
      { params: Promise.resolve({ propertyId }) },
    );
    expect(res.status).toBe(200);
  });

  it("returns a 404 envelope for missing records without leaking internal details", async () => {
    const { token } = await createTokenKey(admin.actor, {
      name: "Missing lookup key",
      scopes: ["read"],
      propertyId,
    });
    const res = await getItemRoute(
      new Request(`http://localhost/api/v1/items/${randomUUID()}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
      { params: Promise.resolve({ itemId: randomUUID() }) },
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("not_found");
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("returns validation envelopes for bad bodies", async () => {
    const { token } = await createTokenKey(admin.actor, {
      name: "Write key",
      scopes: ["write"],
      propertyId,
    });
    const req = new Request(`http://localhost/api/v1/properties/${propertyId}/items`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "" }),
    });
    const res = await createItemRoute(req, { params: Promise.resolve({ propertyId }) });
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: { code: string; issues?: Record<string, string[]> };
    };
    expect(body.error.code).toBe("validation_error");
  });

  it("requires authentication and returns the unauthorized envelope", async () => {
    const res = await listItemsRoute(
      new Request(`http://localhost/api/v1/properties/${propertyId}/items`),
      { params: Promise.resolve({ propertyId }) },
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("unauthorized");
  });
});
