import Ajv from "ajv";
import addFormats from "ajv-formats";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { itemCategories } from "@/server/db/schema/inventory";
import { metricReadings, metrics } from "@/server/db/schema/metrics";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import { roomChanges, rooms, type RoomType } from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, slugifyPropertyName, type Property } from "@/server/services/properties";
import { addReading, createMetric } from "@/server/services/metrics";
import { createTokenKey } from "@/server/services/tokens";
import { createBookletDraft, exportBookletJson, exportBookletPdf } from "@/server/services/booklets";
import { importBookletAsNewHouse } from "@/server/services/bookletImport";
import {
  findPrivateFieldPaths,
  SHARE_BOOKLET_KIND,
  validateShareBooklet,
} from "@/server/validation/share-booklet";
import { GET as exportBookletJsonRoute } from "@/app/api/v1/properties/[propertyId]/booklets/[bookletId]/export/json/route";
import { GET as exportBookletPdfRoute } from "@/app/api/v1/properties/[propertyId]/booklets/[bookletId]/export/pdf/route";
import { POST as importBookletRoute } from "@/app/api/v1/booklets/import/route";
import { inspectPdf, normalizePdfWhitespace } from "../support/pdf-inspect";

const SCHEMA_PATH = path.join(process.cwd(), "docs", "schemas", "share-booklet.v1.schema.json");
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validateJsonSchema = ajv.compile(
  JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as object,
);

interface TestUser {
  id: string;
  actor: Actor;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `booklet-io-${label}-${randomUUID()}`;
  await db.insert(user).values({
    id,
    name: `Booklet IO ${label}`,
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
    await db
      .update(properties)
      .set({ createdBy: null })
      .where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
}

async function insertRoom(
  propertyId: string,
  values: {
    name: string;
    roomType: RoomType;
    notes?: string | null;
    paintColor?: string | null;
    paintColorHex?: string | null;
    paintBrand?: string | null;
    paintFinish?: string | null;
    paintCode?: string | null;
    archivedAt?: Date | null;
  },
): Promise<string> {
  const id = randomUUID();
  await db.insert(rooms).values({
    id,
    propertyId,
    name: values.name,
    roomType: values.roomType,
    notes: values.notes ?? null,
    paintColor: values.paintColor ?? null,
    paintColorHex: values.paintColorHex ?? null,
    paintBrand: values.paintBrand ?? null,
    paintFinish: values.paintFinish ?? null,
    paintCode: values.paintCode ?? null,
    archivedAt: values.archivedAt ?? null,
  });
  return id;
}

function jsonRequest(url: string, method: string, body: unknown, token?: string): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(url, {
    method,
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

let admin: TestUser;
let writer: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let sourceProperty: Property;
let sourceRoomId: string;
let sourceMetricId: string;
let draftId: string;
let sourceName: string;

async function cloneSourceBooklet(): Promise<Record<string, unknown>> {
  const exported = await exportBookletJson(viewer.actor, sourceProperty.id, draftId);
  return JSON.parse(JSON.stringify(exported)) as Record<string, unknown>;
}

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  writer = await makeUser("writer");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  sourceName = `Maple Grove ${randomUUID().slice(0, 6)}`;
  sourceProperty = await createProperty(admin.actor, {
    name: sourceName,
    kind: "primary_residence",
    addressLine1: "17 Orchard Lane",
    city: "Springfield",
    region: "IL",
    postalCode: "62704",
    country: "US",
    timezone: "America/Chicago",
    currency: "USD",
    notes: "Gate code 9999 — private source note that must not be exported.",
  });
  createdPropertyIds.push(sourceProperty.id);

  await addMember(admin.actor, sourceProperty.id, writer.id, "editor");
  await addMember(admin.actor, sourceProperty.id, viewer.id, "viewer");

  sourceRoomId = await insertRoom(sourceProperty.id, {
    name: "Kitchen",
    roomType: "kitchen",
    notes: "South-facing window over the sink.",
    paintColor: "Sage",
    paintColorHex: "#A7B39A",
    paintBrand: "Benjamin Moore",
    paintFinish: "Eggshell",
    paintCode: "OC-123",
  });
  const unselectedRoomId = await insertRoom(sourceProperty.id, {
    name: "Attic",
    roomType: "attic",
    notes: "Unselected room note — should never leave.",
    paintColor: "Dusty rose",
  });
  expect(unselectedRoomId).toBeTruthy();

  await db.insert(roomChanges).values([
    {
      propertyId: sourceProperty.id,
      roomId: sourceRoomId,
      title: "Repaint upper cabinets",
      description: "Cream lacquer with soft-close hinges.",
      status: "planned",
      createdBy: writer.id,
    },
    {
      propertyId: sourceProperty.id,
      roomId: sourceRoomId,
      title: "Finished change",
      description: null,
      status: "done",
    },
  ]);

  const metric = await createMetric(writer.actor, sourceProperty.id, {
    name: "Electricity use",
    description: "Monthly meter reading in kilowatt-hours.",
    kind: "measurement",
    unit: "kWh",
    category: "Utilities",
    aggregation: "sum",
    targetValue: 900,
  });
  sourceMetricId = metric.id;
  await addReading(writer.actor, metric.id, {
    value: 712.5,
    recordedOn: new Date("2026-10-01"),
    notes: "Fall reading",
  });
  await createMetric(writer.actor, sourceProperty.id, {
    name: "Unselected metric",
    kind: "count",
    unit: "visits",
    aggregation: "sum",
  });

  const draft = await createBookletDraft(writer.actor, sourceProperty.id, {
    title: "Orchard Lane handover",
    roomIds: [sourceRoomId],
    roomDesignFields: [
      "notes",
      "paintColor",
      "paintColorHex",
      "paintBrand",
      "paintFinish",
      "paintCode",
      "changes",
    ],
    metricIds: [sourceMetricId],
    includeOwnerNotes: true,
    ownerNotes: {
      intro: "Thank you for taking care of this house — here is what we wish we had known.",
      entries: [
        {
          title: "Trash and recycling",
          body: "Collection is Tuesday morning; bins go out Monday night.",
        },
        {
          title: "Drainage",
          body: "The basement dehumidifier drains into the laundry sink.",
        },
      ],
    },
  });
  draftId = draft.id;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("booklet JSON export", () => {
  it("exports the selected booklet as schema-valid JSON with private fields omitted", async () => {
    const booklet = await exportBookletJson(viewer.actor, sourceProperty.id, draftId);

    expect(validateJsonSchema(booklet), JSON.stringify(validateJsonSchema.errors)).toBe(true);
    expect(validateShareBooklet(booklet).ok).toBe(true);
    expect(findPrivateFieldPaths(booklet)).toEqual([]);
    expect(booklet.kind).toBe(SHARE_BOOKLET_KIND);
    expect(booklet.rooms).toHaveLength(1);
    expect(booklet.rooms[0]?.name).toBe("Kitchen");
    expect(booklet.rooms[0]?.design?.changes).toHaveLength(2);
    expect(booklet.metrics).toHaveLength(1);
    expect(booklet.metrics[0]?.readings).toEqual([
      { recordedOn: "2026-10-01", value: 712.5, notes: "Fall reading" },
    ]);
    expect(booklet.ownerNotes?.intro).toContain("Thank you for taking care");

    const serialized = JSON.stringify(booklet);
    expect(serialized).not.toContain(sourceProperty.id);
    expect(serialized).not.toContain(sourceRoomId);
    expect(serialized).not.toContain(sourceMetricId);
    expect(serialized).not.toContain("Gate code 9999");
    expect(serialized).not.toContain("Attic");
    expect(serialized).not.toContain("Unselected room note");
    expect(serialized).not.toContain("Unselected metric");
    expect(serialized).not.toContain("createdBy");
    expect(serialized).not.toContain("propertyId");

    const auditRows = await db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.entityId, draftId));
    expect(auditRows.map((row) => row.action)).toContain("share_booklet.export");
  });

  it("serves the export route with download headers and permission checks", async () => {
    const token = await createTokenKey(viewer.actor, {
      name: "booklet-export-read",
      scopes: ["read"],
      propertyId: sourceProperty.id,
    });

    const response = await exportBookletJsonRoute(
      new Request(
        `http://localhost/api/v1/properties/${sourceProperty.id}/booklets/${draftId}/export/json`,
        { headers: { authorization: `Bearer ${token.token}` } },
      ),
      { params: Promise.resolve({ propertyId: sourceProperty.id, bookletId: draftId }) },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("content-disposition")).toContain("attachment;");
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = (await response.json()) as Record<string, unknown>;
    expect(validateJsonSchema(body), JSON.stringify(validateJsonSchema.errors)).toBe(true);
    expect(JSON.stringify(body)).not.toContain("Gate code 9999");

    await expect(exportBookletJson(outsider.actor, sourceProperty.id, draftId)).rejects.toThrow(
      ForbiddenError,
    );
  });
});

describe("booklet PDF export", () => {
  it("renders the same selected, redacted booklet as a readable A4 PDF", async () => {
    const { pdf, booklet } = await exportBookletPdf(viewer.actor, sourceProperty.id, draftId);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(findPrivateFieldPaths(booklet)).toEqual([]);

    const parsed = inspectPdf(pdf);
    expect(parsed.pageCount).toBeGreaterThanOrEqual(2);
    for (const size of parsed.pageSizes) {
      expect(Math.round(size.width)).toBe(595);
      expect(Math.round(size.height)).toBe(842);
    }
    for (let page = 1; page <= parsed.pageCount; page++) {
      expect(parsed.pageTexts[page - 1]).toContain(`Page ${page} of ${parsed.pageCount}`);
    }

    const text = normalizePdfWhitespace(parsed.text);
    expect(text).toContain("Orchard Lane handover");
    expect(text).toContain("Maple Grove");
    expect(text).toContain("17 Orchard Lane");
    expect(text).toContain("Selected rooms");
    expect(text).toContain("Kitchen");
    expect(text).toContain("South-facing window over the sink.");
    expect(text).toContain("Benjamin Moore");
    expect(text).toContain("Repaint upper cabinets");
    expect(text).toContain("Finished change");
    expect(text).toContain("Selected metrics");
    expect(text).toContain("Electricity use");
    expect(text).toContain("712.5 kWh");
    expect(text).toContain("Fall reading");
    expect(text).toContain("Owner notes");
    expect(text).toContain("Trash and recycling");
    expect(text).toContain("Drainage");

    expect(text).not.toContain("Attic");
    expect(text).not.toContain("Unselected room note");
    expect(text).not.toContain("Unselected metric");
    expect(text).not.toContain("Gate code 9999");
    expect(text).not.toContain(sourceProperty.id);
    expect(text).not.toContain(sourceRoomId);
    expect(text).not.toContain(sourceMetricId);
    expect(text).not.toContain("createdBy");
    expect(text).not.toContain("propertyId");

    const auditRows = await db
      .select({ action: auditEvents.action, diff: auditEvents.diff })
      .from(auditEvents)
      .where(eq(auditEvents.entityId, draftId));
    const pdfAudit = auditRows.find(
      (row) => (row.diff as { format?: string } | null)?.format === "pdf",
    );
    expect(pdfAudit?.action).toBe("share_booklet.export");
  });

  it("serves the PDF route with download headers and permission checks", async () => {
    const token = await createTokenKey(viewer.actor, {
      name: "booklet-pdf-export-read",
      scopes: ["read"],
      propertyId: sourceProperty.id,
    });

    const response = await exportBookletPdfRoute(
      new Request(
        `http://localhost/api/v1/properties/${sourceProperty.id}/booklets/${draftId}/export/pdf`,
        { headers: { authorization: `Bearer ${token.token}` } },
      ),
      { params: Promise.resolve({ propertyId: sourceProperty.id, bookletId: draftId }) },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="Orchard-Lane-handover-share-booklet-\d{4}-\d{2}-\d{2}\.pdf"$/,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");

    const body = Buffer.from(await response.arrayBuffer());
    expect(body.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(normalizePdfWhitespace(inspectPdf(body).text)).toContain("Orchard Lane handover");

    await expect(exportBookletPdf(outsider.actor, sourceProperty.id, draftId)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(exportBookletPdf(viewer.actor, sourceProperty.id, "not-a-booklet")).rejects.toThrow(
      NotFoundError,
    );
  });
});

describe("booklet import as a new house", () => {
  it("round-trips an exported booklet into a usable new property", async () => {
    const booklet = await cloneSourceBooklet();
    const result = await importBookletAsNewHouse(admin.actor, booklet);
    createdPropertyIds.push(result.property.id);

    expect(result.property.id).not.toBe(sourceProperty.id);
    expect(result.property.slug).not.toBe(sourceProperty.slug);
    expect(result.property.name).toBe(sourceName);
    expect(result.property.kind).toBe("primary_residence");
    expect(result.property.addressLine1).toBe("17 Orchard Lane");
    expect(result.property.city).toBe("Springfield");
    expect(result.property.region).toBe("IL");
    expect(result.property.postalCode).toBe("62704");
    expect(result.property.country).toBe("US");
    expect(result.property.timezone).toBe("America/Chicago");
    expect(result.property.currency).toBe("USD");
    expect(result.counts).toMatchObject({
      rooms: 1,
      roomChanges: 2,
      metrics: 1,
      metricReadings: 1,
      ownerNoteEntries: 2,
      ownerNotesImported: true,
    });

    expect(result.property.notes).toContain("Thank you for taking care of this house");
    expect(result.property.notes).toContain("Trash and recycling");
    expect(result.property.notes).toContain("Collection is Tuesday morning");
    expect(result.property.notes).toContain("Drainage");
    expect(result.property.notes).not.toContain("Gate code 9999");

    const importedRooms = await db
      .select()
      .from(rooms)
      .where(eq(rooms.propertyId, result.property.id));
    expect(importedRooms).toHaveLength(1);
    expect(importedRooms[0]).toMatchObject({
      name: "Kitchen",
      roomType: "kitchen",
      notes: "South-facing window over the sink.",
      paintColor: "Sage",
      paintColorHex: "#A7B39A",
      paintBrand: "Benjamin Moore",
      paintFinish: "Eggshell",
      paintCode: "OC-123",
      createdBy: admin.id,
    });
    expect(importedRooms[0]?.id).not.toBe(sourceRoomId);

    const importedChanges = await db
      .select()
      .from(roomChanges)
      .where(eq(roomChanges.propertyId, result.property.id));
    expect(importedChanges.map((change) => change.title).sort()).toEqual([
      "Finished change",
      "Repaint upper cabinets",
    ]);
    expect(importedChanges.every((change) => change.projectId === null)).toBe(true);

    const importedMetrics = await db
      .select()
      .from(metrics)
      .where(eq(metrics.propertyId, result.property.id));
    expect(importedMetrics).toHaveLength(1);
    expect(importedMetrics[0]).toMatchObject({
      name: "Electricity use",
      description: "Monthly meter reading in kilowatt-hours.",
      kind: "measurement",
      unit: "kWh",
      category: "Utilities",
      aggregation: "sum",
      createdBy: admin.id,
    });
    expect(importedMetrics[0]?.id).not.toBe(sourceMetricId);
    expect(Number(importedMetrics[0]?.targetValue)).toBe(900);

    const importedReadings = await db
      .select()
      .from(metricReadings)
      .where(eq(metricReadings.propertyId, result.property.id));
    expect(importedReadings).toHaveLength(1);
    expect(importedReadings[0]).toMatchObject({
      recordedOn: "2026-10-01",
      notes: "Fall reading",
      createdBy: admin.id,
    });
    expect(Number(importedReadings[0]?.value)).toBe(712.5);

    const membership = await db
      .select()
      .from(propertyMembers)
      .where(
        and(
          eq(propertyMembers.propertyId, result.property.id),
          eq(propertyMembers.userId, admin.id),
        ),
      );
    expect(membership[0]?.role).toBe("owner");

    const categoryRows = await db
      .select({ name: itemCategories.name })
      .from(itemCategories)
      .where(eq(itemCategories.propertyId, result.property.id));
    expect(categoryRows.length).toBeGreaterThan(0);

    const auditRows = await db
      .select({ action: auditEvents.action, propertyId: auditEvents.propertyId })
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, result.property.id));
    expect(auditRows.map((row) => row.action)).toContain("share_booklet.import");
  });

  it("handles duplicate/conflicting properties without overwriting or merging data", async () => {
    const booklet = await cloneSourceBooklet();
    const first = await importBookletAsNewHouse(admin.actor, booklet);
    const second = await importBookletAsNewHouse(admin.actor, booklet);
    createdPropertyIds.push(first.property.id, second.property.id);

    expect(first.property.id).not.toBe(second.property.id);
    expect(first.property.slug).not.toBe(second.property.slug);
    expect(first.property.slug.startsWith(slugifyPropertyName(sourceName))).toBe(true);
    expect(second.property.slug.startsWith(slugifyPropertyName(sourceName))).toBe(true);

    const firstRooms = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(eq(rooms.propertyId, first.property.id));
    const secondRooms = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(eq(rooms.propertyId, second.property.id));
    expect(firstRooms).toHaveLength(1);
    expect(secondRooms).toHaveLength(1);
    expect(firstRooms[0]?.id).not.toBe(secondRooms[0]?.id);
  });

  it("rejects invalid, incompatible, private, and conflicting booklets with clear errors", async () => {
    const before = await db
      .select({ id: properties.id })
      .from(properties)
      .where(eq(properties.name, sourceName));

    const future = await cloneSourceBooklet();
    (future as Record<string, unknown>).schemaVersion = 2;
    await expect(importBookletAsNewHouse(admin.actor, future)).rejects.toMatchObject({
      issues: { schemaVersion: [expect.stringContaining("Expected schemaVersion 1")] },
    });

    const wrongKind = await cloneSourceBooklet();
    wrongKind.kind = "hearth.export-bundle";
    await expect(importBookletAsNewHouse(admin.actor, wrongKind)).rejects.toThrow(/share booklet/i);

    const privateLeak = await cloneSourceBooklet();
    const roomsList = privateLeak.rooms as Record<string, unknown>[];
    roomsList[0]!.createdBy = "user-private";
    await expect(importBookletAsNewHouse(admin.actor, privateLeak)).rejects.toMatchObject({
      issues: expect.objectContaining({
        "$.rooms[0].createdBy": [expect.stringContaining("Private fields")],
      }),
    });

    const mismatch = await cloneSourceBooklet();
    const manifest = mismatch.manifest as Record<string, unknown>;
    const selection = manifest.selection as Record<string, unknown>;
    selection.roomCount = 9;
    await expect(importBookletAsNewHouse(admin.actor, mismatch)).rejects.toThrow(ValidationError);

    const duplicateRefs = await cloneSourceBooklet();
    const dupRooms = duplicateRefs.rooms as Record<string, unknown>[];
    const firstRoom = dupRooms[0]!;
    dupRooms.push({ ...JSON.parse(JSON.stringify(firstRoom)), name: "Second kitchen" });
    const dupManifest = duplicateRefs.manifest as Record<string, unknown>;
    const dupSelection = dupManifest.selection as Record<string, unknown>;
    dupSelection.roomCount = 2;
    await expect(importBookletAsNewHouse(admin.actor, duplicateRefs)).rejects.toThrow(
      /Room references must be unique/,
    );

    await expect(importBookletAsNewHouse(writer.actor, await cloneSourceBooklet())).rejects.toThrow(
      ForbiddenError,
    );

    const after = await db
      .select({ id: properties.id })
      .from(properties)
      .where(eq(properties.name, sourceName));
    expect(after).toHaveLength(before.length);
  });

  it("imports through the HTTP route and reports validation errors clearly", async () => {
    const adminToken = await createTokenKey(admin.actor, {
      name: "booklet-import-admin",
      scopes: ["read", "write"],
      propertyId: null,
    });

    const booklet = await cloneSourceBooklet();
    const response = await importBookletRoute(
      jsonRequest("http://localhost/api/v1/booklets/import", "POST", booklet, adminToken.token),
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      property: { id: string; name: string };
      counts: { rooms: number };
    };
    createdPropertyIds.push(body.property.id);
    expect(body.property.name).toBe(sourceName);
    expect(body.counts.rooms).toBe(1);

    const repeated = await importBookletRoute(
      jsonRequest("http://localhost/api/v1/booklets/import", "POST", booklet, adminToken.token),
    );
    expect(repeated.status).toBe(201);
    const repeatedBody = (await repeated.json()) as { property: { id: string; slug: string } };
    createdPropertyIds.push(repeatedBody.property.id);
    expect(repeatedBody.property.id).not.toBe(body.property.id);

    const invalid = await importBookletRoute(
      jsonRequest(
        "http://localhost/api/v1/booklets/import",
        "POST",
        { schemaVersion: 7, kind: SHARE_BOOKLET_KIND },
        adminToken.token,
      ),
    );
    expect(invalid.status).toBe(400);
    const invalidBody = (await invalid.json()) as {
      error: { code: string; issues?: Record<string, string[]> };
    };
    expect(invalidBody.error.code).toBe("validation_error");
    expect(invalidBody.error.issues?.schemaVersion?.[0]).toContain("Expected schemaVersion 1");

    const malformed = await importBookletRoute(
      jsonRequest("http://localhost/api/v1/booklets/import", "POST", "{not json", adminToken.token),
    );
    expect(malformed.status).toBe(400);
    const malformedBody = (await malformed.json()) as { error: { message: string } };
    expect(malformedBody.error.message).toMatch(/valid JSON/i);

    const anonymous = await importBookletRoute(
      jsonRequest("http://localhost/api/v1/booklets/import", "POST", booklet),
    );
    expect(anonymous.status).toBe(401);
  });
});
