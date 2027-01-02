import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { attachments } from "@/server/db/schema/attachments";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { datasetRows, datasets } from "@/server/db/schema/datasets";
import {
  itemCategories,
  itemFieldDefinitions,
  itemLinks,
  itemLoans,
  items,
  locations,
  maintenanceLogs,
  maintenancePlans,
} from "@/server/db/schema/inventory";
import { metricReadings, metrics } from "@/server/db/schema/metrics";
import { projectExpenses, projects, tasks } from "@/server/db/schema/projects";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, getProperty, type Property } from "@/server/services/properties";
import {
  exportBundle,
  importBundle,
  sanitizeAttachmentPath,
  type Bundle,
} from "@/server/services/importExport/bundle";
import { putStoredFile, removeStoredFile } from "@/server/storage/files";

interface TestUser {
  id: string;
  actor: Actor;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];
const createdStorageKeys: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t21-${label}-${randomUUID()}`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email: `${id}@hearth.test`,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin } };
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.update(properties).set({ createdBy: null }).where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  for (const key of createdStorageKeys) {
    await removeStoredFile(key).catch(() => undefined);
  }
  createdStorageKeys.length = 0;
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

/** Minimal central-directory zip reader for asserting manifest and entries. */
function readZipEntries(buffer: Buffer): ZipEntry[] {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("No zip end-of-central-directory record");
  const total = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < total; i += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("Bad central directory");
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const raw = buffer.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? raw : inflateRawSync(raw);
    entries.push({ name, data });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on("data", (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });
}

let admin: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;
let sourceItemId: string;
let sourceDatasetId: string;
let safeStorageKey: string;
let zipElementId: string;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Bundle A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Bundle B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  await addMember(admin.actor, propertyB.id, editor.id, "editor");

  const location = await db
    .insert(locations)
    .values({ propertyId: propertyA.id, name: "Garage", kind: "room" })
    .returning({ id: locations.id });
  const category = await db
    .insert(itemCategories)
    .values({ propertyId: propertyA.id, name: "Tools" })
    .returning({ id: itemCategories.id });
  await db.insert(itemFieldDefinitions).values({
    propertyId: propertyA.id,
    key: "voltage",
    label: "Voltage",
    type: "number",
  });

  const item = await db
    .insert(items)
    .values({
      propertyId: propertyA.id,
      name: "Cordless drill",
      externalId: "BUN-1",
      assetTag: "AST-1",
      locationId: location[0]!.id,
      categoryId: category[0]!.id,
      quantity: "1",
    })
    .returning({ id: items.id });
  sourceItemId = item[0]!.id;

  const child = await db
    .insert(items)
    .values({
      propertyId: propertyA.id,
      name: "Charger",
      externalId: "BUN-2",
      assetTag: "AST-2",
      parentItemId: sourceItemId,
      quantity: "1",
    })
    .returning({ id: items.id });
  const childId = child[0]!.id;

  const plan = await db
    .insert(maintenancePlans)
    .values({
      propertyId: propertyA.id,
      itemId: sourceItemId,
      name: "Check brushes",
      externalId: "PLAN-1",
    })
    .returning({ id: maintenancePlans.id });
  await db.insert(maintenanceLogs).values({
    propertyId: propertyA.id,
    itemId: sourceItemId,
    planId: plan[0]!.id,
    performedOn: "2026-01-02",
    notes: "Replaced brushes",
  });
  await db.insert(itemLoans).values({
    propertyId: propertyA.id,
    itemId: sourceItemId,
    borrowerName: "Sam",
    loanedOn: "2026-01-03",
  });
  await db.insert(itemLinks).values({
    propertyId: propertyA.id,
    itemId: sourceItemId,
    relatedItemId: childId,
    relation: "accessory_of",
  });

  const project = await db
    .insert(projects)
    .values({
      propertyId: propertyA.id,
      name: "Rewire garage",
      externalId: "PRJ-1",
    })
    .returning({ id: projects.id });
  const task = await db
    .insert(tasks)
    .values({
      propertyId: propertyA.id,
      projectId: project[0]!.id,
      title: "Run conduit",
    })
    .returning({ id: tasks.id });
  await db.insert(projectExpenses).values({
    propertyId: propertyA.id,
    projectId: project[0]!.id,
    taskId: task[0]!.id,
    description: "Conduit and boxes",
    amountCents: 4200,
    incurredOn: "2026-01-04",
  });

  const metric = await db
    .insert(metrics)
    .values({
      propertyId: propertyA.id,
      name: "Electricity",
      kind: "measurement",
      unit: "kWh",
      aggregation: "sum",
    })
    .returning({ id: metrics.id });
  await db.insert(metricReadings).values({
    propertyId: propertyA.id,
    metricId: metric[0]!.id,
    value: "12.5",
    recordedOn: "2026-01-05",
  });

  const dataset = await db
    .insert(datasets)
    .values({
      propertyId: propertyA.id,
      name: "Books",
      columns: [{ key: "title", label: "Title", type: "text", required: true }],
    })
    .returning({ id: datasets.id });
  sourceDatasetId = dataset[0]!.id;
  await db.insert(datasetRows).values({
    propertyId: propertyA.id,
    datasetId: sourceDatasetId,
    data: { title: "Dune" },
    externalId: "ROW-1",
  });

  safeStorageKey = `${propertyA.id}/${randomUUID()}-manual.txt`;
  await putStoredFile(safeStorageKey, Buffer.from("hello"));
  createdStorageKeys.push(safeStorageKey);
  await db.insert(attachments).values({
    propertyId: propertyA.id,
    entityType: "item",
    entityId: sourceItemId,
    kind: "manual",
    filename: "manual.txt",
    mimeType: "text/plain",
    sizeBytes: 5,
    storageKey: safeStorageKey,
  });
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("JSON bundle export/import", () => {
  it("round-trips a bundle into another property and keeps its property block unless opted in", async () => {
    const { bundle } = await exportBundle(editor.actor, propertyA.id, {});
    expect(bundle.schemaVersion).toBe(1);
    expect(typeof bundle.exportedAt).toBe("string");
    expect(bundle.items.length).toBeGreaterThan(0);
    expect(bundle.attachments[0]).toMatchObject({
      filename: "manual.txt",
      downloadUrl: expect.stringMatching(/^\/api\/v1\/attachments\//),
    });
    expect(JSON.stringify(bundle)).not.toContain("password");

    const beforeName = (await getProperty(editor.actor, propertyB.id)).name;
    const imported = await importBundle(editor.actor, propertyB.id, {
      ...bundle,
      property: { ...bundle.property, name: "Changed" },
    });
    expect((await getProperty(editor.actor, propertyB.id)).name).toBe(beforeName);
    expect(imported.counts.items?.inserted).toBeGreaterThan(0);
    expect(imported.counts.locations?.inserted).toBeGreaterThan(0);
    expect(imported.counts.projects?.inserted).toBeGreaterThan(0);
    expect(imported.counts.metrics?.inserted).toBeGreaterThan(0);
    expect(imported.counts.datasets?.inserted).toBeGreaterThan(0);
    expect(imported.counts.datasetRows?.inserted).toBeGreaterThan(0);
    expect(imported.counts.attachments).toEqual({ inserted: 0, updated: 0, skipped: 1 });

    const importedItem = await db
      .select({
        id: items.id,
        locationId: items.locationId,
        categoryId: items.categoryId,
        name: items.name,
      })
      .from(items)
      .where(and(eq(items.propertyId, propertyB.id), eq(items.externalId, "BUN-1")));
    expect(importedItem).toHaveLength(1);
    expect(importedItem[0]!.locationId).not.toBeNull();
    expect(importedItem[0]!.categoryId).not.toBeNull();
    expect(importedItem[0]!.locationId).not.toBe(bundle.items[0]!.locationId);

    const importedChild = await db
      .select({ parentItemId: items.parentItemId })
      .from(items)
      .where(and(eq(items.propertyId, propertyB.id), eq(items.externalId, "BUN-2")));
    expect(importedChild[0]?.parentItemId).toBe(importedItem[0]!.id);

    const importedLocation = await db
      .select({ name: locations.name })
      .from(locations)
      .where(eq(locations.id, importedItem[0]!.locationId!));
    expect(importedLocation[0]?.name).toBe("Garage");

    const importedLogs = await db
      .select({
        itemId: maintenanceLogs.itemId,
        planId: maintenanceLogs.planId,
        notes: maintenanceLogs.notes,
      })
      .from(maintenanceLogs)
      .where(eq(maintenanceLogs.propertyId, propertyB.id));
    expect(importedLogs).toHaveLength(1);
    expect(importedLogs[0]!.itemId).toBe(importedItem[0]!.id);
    expect(importedLogs[0]!.planId).not.toBeNull();

    const importedLoans = await db
      .select({ itemId: itemLoans.itemId, borrowerName: itemLoans.borrowerName })
      .from(itemLoans)
      .where(eq(itemLoans.propertyId, propertyB.id));
    expect(importedLoans).toEqual([{ itemId: importedItem[0]!.id, borrowerName: "Sam" }]);

    const importedLinks = await db
      .select({ itemId: itemLinks.itemId, relatedItemId: itemLinks.relatedItemId })
      .from(itemLinks)
      .where(eq(itemLinks.propertyId, propertyB.id));
    const childRow = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.propertyId, propertyB.id), eq(items.externalId, "BUN-2")));
    expect(importedLinks).toEqual([
      { itemId: importedItem[0]!.id, relatedItemId: childRow[0]!.id },
    ]);

    const importedReading = await db
      .select({ metricId: metricReadings.metricId })
      .from(metricReadings)
      .where(eq(metricReadings.propertyId, propertyB.id));
    const importedMetric = await db
      .select({ id: metrics.id })
      .from(metrics)
      .where(and(eq(metrics.propertyId, propertyB.id), eq(metrics.name, "Electricity")));
    expect(importedReading).toEqual([{ metricId: importedMetric[0]!.id }]);

    const importedDatasetRow = await db
      .select({ datasetId: datasetRows.datasetId, data: datasetRows.data })
      .from(datasetRows)
      .where(and(eq(datasetRows.propertyId, propertyB.id), eq(datasetRows.externalId, "ROW-1")));
    const importedDataset = await db
      .select({ id: datasets.id })
      .from(datasets)
      .where(and(eq(datasets.propertyId, propertyB.id), eq(datasets.name, "Books")));
    expect(importedDatasetRow).toEqual([{ datasetId: importedDataset[0]!.id, data: { title: "Dune" } }]);
  });

  it("updates the property block only when updateProperty is opted in", async () => {
    const { bundle } = await exportBundle(editor.actor, propertyA.id, {});
    const before = await getProperty(admin.actor, propertyB.id);
    await importBundle(admin.actor, propertyB.id, {
      ...bundle,
      property: { ...bundle.property, name: "Renamed by bundle" },
    });
    expect((await getProperty(admin.actor, propertyB.id)).name).toBe(before.name);

    await importBundle(admin.actor, propertyB.id, {
      ...bundle,
      property: { ...bundle.property, name: "Renamed by bundle" },
    }, { updateProperty: true });
    expect((await getProperty(admin.actor, propertyB.id)).name).toBe("Renamed by bundle");
  });

  it("is idempotent on conflict skip and updates records when requested", async () => {
    const { bundle } = await exportBundle(editor.actor, propertyA.id, {});
    const again = await importBundle(editor.actor, propertyB.id, bundle);
    expect(again.counts.items?.inserted).toBe(0);
    expect(again.counts.items?.skipped).toBeGreaterThan(0);
    expect(again.counts.locations?.skipped).toBeGreaterThan(0);
    expect(again.counts.datasetRows?.skipped).toBeGreaterThan(0);

    const renamed = {
      ...bundle,
      items: bundle.items.map((row) =>
        row.externalId === "BUN-1" ? { ...row, name: "Updated drill" } : row,
      ),
    };
    const updated = await importBundle(editor.actor, propertyB.id, renamed, {
      onConflict: "update",
    });
    expect(updated.counts.items?.updated).toBeGreaterThan(0);
    const rows = await db
      .select({ name: items.name })
      .from(items)
      .where(and(eq(items.propertyId, propertyB.id), eq(items.externalId, "BUN-1")));
    expect(rows[0]?.name).toBe("Updated drill");
  });

  it("rejects unsupported schema versions and malformed module arrays", async () => {
    const { bundle } = await exportBundle(editor.actor, propertyA.id, {});
    await expect(
      importBundle(editor.actor, propertyB.id, { ...bundle, schemaVersion: 2 } as unknown as Bundle),
    ).rejects.toBeInstanceOf(ValidationError);
    const missing = { ...bundle } as Record<string, unknown>;
    delete missing.items;
    await expect(
      importBundle(editor.actor, propertyB.id, missing as unknown as Bundle),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      importBundle(editor.actor, propertyB.id, {
        ...bundle,
        items: ["not-a-record"],
      } as unknown as Bundle),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("streams a zip with a manifest and sanitized attachment paths", async () => {
    expect(sanitizeAttachmentPath("../etc/passwd")).toBe("etc/passwd");
    expect(sanitizeAttachmentPath("/absolute//path")).toBe("absolute/path");
    expect(sanitizeAttachmentPath("a/../../b")).toBe("a/b");
    expect(sanitizeAttachmentPath("..")).toBeNull();

    const traversal = await db
      .insert(attachments)
      .values({
        propertyId: propertyA.id,
        entityType: "item",
        entityId: sourceItemId,
        kind: "other",
        filename: "passwd.txt",
        mimeType: "text/plain",
        sizeBytes: 4,
        storageKey: "../etc/passwd",
      })
      .returning({ id: attachments.id });
    zipElementId = traversal[0]!.id;

    const { bundle, zip } = await exportBundle(editor.actor, propertyA.id, {
      includeAttachmentsZip: true,
    });
    expect(zip).toBeDefined();
    const buffer = await streamToBuffer(zip!);
    const entries = readZipEntries(buffer);
    const names = entries.map((entry) => entry.name);
    expect(names).toContain("manifest.json");
    expect(names.some((name) => name.startsWith("../") || name.includes("/../"))).toBe(false);
    expect(names).toContain(`uploads/${safeStorageKey}`);

    const manifest = JSON.parse(
      entries.find((entry) => entry.name === "manifest.json")!.data.toString("utf8"),
    ) as Bundle;
    expect(manifest.schemaVersion).toBe(1);
    const safeAttachment = manifest.attachments.find(
      (row) => row.storageKey === safeStorageKey,
    );
    expect(safeAttachment?.archivePath).toBe(`uploads/${safeStorageKey}`);
    const traversalAttachment = manifest.attachments.find((row) => row.id === zipElementId);
    expect(traversalAttachment?.archivePath).toBeNull();
    for (const archivePath of manifest.attachments.map((row) => row.archivePath ?? "")) {
      expect(archivePath).not.toContain("..");
    }
    const binary = entries.find((entry) => entry.name === `uploads/${safeStorageKey}`);
    expect(binary?.data.toString("utf8")).toBe("hello");

    // Keep bundle reference used to assert zip mirrors the exported bundle shape.
    expect(bundle.attachments.length).toBe(2);
    await db.delete(attachments).where(eq(attachments.id, zipElementId));
  });

  it("denies viewers on import and outsiders on export", async () => {
    const { bundle } = await exportBundle(viewer.actor, propertyA.id, {});
    await expect(
      importBundle(viewer.actor, propertyA.id, bundle),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(exportBundle(outsider.actor, propertyA.id, {})).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(importBundle(outsider.actor, propertyA.id, bundle)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("writes audit events for bundle export and import", async () => {
    await exportBundle(editor.actor, propertyA.id, {});
    const events = await db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(inArray(auditEvents.propertyId, [propertyA.id, propertyB.id]));
    expect(events.some((event) => event.action === "export.bundle")).toBe(true);
    expect(events.some((event) => event.action === "import.bundle")).toBe(true);
  });

  it("leaves source and target data scoped to their properties", async () => {
    const { bundle } = await exportBundle(editor.actor, propertyB.id, {});
    expect(bundle.property.id).toBe(propertyB.id);
    const itemIds = bundle.items.map((row) => row.id);
    expect(itemIds).not.toContain(sourceItemId);
    const linkRows = await db
      .select({ itemId: itemLinks.itemId })
      .from(itemLinks)
      .where(eq(itemLinks.propertyId, propertyB.id));
    for (const link of linkRows) {
      expect(link.itemId).not.toBe(sourceItemId);
    }
    void sourceDatasetId;
  });
});
