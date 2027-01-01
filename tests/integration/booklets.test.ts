import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import { roomChanges, rooms, type RoomType } from "@/server/db/schema/rooms";
import { shareBooklets } from "@/server/db/schema/booklets";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createMetric, addReading } from "@/server/services/metrics";
import { createTokenKey } from "@/server/services/tokens";
import {
  buildShareBookletForExport,
  createBookletDraft,
  getBookletDraft,
  getBookletSource,
  listBookletDrafts,
  previewBooklet,
  previewBookletDraft,
  updateBookletDraft,
} from "@/server/services/booklets";
import { findPrivateFieldPaths, validateShareBooklet } from "@/server/validation/share-booklet";
import {
  GET as listBookletsRoute,
  POST as createBookletRoute,
} from "@/app/api/v1/properties/[propertyId]/booklets/route";
import { GET as getBookletSourceRoute } from "@/app/api/v1/properties/[propertyId]/booklets/source/route";
import { POST as previewBookletRoute } from "@/app/api/v1/properties/[propertyId]/booklets/preview/route";
import {
  GET as getBookletRoute,
  PATCH as updateBookletRoute,
} from "@/app/api/v1/properties/[propertyId]/booklets/[bookletId]/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `booklet-${label}-${randomUUID()}`;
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
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;
let kitchenId: string;
let livingId: string;
let archivedRoomId: string;
let metricElectricityId: string;
let metricRainfallId: string;
let propertyBMetricId: string;
let propertyBRoomId: string;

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

async function makeValidDraft() {
  return createBookletDraft(editor.actor, propertyA.id, {
    title: "Maple Street house handbook",
    roomIds: [kitchenId],
    roomDesignFields: ["notes", "paintColor", "paintColorHex", "paintBrand", "paintFinish", "paintCode", "changes"],
    metricIds: [metricElectricityId],
    includeOwnerNotes: true,
    ownerNotes: {
      intro: "Welcome to the house — here is what we learned living here.",
      entries: [{ title: "Water shutoff", body: "Behind the laundry door, lower left." }],
    },
  });
}

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Booklet Place ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
    addressLine1: "41 Maple Street",
    city: "Springfield",
    region: "IL",
    postalCode: "62704",
    country: "US",
    timezone: "America/Chicago",
    currency: "USD",
    notes: "Gate code 1234 — do not copy this raw note automatically.",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Booklet Other ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");

  kitchenId = await insertRoom(propertyA.id, {
    name: "Kitchen",
    roomType: "kitchen",
    notes: "South-facing window over the sink.",
    paintColor: "Sage",
    paintColorHex: "#A7B39A",
    paintBrand: "Benjamin Moore",
    paintFinish: "Eggshell",
    paintCode: "OC-123",
  });
  livingId = await insertRoom(propertyA.id, {
    name: "Living room",
    roomType: "living_room",
    notes: "Original fireplace mantle.",
    paintColor: "Warm white",
    paintColorHex: "#F4EFE6",
    paintBrand: "Sherwin-Williams",
    paintFinish: "Matte",
    paintCode: "SW-7006",
  });
  archivedRoomId = await insertRoom(propertyA.id, {
    name: "Old shed",
    roomType: "outdoor",
    notes: "Archived.",
    archivedAt: new Date(),
  });
  propertyBRoomId = await insertRoom(propertyB.id, {
    name: "Other kitchen",
    roomType: "kitchen",
    notes: "Should not leak into property A.",
  });

  await db.insert(roomChanges).values([
    {
      propertyId: propertyA.id,
      roomId: kitchenId,
      title: "Repaint upper cabinets",
      description: "Cream lacquer with soft-close hinges.",
      status: "planned",
      createdBy: editor.id,
    },
    {
      propertyId: propertyA.id,
      roomId: kitchenId,
      title: "Archived change",
      description: null,
      status: "done",
      archivedAt: new Date(),
    },
    {
      propertyId: propertyA.id,
      roomId: livingId,
      title: "Refinish floors",
      description: "Living room only.",
      status: "dreaming",
    },
  ]);

  const electricity = await createMetric(editor.actor, propertyA.id, {
    name: "Electricity use",
    description: "Monthly meter reading in kilowatt-hours.",
    kind: "measurement",
    unit: "kWh",
    category: "Utilities",
    aggregation: "sum",
    targetValue: 900,
  });
  metricElectricityId = electricity.id;
  await addReading(editor.actor, electricity.id, {
    value: 712.5,
    recordedOn: new Date("2026-10-01"),
    notes: "Fall reading",
  });

  const rainfall = await createMetric(editor.actor, propertyA.id, {
    name: "Rainfall",
    kind: "measurement",
    unit: "mm",
    aggregation: "sum",
  });
  metricRainfallId = rainfall.id;

  const bMetric = await createMetric(admin.actor, propertyB.id, {
    name: "Blue Pine water",
    kind: "measurement",
    unit: "L",
    aggregation: "sum",
  });
  propertyBMetricId = bMetric.id;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("booklet source and draft service", () => {
  it("lists only shareable source fields for the property", async () => {
    const source = await getBookletSource(viewer.actor, propertyA.id);
    expect(source.property.name).toContain("Booklet Place");
    expect(source.property).not.toHaveProperty("slug");
    expect(source.property).not.toHaveProperty("notes");
    expect(source.rooms.map((room) => room.id)).toEqual([kitchenId, livingId]);
    expect(source.rooms.some((room) => room.id === archivedRoomId)).toBe(false);
    expect(source.rooms.some((room) => room.id === propertyBRoomId)).toBe(false);
    expect(source.metrics.map((metric) => metric.id)).toEqual([metricElectricityId, metricRainfallId]);
    const kitchen = source.rooms.find((room) => room.id === kitchenId);
    expect(kitchen?.changes).toHaveLength(1);
    expect(kitchen).not.toHaveProperty("createdBy");
    expect(kitchen).not.toHaveProperty("propertyId");
    const serialized = JSON.stringify(source);
    expect(serialized).not.toContain("Gate code 1234");
    expect(serialized).not.toContain(propertyB.id);
  });

  it("creates, lists, reads, and revises a draft selection", async () => {
    const draft = await makeValidDraft();
    expect(draft.title).toBe("Maple Street house handbook");
    expect(draft.roomIds).toEqual([kitchenId]);
    expect(draft.metricIds).toEqual([metricElectricityId]);
    expect(draft.includeOwnerNotes).toBe(true);
    expect(draft.ownerNotes?.intro).toContain("Welcome to the house");

    const listed = await listBookletDrafts(viewer.actor, propertyA.id);
    expect(listed.some((item) => item.id === draft.id)).toBe(true);

    const loaded = await getBookletDraft(viewer.actor, propertyA.id, draft.id);
    expect(loaded.id).toBe(draft.id);

    const updated = await updateBookletDraft(editor.actor, propertyA.id, draft.id, {
      title: "Maple Street revised handbook",
      roomIds: [livingId],
      roomDesignFields: ["paintColor"],
      metricIds: [],
      includeOwnerNotes: false,
      ownerNotes: null,
    });
    expect(updated.title).toBe("Maple Street revised handbook");
    expect(updated.roomIds).toEqual([livingId]);
    expect(updated.roomDesignFields).toEqual(["paintColor"]);
    expect(updated.metricIds).toEqual([]);
    expect(updated.includeOwnerNotes).toBe(false);
    expect(updated.ownerNotes).toBeNull();

    const auditRows = await db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.entityId, draft.id));
    expect(auditRows.map((row) => row.action).sort()).toEqual([
      "share_booklet.create",
      "share_booklet.update",
    ]);
  });

  it("rejects drafts that reference rooms or metrics outside the property", async () => {
    await expect(
      createBookletDraft(editor.actor, propertyA.id, {
        title: "Cross property",
        roomIds: [propertyBRoomId],
        roomDesignFields: [],
        metricIds: [],
        includeOwnerNotes: false,
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      createBookletDraft(editor.actor, propertyA.id, {
        title: "Archived room",
        roomIds: [archivedRoomId],
        roomDesignFields: [],
        metricIds: [],
        includeOwnerNotes: false,
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      createBookletDraft(editor.actor, propertyA.id, {
        title: "Cross metric",
        roomIds: [],
        roomDesignFields: [],
        metricIds: [propertyBMetricId],
        includeOwnerNotes: false,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("enforces property roles and scoping", async () => {
    await expect(
      createBookletDraft(viewer.actor, propertyA.id, {
        title: "Viewer draft",
        roomIds: [],
        roomDesignFields: [],
        metricIds: [],
        includeOwnerNotes: false,
      }),
    ).rejects.toThrow(ForbiddenError);

    const draft = await makeValidDraft();
    await expect(getBookletDraft(outsider.actor, propertyA.id, draft.id)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(updateBookletDraft(viewer.actor, propertyA.id, draft.id, { title: "Nope" })).rejects.toThrow(
      ForbiddenError,
    );
    await expect(getBookletDraft(admin.actor, propertyB.id, draft.id)).rejects.toThrow(NotFoundError);
    const otherList = await listBookletDrafts(admin.actor, propertyB.id);
    expect(otherList.some((item) => item.id === draft.id)).toBe(false);
  });
});

describe("booklet preview and export document", () => {
  it("builds a clean redacted booklet from the saved draft", async () => {
    const draft = await makeValidDraft();
    const preview = await previewBookletDraft(viewer.actor, propertyA.id, draft.id);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const booklet = preview.booklet;

    expect(booklet.schemaVersion).toBe(1);
    expect(booklet.kind).toBe("hearth.share-booklet");
    expect(booklet.manifest.bookletId).toBe(draft.id);
    expect(booklet.manifest.title).toBe("Maple Street house handbook");
    expect(booklet.manifest.sourceProperty.name).toContain("Booklet Place");
    expect(booklet.manifest.selection).toEqual({
      roomCount: 1,
      metricCount: 1,
      roomDesignFields: [
        "notes",
        "paintColor",
        "paintColorHex",
        "paintBrand",
        "paintFinish",
        "paintCode",
        "changes",
      ],
      includeOwnerNotes: true,
    });
    expect(booklet.rooms).toHaveLength(1);
    expect(booklet.rooms[0]?.name).toBe("Kitchen");
    expect(booklet.rooms[0]?.design?.changes).toEqual([
      { title: "Repaint upper cabinets", description: "Cream lacquer with soft-close hinges.", status: "planned" },
    ]);
    expect(booklet.metrics).toHaveLength(1);
    expect(booklet.metrics[0]?.name).toBe("Electricity use");
    expect(booklet.metrics[0]?.readings).toEqual([
      { recordedOn: "2026-10-01", value: 712.5, notes: "Fall reading" },
    ]);
    expect(booklet.ownerNotes).toEqual({
      intro: "Welcome to the house — here is what we learned living here.",
      entries: [{ title: "Water shutoff", body: "Behind the laundry door, lower left." }],
    });

    const serialized = JSON.stringify(booklet);
    expect(serialized).not.toContain("Living room");
    expect(serialized).not.toContain("Refinish floors");
    expect(serialized).not.toContain("Rainfall");
    expect(serialized).not.toContain("Old shed");
    expect(serialized).not.toContain("Gate code 1234");
    expect(findPrivateFieldPaths(booklet)).toEqual([]);
    expect(validateShareBooklet(booklet).ok).toBe(true);
  });

  it("includes only selected room-design fields and omits owner notes when not selected", async () => {
    const draft = await createBookletDraft(editor.actor, propertyA.id, {
      title: "Paint colours only",
      roomIds: [kitchenId],
      roomDesignFields: ["paintColor"],
      metricIds: [],
      includeOwnerNotes: false,
    });
    const preview = await previewBookletDraft(viewer.actor, propertyA.id, draft.id);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.booklet.rooms[0]?.design).toEqual({ paintColor: "Sage" });
    expect(preview.booklet.ownerNotes).toBeUndefined();
    expect(preview.booklet.metrics).toEqual([]);
    expect(preview.booklet.manifest.selection.roomDesignFields).toEqual(["paintColor"]);
  });

  it("returns issues instead of an invalid booklet for incomplete selections", async () => {
    const draft = await createBookletDraft(editor.actor, propertyA.id, {
      title: "Empty draft",
      roomIds: [],
      roomDesignFields: [],
      metricIds: [],
      includeOwnerNotes: true,
    });
    const preview = await previewBookletDraft(viewer.actor, propertyA.id, draft.id);
    expect(preview.ok).toBe(false);
    if (preview.ok) return;
    expect(Object.values(preview.issues).flat().join(" ")).toMatch(/owner notes|at least one/i);

    const live = await previewBooklet(viewer.actor, propertyA.id, {
      title: "Live preview",
      roomIds: [livingId],
      roomDesignFields: ["paintColorHex"],
      metricIds: [],
      includeOwnerNotes: false,
    });
    expect(live.ok).toBe(true);
    if (!live.ok) return;
    expect(live.booklet.rooms[0]?.design).toEqual({ paintColorHex: "#F4EFE6" });
  });

  it("uses the same validated document for export", async () => {
    const draft = await makeValidDraft();
    const booklet = await buildShareBookletForExport(viewer.actor, propertyA.id, draft.id);
    expect(validateShareBooklet(booklet).ok).toBe(true);
    expect(booklet.rooms[0]?.name).toBe("Kitchen");
    expect(booklet.metrics[0]?.name).toBe("Electricity use");

    const broken = await createBookletDraft(editor.actor, propertyA.id, {
      title: "Broken",
      roomIds: [],
      roomDesignFields: [],
      metricIds: [],
      includeOwnerNotes: true,
    });
    await expect(
      buildShareBookletForExport(viewer.actor, propertyA.id, broken.id),
    ).rejects.toThrow(ValidationError);

    await db
      .update(shareBooklets)
      .set({ archivedAt: new Date() })
      .where(eq(shareBooklets.id, broken.id));
  });
});

describe("booklet HTTP routes", () => {
  it("authenticates, creates, lists, previews, and updates drafts", async () => {
    const writeKey = await createTokenKey(editor.actor, {
      name: "booklet-write",
      scopes: ["read", "write"],
      propertyId: propertyA.id,
    });
    const readKey = await createTokenKey(viewer.actor, {
      name: "booklet-read",
      scopes: ["read"],
      propertyId: propertyA.id,
    });

    const anonymous = await listBookletsRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/booklets`),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(anonymous.status).toBe(401);

    const sourceResponse = await getBookletSourceRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/booklets/source`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(sourceResponse.status).toBe(200);
    const sourceBody = (await sourceResponse.json()) as { source: { rooms: unknown[] } };
    expect(sourceBody.source.rooms).toHaveLength(2);

    const createResponse = await createBookletRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/booklets`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          title: "Route booklet",
          roomIds: [kitchenId],
          roomDesignFields: ["paintColor"],
          metricIds: [metricElectricityId],
          includeOwnerNotes: false,
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(createResponse.status).toBe(201);
    const created = (await createResponse.json()) as { draft: { id: string; title: string } };
    expect(created.draft.title).toBe("Route booklet");

    const forbiddenCreate = await createBookletRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/booklets`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${readKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "No write" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(forbiddenCreate.status).toBe(403);

    const invalidCreate = await createBookletRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/booklets`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Bad", roomIds: [propertyBRoomId] }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(invalidCreate.status).toBe(400);

    const listResponse = await listBookletsRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/booklets`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(listResponse.status).toBe(200);
    const listBody = (await listResponse.json()) as { drafts: { id: string }[] };
    expect(listBody.drafts.some((draft) => draft.id === created.draft.id)).toBe(true);

    const previewResponse = await previewBookletRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/booklets/preview`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${readKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          title: "Live preview",
          roomIds: [kitchenId],
          roomDesignFields: ["paintColor"],
          metricIds: [],
          includeOwnerNotes: false,
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(previewResponse.status).toBe(200);
    const previewBody = (await previewResponse.json()) as {
      preview: { ok: boolean; booklet?: { rooms: { name: string }[] } };
    };
    expect(previewBody.preview.ok).toBe(true);
    expect(previewBody.preview.booklet?.rooms[0]?.name).toBe("Kitchen");

    const updateResponse = await updateBookletRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/booklets/${created.draft.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Route booklet revised", roomIds: [livingId] }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id, bookletId: created.draft.id }) },
    );
    expect(updateResponse.status).toBe(200);
    const updated = (await updateResponse.json()) as { draft: { title: string; roomIds: string[] } };
    expect(updated.draft.title).toBe("Route booklet revised");
    expect(updated.draft.roomIds).toEqual([livingId]);

    const getResponse = await getBookletRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/booklets/${created.draft.id}`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ propertyId: propertyA.id, bookletId: created.draft.id }) },
    );
    expect(getResponse.status).toBe(200);

    const missing = await getBookletRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/booklets/${randomUUID()}`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ propertyId: propertyA.id, bookletId: randomUUID() }) },
    );
    expect(missing.status).toBe(404);
  });
});
