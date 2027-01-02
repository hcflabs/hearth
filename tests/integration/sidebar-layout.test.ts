import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { account, session, user } from "@/server/db/schema/auth";
import { apiTokens } from "@/server/db/schema/properties";
import { auditEvents } from "@/server/db/schema/audit";
import { userNavLayouts } from "@/server/db/schema/preferences";
import { createCredentialUser } from "@/server/auth/users";
import { auth } from "@/server/auth";
import { createTokenKey } from "@/server/services/tokens";
import {
  GET as getSidebarRoute,
  PUT as putSidebarRoute,
  DELETE as deleteSidebarRoute,
} from "@/app/api/v1/account/sidebar/route";
import { DEFAULT_NAV_LAYOUT } from "@/lib/nav-layout";

const createdUserIds: string[] = [];
const createdEmails: string[] = [];

async function makeCredentialUser(label: string) {
  const email = `sidebar-${label}-${randomUUID()}@hearth.test`;
  createdEmails.push(email);
  const created = await createCredentialUser({
    email,
    name: `Sidebar ${label}`,
    password: "sidebar-test-password",
    role: "user",
  });
  createdUserIds.push(created.id);
  const signIn = await auth.api.signInEmail({
    body: { email, password: "sidebar-test-password" },
    returnHeaders: true,
  });
  const cookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(cookie).toContain("=");
  return { id: created.id, email, cookie };
}

async function cleanup(): Promise<void> {
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(auditEvents).where(inArray(auditEvents.entityId, createdUserIds));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
    await db.delete(userNavLayouts).where(inArray(userNavLayouts.userId, createdUserIds));
    await db.delete(account).where(inArray(account.userId, createdUserIds));
    await db.delete(session).where(inArray(session.userId, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdUserIds.length = 0;
  createdEmails.length = 0;
}

let alice: Awaited<ReturnType<typeof makeCredentialUser>>;
let bob: Awaited<ReturnType<typeof makeCredentialUser>>;

beforeAll(async () => {
  alice = await makeCredentialUser("alice");
  bob = await makeCredentialUser("bob");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

function requestFor(cookie: string, url = "http://localhost/api/v1/account/sidebar"): Request {
  return new Request(url, { headers: { cookie } });
}

describe("sidebar layout API", () => {
  it("returns the default layout for a user with no saved layout", async () => {
    const response = await getSidebarRoute(requestFor(alice.cookie));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.layout).toEqual(DEFAULT_NAV_LAYOUT);
  });

  it("requires a session", async () => {
    const response = await getSidebarRoute(
      new Request("http://localhost/api/v1/account/sidebar"),
    );
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error.code).toBe("unauthorized");
  });

  it("saves, normalizes, and reloads a layout", async () => {
    const put = await putSidebarRoute(
      new Request("http://localhost/api/v1/account/sidebar", {
        method: "PUT",
        headers: { cookie: alice.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          version: 1,
          pinned: ["inventory", "inventory", "not-real"],
          order: ["projects", "overview", "metrics"],
          hidden: ["metrics", "metrics"],
        }),
      }),
    );
    expect(put.status).toBe(200);
    const putBody = await put.json();
    expect(putBody.layout.pinned).toEqual(["inventory"]);
    expect(putBody.layout.hidden).toEqual(["metrics"]);

    const get = await getSidebarRoute(requestFor(alice.cookie));
    const getBody = await get.json();
    expect(getBody.layout.pinned).toEqual(["inventory"]);
    expect(getBody.layout.hidden).toEqual(["metrics"]);
  });

  it("keeps each user's layout separate", async () => {
    const response = await getSidebarRoute(requestFor(bob.cookie));
    const body = await response.json();
    expect(body.layout).toEqual(DEFAULT_NAV_LAYOUT);
  });

  it("rejects an invalid layout shape", async () => {
    const response = await putSidebarRoute(
      new Request("http://localhost/api/v1/account/sidebar", {
        method: "PUT",
        headers: { cookie: alice.cookie, "content-type": "application/json" },
        body: JSON.stringify({ version: 3, pinned: [], order: [], hidden: [] }),
      }),
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("validation_error");
  });

  it("rejects an API token with 403", async () => {
    const { token } = await createTokenKey(
      { userId: alice.id, isAdmin: false },
      { name: "sidebar-token" },
    );
    const response = await getSidebarRoute(
      new Request("http://localhost/api/v1/account/sidebar", {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.error.code).toBe("forbidden");
  });

  it("resets to the default and deletes the saved row", async () => {
    const response = await deleteSidebarRoute(
      new Request("http://localhost/api/v1/account/sidebar", {
        method: "DELETE",
        headers: { cookie: alice.cookie },
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.layout).toEqual(DEFAULT_NAV_LAYOUT);

    const rows = await db
      .select()
      .from(userNavLayouts)
      .where(eq(userNavLayouts.userId, alice.id));
    expect(rows).toHaveLength(0);
  });
});
