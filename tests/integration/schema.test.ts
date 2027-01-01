import { afterAll, beforeAll, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { properties } from "@/server/db/schema/properties";

beforeAll(async () => {
  await db.delete(properties).where(eq(properties.slug, "dup-test"));
});

afterAll(async () => {
  await db.delete(properties).where(eq(properties.slug, "dup-test"));
  await pool.end();
});

it("creates every domain and auth table", async () => {
  const result = await db.execute(sql`
    select count(*)::int as n from information_schema.tables
    where table_schema = 'public' and table_name in (
      'user','session','account','verification','properties','property_members',
      'invitations','api_tokens','audit_events','locations','item_categories',
      'items','item_field_definitions','maintenance_plans','maintenance_logs',
      'item_loans','item_links','item_room_links','projects','tasks','project_expenses',
      'metrics','metric_readings','datasets','dataset_rows','attachments','rooms',
      'room_changes','room_projects','room_media_assets','share_booklets')`);
  const rows = result.rows as { n: number }[];
  expect(rows[0]?.n).toBe(31);
});

it("enforces unique property slugs", async () => {
  const row = { slug: "dup-test", name: "Dup", kind: "other" as const, currency: "USD" };
  await db.insert(properties).values(row);
  await expect(db.insert(properties).values(row)).rejects.toThrow();
});
