import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { user } from "@/server/db/schema/auth";
import { items } from "@/server/db/schema/inventory";
import { properties } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ConflictError, ValidationError } from "@/server/http/errors";
import { createItem, updateItem } from "@/server/services/inventory/items";

const createdPropertyIds: string[] = [];
let adminId: string;
let admin: Actor;
let propertyAId: string;
let propertyBId: string;

async function seedProperty(label: string): Promise<string> {
  const id = randomUUID();
  createdPropertyIds.push(id);
  await db.insert(properties).values({
    id,
    slug: `item-schema-${label}-${id.slice(0, 8)}`,
    name: `Item Schema ${label}`,
    kind: "primary_residence",
    currency: "USD",
  });
  return id;
}

beforeAll(async () => {
  adminId = `item-schema-admin-${randomUUID()}`;
  await db.insert(user).values({
    id: adminId,
    name: "Item Schema Admin",
    email: `${adminId}@hearth.test`,
    role: "admin",
  });
  admin = { userId: adminId, isAdmin: true };
  propertyAId = await seedProperty("a");
  propertyBId = await seedProperty("b");
});

afterAll(async () => {
  if (createdPropertyIds.length > 0) {
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  await db.delete(user).where(eq(user.id, adminId));
  await pool.end();
});

describe("unified item schema", () => {
  it("adds the common item columns, global unique index, and code sequence", async () => {
    const columns = await db.execute(sql`
      select column_name, is_nullable, data_type
      from information_schema.columns
      where table_schema = 'public' and table_name = 'items'
        and column_name in ('item_code', 'type', 'metadata')
    `);
    const byName = new Map(
      (columns.rows as { column_name: string; is_nullable: string; data_type: string }[]).map(
        (row) => [row.column_name, row],
      ),
    );
    expect(byName.get("item_code")).toMatchObject({ is_nullable: "NO", data_type: "text" });
    expect(byName.get("type")).toMatchObject({ is_nullable: "NO", data_type: "text" });
    expect(byName.get("metadata")).toMatchObject({ is_nullable: "NO", data_type: "jsonb" });

    const indexes = await db.execute(sql`
      select indexdef from pg_indexes
      where schemaname = 'public' and tablename = 'items'
        and indexname = 'items_item_code_unique'
    `);
    expect((indexes.rows as { indexdef: string }[])[0]?.indexdef).toMatch(
      /UNIQUE INDEX .*\(item_code\)/,
    );

    const sequence = await db.execute(sql`
      select sequence_name from information_schema.sequences
      where sequence_schema = 'public' and sequence_name = 'item_code_seq'
    `);
    expect((sequence.rows as unknown[]).length).toBe(1);
  });

  it("generates unique item codes and defaults when omitted", async () => {
    const inserted = await db
      .insert(items)
      .values([
        { propertyId: propertyAId, name: "Default code one" },
        { propertyId: propertyBId, name: "Default code two" },
      ])
      .returning({
        itemCode: items.itemCode,
        type: items.type,
        metadata: items.metadata,
      });
    expect(inserted).toHaveLength(2);
    for (const row of inserted) {
      expect(row.itemCode).toMatch(/^ITM-\d{6,}$/);
      expect(row.type).toBe("general");
      expect(row.metadata).toEqual({});
    }
    expect(inserted[0]!.itemCode).not.toBe(inserted[1]!.itemCode);
  });

  it("rejects duplicate item_code inserts across item types and properties", async () => {
    const itemCode = `CAR-${randomUUID().slice(0, 8)}`.toUpperCase();
    await db.insert(items).values({
      propertyId: propertyAId,
      name: "Garage sedan",
      itemCode,
      type: "car",
    });

    let duplicateError: { code?: string; constraint?: string } | undefined;
    try {
      await db.insert(items).values({
        propertyId: propertyBId,
        name: "Kitchen appliance",
        itemCode,
        type: "appliance",
      });
    } catch (error) {
      const candidate = error as {
        cause?: { code?: string; constraint?: string };
        code?: string;
        constraint?: string;
      };
      duplicateError = candidate.cause ?? candidate;
    }
    expect(duplicateError?.code).toBe("23505");
    expect(duplicateError?.constraint).toBe("items_item_code_unique");
  });

  it("validates item_code uniqueness across types and properties in the service layer", async () => {
    const code = `CAR-${randomUUID().slice(0, 8)}`.toUpperCase();
    const car = await createItem(admin, propertyAId, {
      name: "Family car",
      itemCode: code.toLowerCase(),
      type: "car",
      metadata: { make: "Toyota", model: "Corolla", vin: "TESTVIN1234567890" },
    });
    expect(car.itemCode).toBe(code);
    expect(car.type).toBe("car");
    expect(car.metadata).toEqual({
      make: "Toyota",
      model: "Corolla",
      vin: "TESTVIN1234567890",
    });

    await expect(
      createItem(admin, propertyBId, {
        name: "Laptop computer",
        itemCode: code,
        type: "computer",
        metadata: { cpu: "M3", ram: "16GB" },
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("validates item_code on update and keeps it globally unique", async () => {
    const firstCode = `ITEM-${randomUUID().slice(0, 8)}`.toUpperCase();
    const secondCode = `ITEM-${randomUUID().slice(0, 8)}`.toUpperCase();
    const thirdCode = `ITEM-${randomUUID().slice(0, 8)}`.toUpperCase();

    const first = await createItem(admin, propertyAId, {
      name: "First tracked item",
      itemCode: firstCode,
      type: "computer",
    });
    const second = await createItem(admin, propertyBId, {
      name: "Second tracked item",
      itemCode: secondCode,
      type: "appliance",
    });

    await expect(updateItem(admin, second.id, { itemCode: firstCode })).rejects.toBeInstanceOf(
      ConflictError,
    );

    const updated = await updateItem(admin, second.id, {
      itemCode: thirdCode,
      type: "car",
      metadata: { make: "Honda" },
    });
    expect(updated.itemCode).toBe(thirdCode);
    expect(updated.type).toBe("car");
    expect(updated.metadata).toEqual({ make: "Honda" });

    await expect(updateItem(admin, second.id, { itemCode: "" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(updateItem(admin, first.id, { itemCode: null })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("rejects malformed type discriminators and non-object metadata", async () => {
    await expect(
      createItem(admin, propertyAId, { name: "Bad type", type: "Not A Slug" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createItem(admin, propertyAId, {
        name: "Bad metadata",
        metadata: ["not", "an", "object"] as unknown as Record<string, unknown>,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rolls back and re-applies the migration cleanly", async () => {
    const upStatements = readFileSync("drizzle/0005_unified_item_schema.sql", "utf8")
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);
    const downStatements = readFileSync(
      "drizzle/rollbacks/0005_unified_item_schema.down.sql",
      "utf8",
    )
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const statement of downStatements) {
        await client.query(statement);
      }

      const afterDown = await client.query(`
        select
          (select column_name from information_schema.columns
            where table_schema = 'public' and table_name = 'items'
              and column_name = 'item_code') as item_code_column,
          (select column_name from information_schema.columns
            where table_schema = 'public' and table_name = 'items'
              and column_name = 'metadata') as metadata_column,
          (select sequence_name from information_schema.sequences
            where sequence_schema = 'public' and sequence_name = 'item_code_seq') as code_sequence
      `);
      expect(afterDown.rows[0]).toEqual({
        item_code_column: null,
        metadata_column: null,
        code_sequence: null,
      });

      for (const statement of upStatements) {
        await client.query(statement);
      }

      const afterUp = await client.query(`
        select
          (select column_name from information_schema.columns
            where table_schema = 'public' and table_name = 'items'
              and column_name = 'item_code') as item_code_column,
          (select column_name from information_schema.columns
            where table_schema = 'public' and table_name = 'items'
              and column_name = 'metadata') as metadata_column,
          (select sequence_name from information_schema.sequences
            where sequence_schema = 'public' and sequence_name = 'item_code_seq') as code_sequence
      `);
      expect(afterUp.rows[0]).toEqual({
        item_code_column: "item_code",
        metadata_column: "metadata",
        code_sequence: "item_code_seq",
      });
      await client.query("ROLLBACK");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
});
