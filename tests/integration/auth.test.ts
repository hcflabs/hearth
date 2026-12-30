import { afterAll, beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { account, session, user } from "@/server/db/schema/auth";
import { ensureInitialAdmin } from "@/server/auth/bootstrap";
import { createCredentialUser } from "@/server/auth/users";
import { getActor } from "@/server/auth/actor";
import { auth } from "@/server/auth";

const adminEmail = process.env.INITIAL_ADMIN_EMAIL ?? "admin@hearth.test";
const adminPassword = process.env.INITIAL_ADMIN_PASSWORD ?? "hearth-admin-password";

async function clearUsers() {
  await db.delete(session);
  await db.delete(account);
  await db.delete(user);
}

beforeEach(async () => {
  await clearUsers();
});

afterAll(async () => {
  await clearUsers();
  await pool.end();
});

it("creates exactly one admin when bootstrap runs twice", async () => {
  await ensureInitialAdmin();
  await ensureInitialAdmin();

  const users = await db.select().from(user);
  expect(users).toHaveLength(1);
  expect(users[0]?.email).toBe(adminEmail);
  expect(users[0]?.role).toBe("admin");

  const admins = await db.select().from(user).where(eq(user.role, "admin"));
  expect(admins).toHaveLength(1);
});

it("leaves existing users alone when bootstrap runs after the first user exists", async () => {
  await createCredentialUser({
    email: "first@hearth.test",
    name: "First Person",
    password: "first-persons-password",
  });

  await ensureInitialAdmin();

  const users = await db.select().from(user);
  expect(users).toHaveLength(1);
  expect(users[0]?.email).toBe("first@hearth.test");
  expect(users[0]?.role).toBe("user");
});

it("lets the bootstrapped admin sign in with email and password", async () => {
  await ensureInitialAdmin();

  const result = await auth.api.signInEmail({
    body: { email: adminEmail, password: adminPassword },
  });

  expect(result.user.email).toBe(adminEmail);
  expect(result.token).toBeTruthy();
  expect(result.redirect).toBe(false);
});

it("resolves a session cookie into an admin actor and returns null without one", async () => {
  await ensureInitialAdmin();

  const { headers, response } = await auth.api.signInEmail({
    body: { email: adminEmail, password: adminPassword },
    returnHeaders: true,
  });
  expect(response.user.email).toBe(adminEmail);

  const sessionCookie = headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(sessionCookie).toContain("=");

  const actor = await getActor(
    new Request("http://localhost:3000/api/v1/properties", {
      headers: { cookie: sessionCookie },
    }),
  );
  expect(actor).not.toBeNull();
  expect(actor?.isAdmin).toBe(true);
  expect(actor?.userId).toBe(response.user.id);

  const anonymous = await getActor(new Request("http://localhost:3000/"));
  expect(anonymous).toBeNull();
});
