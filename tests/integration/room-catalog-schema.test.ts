import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { properties } from "@/server/db/schema/properties";
import { projects } from "@/server/db/schema/projects";
import {
  roomChanges,
  roomMediaAssets,
  roomProjects,
  rooms,
  type RoomType,
} from "@/server/db/schema/rooms";

const createdPropertyIds: string[] = [];

async function seedHouse(): Promise<{ propertyId: string; roomId: string }> {
  const propertyId = randomUUID();
  const roomId = randomUUID();
  createdPropertyIds.push(propertyId);
  await db.insert(properties).values({
    id: propertyId,
    slug: `room-catalog-${propertyId.slice(0, 8)}`,
    name: "Room Catalog Test House",
    kind: "primary_residence",
    currency: "USD",
  });
  await db.insert(rooms).values({
    id: roomId,
    propertyId,
    name: "Kitchen",
    roomType: "kitchen" satisfies RoomType,
    notes: "South-facing window over the sink.",
    paintColor: "Sage",
    paintColorHex: "#A7B39A",
    paintBrand: "Benjamin Moore",
    paintFinish: "Eggshell",
    paintCode: "OC-123",
  });
  return { propertyId, roomId };
}

afterAll(async () => {
  for (const propertyId of createdPropertyIds) {
    await db.delete(properties).where(eq(properties.id, propertyId));
  }
  await pool.end();
});

describe("room design catalog schema", () => {
  it("creates the catalog tables, indexes, and constraints", async () => {
    const table = await db.execute(
      sql`select to_regclass('public.room_media_assets')::text as name`,
    );
    expect((table.rows[0] as { name: string | null }).name).toBe("room_media_assets");

    const columns = await db.execute(sql`
      select column_name, is_nullable
      from information_schema.columns
      where table_schema = 'public' and table_name = 'room_projects'
        and column_name in ('project_id', 'url', 'title')
    `);
    const byName = new Map(
      (columns.rows as { column_name: string; is_nullable: string }[]).map((row) => [
        row.column_name,
        row.is_nullable,
      ]),
    );
    expect(byName.get("project_id")).toBe("YES");
    expect(byName.has("url")).toBe(true);
    expect(byName.has("title")).toBe(true);

    const indexes = await db.execute(sql`
      select indexname from pg_indexes
      where schemaname = 'public' and indexname in (
        'rooms_property_archived_idx',
        'room_changes_property_archived_idx',
        'room_changes_room_archived_idx',
        'room_projects_room_url_unique',
        'room_projects_room_idx',
        'room_media_assets_storage_key_unique',
        'room_media_assets_property_idx',
        'room_media_assets_room_category_idx'
      )
    `);
    expect((indexes.rows as unknown[]).length).toBe(8);

    const constraints = await db.execute(sql`
      select conname from pg_constraint
      where conname in ('room_projects_one_target_check', 'room_media_assets_category_check')
    `);
    expect((constraints.rows as unknown[]).length).toBe(2);
  });

  it("persists room paint details, design entries, media categories, and project links", async () => {
    const { propertyId, roomId } = await seedHouse();

    const [change] = await db
      .insert(roomChanges)
      .values({
        propertyId,
        roomId,
        title: "Repaint upper cabinets",
        description: "Cream lacquer with soft-close hinges.",
        status: "planned",
      })
      .returning({ id: roomChanges.id });
    expect(change?.id).toBeTruthy();

    const [inspiration] = await db
      .insert(roomMediaAssets)
      .values({
        propertyId,
        roomId,
        category: "inspiration",
        filename: "green-cabinets.jpg",
        caption: "Cabinet color reference",
        mimeType: "image/jpeg",
        sizeBytes: 1024,
        storageKey: `rooms/${roomId}/inspiration-${randomUUID()}.jpg`,
      })
      .returning({ id: roomMediaAssets.id, category: roomMediaAssets.category });
    expect(inspiration).toEqual({ id: expect.any(String), category: "inspiration" });

    const [otherPhoto] = await db
      .insert(roomMediaAssets)
      .values({
        propertyId,
        roomId,
        category: "other",
        filename: "current-layout.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 2048,
        storageKey: `rooms/${roomId}/other-${randomUUID()}.jpg`,
      })
      .returning({ category: roomMediaAssets.category });
    expect(otherPhoto?.category).toBe("other");

    const [project] = await db
      .insert(projects)
      .values({ propertyId, name: "Kitchen refresh" })
      .returning({ id: projects.id });

    await db.insert(roomProjects).values([
      { propertyId, roomId, projectId: project!.id },
      {
        propertyId,
        roomId,
        url: "https://example.com/kitchen-inspiration",
        title: "Kitchen inspiration board",
      },
    ]);

    const linked = await db
      .select({ projectId: roomProjects.projectId, url: roomProjects.url, title: roomProjects.title })
      .from(roomProjects)
      .where(eq(roomProjects.roomId, roomId));
    expect(linked).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ projectId: project!.id, url: null }),
        expect.objectContaining({
          projectId: null,
          url: "https://example.com/kitchen-inspiration",
          title: "Kitchen inspiration board",
        }),
      ]),
    );

    const media = await db
      .select({ category: roomMediaAssets.category })
      .from(roomMediaAssets)
      .where(eq(roomMediaAssets.roomId, roomId));
    expect(media.map((row) => row.category).sort()).toEqual(["inspiration", "other"]);

    await db.delete(properties).where(eq(properties.id, propertyId));
    const remainingMedia = await db
      .select({ id: roomMediaAssets.id })
      .from(roomMediaAssets)
      .where(eq(roomMediaAssets.roomId, roomId));
    expect(remainingMedia).toHaveLength(0);
  });

  it("rejects invalid links and media categories", async () => {
    const { propertyId, roomId } = await seedHouse();
    const [project] = await db
      .insert(projects)
      .values({ propertyId, name: "Link validation project" })
      .returning({ id: projects.id });

    await expect(
      db.insert(roomProjects).values({ propertyId, roomId, projectId: project!.id, url: "https://example.com" }),
    ).rejects.toThrow();

    await expect(
      db.insert(roomProjects).values({ propertyId, roomId }),
    ).rejects.toThrow();

    await expect(
      db.insert(roomMediaAssets).values({
        propertyId,
        roomId,
        category: "invalid" as never,
        filename: "bad.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 1,
        storageKey: `rooms/${roomId}/bad-${randomUUID()}.jpg`,
      }),
    ).rejects.toThrow();

    await expect(
      db.insert(rooms).values({
        propertyId: randomUUID(),
        name: "Orphan room",
        roomType: "other",
      }),
    ).rejects.toThrow();

    await db.insert(roomProjects).values({ propertyId, roomId, url: "https://example.com/same" });
    await expect(
      db.insert(roomProjects).values({ propertyId, roomId, url: "https://example.com/same" }),
    ).rejects.toThrow();

    await db.delete(properties).where(eq(properties.id, propertyId));
  });

  it("rolls the migration back and re-applies it cleanly", async () => {
    const upStatements = readFileSync("drizzle/0003_room_design_catalog.sql", "utf8")
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);
    const downStatements = readFileSync(
      "drizzle/rollbacks/0003_room_design_catalog.down.sql",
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
          to_regclass('public.room_media_assets')::text as media_table,
          (select column_name from information_schema.columns
            where table_schema = 'public' and table_name = 'room_projects'
              and column_name = 'url') as url_column,
          (select is_nullable from information_schema.columns
            where table_schema = 'public' and table_name = 'room_projects'
              and column_name = 'project_id') as project_id_nullable
      `);
      expect(afterDown.rows[0]).toEqual({
        media_table: null,
        url_column: null,
        project_id_nullable: "NO",
      });

      for (const statement of upStatements) {
        await client.query(statement);
      }

      const afterUp = await client.query(`
        select
          to_regclass('public.room_media_assets')::text as media_table,
          (select column_name from information_schema.columns
            where table_schema = 'public' and table_name = 'room_projects'
              and column_name = 'url') as url_column,
          (select is_nullable from information_schema.columns
            where table_schema = 'public' and table_name = 'room_projects'
              and column_name = 'project_id') as project_id_nullable
      `);
      expect(afterUp.rows[0]).toEqual({
        media_table: "room_media_assets",
        url_column: "url",
        project_id_nullable: "YES",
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
