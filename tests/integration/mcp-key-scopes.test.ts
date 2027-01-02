import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { apiTokens } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { hasApiTokenScope } from "@/server/auth/scopes";
import { ValidationError } from "@/server/http/errors";
import { McpAuthError, resolveMcpActor } from "@/server/mcp/auth";
import { createTokenKey, listTokenKeys, verifyApiToken } from "@/server/services/tokens";
import { POST as createTokenRoute } from "@/app/api/v1/tokens/route";

const createdUserIds: string[] = [];
const TEST_LABEL = "mcp-key-scopes";

function rawToken(): string {
  return `hsk_${randomBytes(32).toString("base64url")}`;
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function cleanup(): Promise<void> {
  if (createdUserIds.length === 0) return;
  await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
  await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
  await db.delete(user).where(inArray(user.id, createdUserIds));
  createdUserIds.length = 0;
}

let admin: { id: string; actor: Actor };

beforeAll(async () => {
  const existing = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, `${TEST_LABEL}@hearth.test`));
  if (existing.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, existing.map((row) => row.id)));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, existing.map((row) => row.id)));
    await db.delete(user).where(inArray(user.id, existing.map((row) => row.id)));
  }

  const id = `${TEST_LABEL}-admin-${randomUUID()}`;
  await db.insert(user).values({
    id,
    name: "Scope Admin",
    email: `${TEST_LABEL}@hearth.test`,
    role: "admin",
  });
  createdUserIds.push(id);
  admin = { id, actor: { userId: id, isAdmin: true } };
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("API key scope storage", () => {
  it("defaults to read:all and canonicalizes legacy read/write on creation", async () => {
    const defaultKey = await createTokenKey(admin.actor, { name: "default key" });
    expect(defaultKey.record.scopes).toEqual(["read:all"]);

    const legacyRead = await createTokenKey(admin.actor, {
      name: "legacy read",
      scopes: ["read"],
    });
    expect(legacyRead.record.scopes).toEqual(["read:all"]);
    const readActor = await verifyApiToken(legacyRead.token);
    expect(readActor?.token?.scopes).toEqual(["read:all"]);

    const legacyWrite = await createTokenKey(admin.actor, {
      name: "legacy write",
      scopes: ["write"],
    });
    expect(legacyWrite.record.scopes).toEqual(["write:all"]);
    const writeActor = await verifyApiToken(legacyWrite.token);
    expect(writeActor?.token?.scopes).toEqual(["write:all"]);

    const scoped = await createTokenKey(admin.actor, {
      name: "item writer",
      scopes: ["read:all", "write:item"],
    });
    expect(scoped.record.scopes).toEqual(["read:all", "write:item"]);

    const views = await listTokenKeys(admin.actor);
    const view = views.find((item) => item.id === scoped.record.id);
    expect(view?.scopes).toEqual(["read:all", "write:item"]);

    await expect(
      createTokenKey(admin.actor, { name: "bad scope", scopes: ["read:bogus" as never] }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createTokenKey(admin.actor, { name: "empty scopes", scopes: [] }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("keeps pre-migration stored legacy scopes working at runtime", async () => {
    const hashes: string[] = [];
    const raw = rawToken();
    const hash = tokenHash(raw);
    hashes.push(hash);

    await pool.query('ALTER TABLE "api_tokens" DROP CONSTRAINT IF EXISTS "api_tokens_scopes_not_legacy_check"');
    try {
      await db.insert(apiTokens).values({
        userId: admin.id,
        name: "stored legacy read",
        tokenPrefix: raw.slice(0, 8),
        tokenHash: hash,
        scopes: ["read"] as never,
      });

      const actor = await verifyApiToken(raw);
      expect(actor?.token?.scopes).toEqual(["read:all"]);
      expect(hasApiTokenScope(actor?.token?.scopes, "read:item")).toBe(true);
      expect(hasApiTokenScope(actor?.token?.scopes, "read:project")).toBe(true);
      expect(hasApiTokenScope(actor?.token?.scopes, "write:item")).toBe(false);

      const legacyWriteRaw = rawToken();
      hashes.push(tokenHash(legacyWriteRaw));
      await db.insert(apiTokens).values({
        userId: admin.id,
        name: "stored legacy write",
        tokenPrefix: legacyWriteRaw.slice(0, 8),
        tokenHash: tokenHash(legacyWriteRaw),
        scopes: ["write"] as never,
      });
      const writer = await verifyApiToken(legacyWriteRaw);
      expect(writer?.token?.scopes).toEqual(["write:all"]);
      expect(hasApiTokenScope(writer?.token?.scopes, "write:item")).toBe(true);
      expect(hasApiTokenScope(writer?.token?.scopes, "write:project")).toBe(true);
    } finally {
      await db.delete(apiTokens).where(inArray(apiTokens.tokenHash, hashes));
      await pool.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conname = 'api_tokens_scopes_not_legacy_check'
              AND conrelid = '"api_tokens"'::regclass
          ) THEN
            ALTER TABLE "api_tokens"
              ADD CONSTRAINT "api_tokens_scopes_not_legacy_check"
              CHECK (NOT ("scopes" && ARRAY['read', 'write']::text[]));
          END IF;
        END $$;
      `);
    }
  });

  it("enforces the non-empty and non-legacy database constraints", async () => {
    const rows = await pool.query(`
      select conname from pg_constraint
      where conname in (
        'api_tokens_scopes_nonempty_check',
        'api_tokens_scopes_not_legacy_check'
      )
    `);
    expect(rows.rows).toHaveLength(2);

    await expect(
      db.insert(apiTokens).values({
        userId: admin.id,
        name: "empty",
        tokenPrefix: "hsk_empty",
        tokenHash: tokenHash(rawToken()),
        scopes: [] as never,
      }),
    ).rejects.toThrow();

    await expect(
      db.insert(apiTokens).values({
        userId: admin.id,
        name: "legacy",
        tokenPrefix: "hsk_legacy",
        tokenHash: tokenHash(rawToken()),
        scopes: ["read"] as never,
      }),
    ).rejects.toThrow();
  });
});

describe("token issuance defaults over HTTP", () => {
  it("applies read:all when scopes are omitted and rejects an explicit empty list", async () => {
    const caller = await createTokenKey(admin.actor, {
      name: "token-issuer",
      scopes: ["read:all", "write:api_token"],
    });
    const headers = {
      authorization: `Bearer ${caller.token}`,
      "content-type": "application/json",
    };

    const omitted = await createTokenRoute(
      new Request("http://localhost/api/v1/tokens", {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "omitted scopes key" }),
      }),
    );
    expect(omitted.status).toBe(201);
    const omittedBody = (await omitted.json()) as {
      token: string;
      key: { scopes: string[] };
    };
    expect(omittedBody.key.scopes).toEqual(["read:all"]);
    const omittedActor = await verifyApiToken(omittedBody.token);
    expect(omittedActor?.token?.scopes).toEqual(["read:all"]);

    const empty = await createTokenRoute(
      new Request("http://localhost/api/v1/tokens", {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "empty scopes key", scopes: [] }),
      }),
    );
    expect(empty.status).toBe(400);
    const emptyBody = (await empty.json()) as {
      error: { code: string; issues?: Record<string, string[]> };
    };
    expect(emptyBody.error.code).toBe("validation_error");
    expect(emptyBody.error.issues?.scopes).toContain(
      "Pick at least one scope, or omit scopes for read-only.",
    );

    const scoped = await createTokenRoute(
      new Request("http://localhost/api/v1/tokens", {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: "scoped key",
          scopes: ["read:all", "write:item"],
        }),
      }),
    );
    expect(scoped.status).toBe(201);
    const scopedBody = (await scoped.json()) as { key: { scopes: string[] } };
    expect(scopedBody.key.scopes).toEqual(["read:all", "write:item"]);
  });
});

describe("MCP startup scope rules", () => {
  it("starts with read-only keys and rejects keys with no recognized scopes", async () => {
    const { token } = await createTokenKey(admin.actor, {
      name: "startup read-only",
      scopes: ["read"],
    });
    const actor = await resolveMcpActor({ ...process.env, HEARTH_API_TOKEN: token });
    expect(actor.token?.scopes).toEqual(["read:all"]);

    const raw = rawToken();
    const hash = tokenHash(raw);
    const [record] = await db
      .insert(apiTokens)
      .values({
        userId: admin.id,
        name: "unknown scopes",
        tokenPrefix: raw.slice(0, 8),
        tokenHash: hash,
        scopes: ["bogus"] as never,
      })
      .returning({ id: apiTokens.id });

    try {
      await expect(
        resolveMcpActor({ ...process.env, HEARTH_API_TOKEN: raw }),
      ).rejects.toBeInstanceOf(McpAuthError);
      await expect(
        resolveMcpActor({ ...process.env, HEARTH_API_TOKEN: raw }),
      ).rejects.toThrow(/no valid scopes/);
    } finally {
      if (record) {
        await db.delete(apiTokens).where(eq(apiTokens.id, record.id));
      }
    }
  });
});

describe("scope migration 0008", () => {
  const splitSql = (path: string): string[] =>
    readFileSync(path, "utf8")
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);

  it("is reversible: normalizes legacy rows on apply and restores coarse values on rollback", async () => {
    const upStatements = splitSql("drizzle/0008_mcp_key_scopes.sql");
    const downStatements = splitSql("drizzle/rollbacks/0008_mcp_key_scopes.down.sql");
    const client = await pool.connect();
    const suffix = randomUUID().slice(0, 8);
    const userId = `${TEST_LABEL}-migration-${suffix}`;
    const rows: Array<{
      id: string;
      name: string;
      scopes: string[];
      expectedDown: string[];
      expectedUp: string[];
    }> = [
      {
        id: randomUUID(),
        name: "read all",
        scopes: ["read:all"],
        expectedDown: ["read"],
        expectedUp: ["read:all"],
      },
      {
        id: randomUUID(),
        name: "write all",
        scopes: ["write:all"],
        expectedDown: ["write"],
        expectedUp: ["write:all"],
      },
      {
        id: randomUUID(),
        name: "both",
        scopes: ["read:all", "write:all"],
        expectedDown: ["read", "write"],
        expectedUp: ["read:all", "write:all"],
      },
      {
        id: randomUUID(),
        name: "per type",
        scopes: ["read:item", "write:project"],
        expectedDown: ["read", "write"],
        expectedUp: ["read:all", "write:all"],
      },
    ];

    try {
      await client.query("BEGIN");
      await client.query(
        `insert into "user" (id, name, email, role) values ($1, $2, $3, 'user')`,
        [userId, "Migration Test", `${userId}@hearth.test`],
      );
      for (const row of rows) {
        const raw = rawToken();
        await client.query(
          `insert into api_tokens
             (id, user_id, name, token_prefix, token_hash, scopes)
           values ($1, $2, $3, $4, $5, $6::text[])`,
          [row.id, userId, row.name, raw.slice(0, 8), tokenHash(raw), row.scopes],
        );
      }

      for (const statement of downStatements) {
        await client.query(statement);
      }

      const constraintsAfterDown = await client.query(`
        select conname from pg_constraint
        where conname in (
          'api_tokens_scopes_nonempty_check',
          'api_tokens_scopes_not_legacy_check'
        )
      `);
      expect(constraintsAfterDown.rows).toHaveLength(0);

      for (const row of rows) {
        const result = await client.query(`select scopes from api_tokens where id = $1`, [row.id]);
        expect(result.rows[0]?.scopes).toEqual(row.expectedDown);
      }

      for (const statement of upStatements) {
        await client.query(statement);
      }

      const constraintsAfterUp = await client.query(`
        select conname from pg_constraint
        where conname in (
          'api_tokens_scopes_nonempty_check',
          'api_tokens_scopes_not_legacy_check'
        )
      `);
      expect(constraintsAfterUp.rows).toHaveLength(2);

      for (const row of rows) {
        const result = await client.query(`select scopes from api_tokens where id = $1`, [row.id]);
        expect(result.rows[0]?.scopes).toEqual(row.expectedUp);
      }
    } finally {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Ignore rollback errors after a failed connection.
      }
      client.release();
    }
  });
});
