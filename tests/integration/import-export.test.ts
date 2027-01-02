import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { datasetRows, datasets } from "@/server/db/schema/datasets";
import { items } from "@/server/db/schema/inventory";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import {
  createDataset,
  createRow,
  listRows,
} from "@/server/services/datasets";
import { exportModuleCsv, parseCsv, stringifyCsv } from "@/server/services/importExport/csv";
import {
  commitImport,
  dryRunImport,
  IMPORT_MAX_ROWS,
} from "@/server/services/importExport/import";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t20-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin }, email };
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db
      .update(properties)
      .set({ createdBy: null })
      .where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
}

let admin: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;

async function countItems(propertyId: string): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(items)
    .where(eq(items.propertyId, propertyId));
  return rows[0]?.n ?? 0;
}

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Import A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Import B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  await addMember(admin.actor, propertyB.id, editor.id, "editor");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("CSV import/export", () => {
  it("dry-run writes nothing; commit applies once", async () => {
    const before = await countItems(propertyA.id);
    const csvText = "name,condition,status,quantity\nTest item,good,owned,1\n";
    const dry = await dryRunImport(editor.actor, propertyA.id, { module: "items", csv: csvText });
    expect(dry.counts).toEqual({ total: 1, valid: 1, invalid: 0 });
    expect(await countItems(propertyA.id)).toBe(before);

    await expect(
      commitImport(editor.actor, propertyA.id, {
        module: "items",
        csv: csvText,
        previewToken: dry.previewToken,
      }),
    ).resolves.toMatchObject({ inserted: 1, updated: 0, skipped: 0 });
    expect(await countItems(propertyA.id)).toBe(before + 1);
  });

  it("reports invalid rows and rolls back all rows when one row fails", async () => {
    const before = await countItems(propertyA.id);
    const csv = "name,condition,status,quantity\nGood,good,owned,1\nBad,bogus,owned,1\n";
    const dry = await dryRunImport(editor.actor, propertyA.id, { module: "items", csv });
    expect(dry.counts).toEqual({ total: 2, valid: 1, invalid: 1 });
    expect(dry.errors).toHaveLength(1);
    expect(dry.errors[0]?.field).toBe("condition");
    expect(await countItems(propertyA.id)).toBe(before);

    await expect(
      commitImport(editor.actor, propertyA.id, {
        module: "items",
        csv,
        previewToken: dry.previewToken,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await countItems(propertyA.id)).toBe(before);
  });

  it("rejects a tampered or cross-actor preview token", async () => {
    const csv = "name,condition,status,quantity\nToken item,good,owned,1\n";
    const dry = await dryRunImport(editor.actor, propertyA.id, { module: "items", csv });
    await expect(
      commitImport(editor.actor, propertyA.id, {
        module: "items",
        csv,
        previewToken: "0".repeat(64),
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      commitImport(viewer.actor, propertyA.id, {
        module: "items",
        csv,
        previewToken: dry.previewToken,
      }),
    ).rejects.toThrow();
  });

  it("skips conflicts by default and updates them when requested", async () => {
    const csv = "external_id,name,condition,status,quantity\nEXT-1,Imported,good,owned,1\n";
    const dry = await dryRunImport(editor.actor, propertyA.id, { module: "items", csv });
    const first = await commitImport(editor.actor, propertyA.id, {
      module: "items",
      csv,
      previewToken: dry.previewToken,
    });
    expect(first.inserted).toBe(1);

    const dryAgain = await dryRunImport(editor.actor, propertyA.id, { module: "items", csv });
    const skipped = await commitImport(editor.actor, propertyA.id, {
      module: "items",
      csv,
      previewToken: dryAgain.previewToken,
    });
    expect(skipped).toMatchObject({ inserted: 0, updated: 0, skipped: 1 });

    const updatedCsv =
      "external_id,name,condition,status,quantity\nEXT-1,Updated name,fair,owned,2\n";
    const dryUpdate = await dryRunImport(editor.actor, propertyA.id, {
      module: "items",
      csv: updatedCsv,
      onConflict: "update",
    });
    const updated = await commitImport(editor.actor, propertyA.id, {
      module: "items",
      csv: updatedCsv,
      onConflict: "update",
      previewToken: dryUpdate.previewToken,
    });
    expect(updated).toMatchObject({ inserted: 0, updated: 1, skipped: 0 });

    const rows = await db
      .select({ name: items.name, condition: items.condition })
      .from(items)
      .where(and(eq(items.propertyId, propertyA.id), eq(items.externalId, "EXT-1")));
    expect(rows[0]).toEqual({ name: "Updated name", condition: "fair" });
  });

  it("rejects duplicate external IDs within one file without writing", async () => {
    const before = await countItems(propertyA.id);
    const csv =
      'external_id,"name",condition,status,quantity\n"DUP-1",First,good,owned,1\n"DUP-1",Second,good,owned,1\n';
    const dry = await dryRunImport(editor.actor, propertyA.id, { module: "items", csv });
    expect(dry.counts).toEqual({ total: 2, valid: 1, invalid: 1 });
    expect(await countItems(propertyA.id)).toBe(before);
  });

  it("rejects unknown columns", async () => {
    const csv = "name,condition,mystery\nTest,good,1\n";
    await expect(
      dryRunImport(editor.actor, propertyA.id, { module: "items", csv }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects files over the row cap before any writes", async () => {
    const before = await countItems(propertyA.id);
    const rows = [["name", "condition", "status", "quantity"]];
    for (let i = 0; i < IMPORT_MAX_ROWS + 1; i += 1) {
      rows.push([`Item ${i}`, "good", "owned", "1"]);
    }
    const csv = stringifyCsv(rows);
    await expect(
      dryRunImport(editor.actor, propertyA.id, { module: "items", csv }),
    ).rejects.toThrow(/limit/i);
    expect(await countItems(propertyA.id)).toBe(before);
  });

  it("denies viewers on import and outsiders on export", async () => {
    const csv = "name,condition,status,quantity\nViewer item,good,owned,1\n";
    await expect(
      dryRunImport(viewer.actor, propertyA.id, { module: "items", csv }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(exportModuleCsv(outsider.actor, propertyA.id, "items")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("exports property-scoped items and round-trips them", async () => {
    const csv =
      "external_id,name,condition,status,quantity,purchase_cost_cents,tags\n" +
      "RT-1,Round trip,good,owned,3,12500,\"[\\\"tag-a\\\"]\"\n";
    const dry = await dryRunImport(editor.actor, propertyA.id, { module: "items", csv });
    await commitImport(editor.actor, propertyA.id, {
      module: "items",
      csv,
      previewToken: dry.previewToken,
    });

    const exported = await exportModuleCsv(editor.actor, propertyA.id, "items");
    const parsed = parseCsv(exported.csv);
    expect(parsed[0]).toContain("external_id");
    expect(exported.csv).toContain("RT-1");
    expect(exported.csv).not.toContain("Lake Cabin");

    // Import the exported rows into another property.
    const beforeB = await countItems(propertyB.id);
    const dryB = await dryRunImport(editor.actor, propertyB.id, {
      module: "items",
      csv: exported.csv,
    });
    expect(dryB.counts.invalid).toBe(0);
    const resultB = await commitImport(editor.actor, propertyB.id, {
      module: "items",
      csv: exported.csv,
      previewToken: dryB.previewToken,
    });
    expect(resultB.inserted).toBeGreaterThan(0);
    expect(await countItems(propertyB.id)).toBeGreaterThan(beforeB);
  });

  it("round-trips dataset rows through CSV with dry-run and commit", async () => {
    const dataset = await createDataset(editor.actor, propertyA.id, {
      name: `CSV Books ${randomUUID().slice(0, 6)}`,
      columns: [
        { key: "title", label: "Title", type: "text", required: true },
        { key: "pages", label: "Pages", type: "number" },
        { key: "finished", label: "Finished", type: "boolean" },
        { key: "started_on", label: "Started", type: "date" },
      ],
    });
    await createRow(editor.actor, dataset.id, {
      data: { title: "Dune", pages: 412, finished: true, started_on: "2026-01-05" },
      externalId: "BOOK-1",
    });

    const exported = await exportModuleCsv(editor.actor, propertyA.id, "dataset_rows", {
      datasetId: dataset.id,
    });
    expect(exported.rowCount).toBe(1);
    const parsed = parseCsv(exported.csv);
    expect(parsed[0]).toEqual(["external_id", "title", "pages", "finished", "started_on"]);

    const dry = await dryRunImport(editor.actor, propertyA.id, {
      module: "dataset_rows",
      datasetId: dataset.id,
      csv: exported.csv,
    });
    expect(dry.counts).toEqual({ total: 1, valid: 1, invalid: 0 });
    const skipped = await commitImport(editor.actor, propertyA.id, {
      module: "dataset_rows",
      datasetId: dataset.id,
      csv: exported.csv,
      previewToken: dry.previewToken,
    });
    expect(skipped.skipped).toBe(1);

    const updatedCsv = stringifyCsv([
      ["external_id", "title", "pages", "finished", "started_on"],
      ["BOOK-1", "Dune Messiah", "256", "false", "2026-02-01"],
    ]);
    const dryUpdate = await dryRunImport(editor.actor, propertyA.id, {
      module: "dataset_rows",
      datasetId: dataset.id,
      csv: updatedCsv,
      onConflict: "update",
    });
    const updated = await commitImport(editor.actor, propertyA.id, {
      module: "dataset_rows",
      datasetId: dataset.id,
      csv: updatedCsv,
      onConflict: "update",
      previewToken: dryUpdate.previewToken,
    });
    expect(updated.updated).toBe(1);

    const page = await listRows(editor.actor, dataset.id, { limit: 10 });
    expect(page.rows[0]?.data).toEqual({
      title: "Dune Messiah",
      pages: 256,
      finished: false,
      started_on: "2026-02-01",
    });
  });

  it("writes an audit event for export and import", async () => {
    await exportModuleCsv(editor.actor, propertyA.id, "items");
    const events = await db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, propertyA.id));
    expect(events.some((event) => event.action === "export.csv")).toBe(true);
    expect(events.some((event) => event.action === "import.csv")).toBe(true);
  });

  it("cleans up dataset exports when a dataset belongs to another property", async () => {
    const dataset = await createDataset(editor.actor, propertyA.id, {
      name: `Scoped ${randomUUID().slice(0, 6)}`,
      columns: [{ key: "title", label: "Title", type: "text" }],
    });
    await createRow(editor.actor, dataset.id, { data: { title: "Secret" } });
    await expect(
      exportModuleCsv(editor.actor, propertyB.id, "dataset_rows", { datasetId: dataset.id }),
    ).rejects.toThrow();
    void datasets;
    void datasetRows;
  });
});
