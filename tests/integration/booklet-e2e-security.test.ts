import Ajv from "ajv";
import addFormats from "ajv-formats";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import { metricReadings, metrics } from "@/server/db/schema/metrics";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import { roomChanges, rooms, type RoomType } from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { resetRateLimits } from "@/server/http/rate-limit";
import { addMember, createProperty, slugifyPropertyName, type Property } from "@/server/services/properties";
import { addReading, createMetric } from "@/server/services/metrics";
import { createTokenKey } from "@/server/services/tokens";
import {
  SHARE_BOOKLET_EXCLUDED_CATEGORIES,
  SHARE_BOOKLET_KIND,
  SHARE_BOOKLET_REDACTION_POLICY_VERSION,
  findPrivateFieldPaths,
  validateShareBooklet,
  type ShareBooklet,
} from "@/server/validation/share-booklet";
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
import { GET as previewBookletDraftRoute } from "@/app/api/v1/properties/[propertyId]/booklets/[bookletId]/preview/route";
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

type RouteHandler = (
  request: Request,
  context?: { params: Promise<Record<string, string>> },
) => Promise<Response>;

interface TestUser {
  id: string;
  email: string;
  actor: Actor;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

const CANARIES = {
  rawPropertyNotes: "E2E-BOOKLET-RAW-PROPERTY-NOTES-001",
  selectedRoomName: "Kitchen",
  selectedRoomNotes: "E2E-BOOKLET-KITCHEN-NOTES-PUBLIC-001",
  selectedPaintColor: "Sage E2E",
  selectedPaintColorHex: "#A7B39A",
  selectedPaintBrand: "E2E-BOOKLET-BRAND-PUBLIC-001",
  selectedPaintFinish: "E2E-BOOKLET-FINISH-PUBLIC-001",
  selectedPaintCode: "E2E-BOOKLET-CODE-PUBLIC-001",
  selectedChangeTitle: "E2E-BOOKLET-CHANGE-PUBLIC-001",
  selectedChangeDescription: "E2E-BOOKLET-CHANGE-DESC-PUBLIC-001",
  archivedChangeTitle: "E2E-BOOKLET-ARCHIVED-CHANGE-001",
  unselectedRoomName: "E2E-BOOKLET-UNSELECTED-ATTIC-001",
  unselectedRoomNotes: "E2E-BOOKLET-ATTIC-NOTES-SECRET-001",
  unselectedRoomPaintColor: "E2E-BOOKLET-ATTIC-PAINT-SECRET-001",
  unselectedRoomChangeTitle: "E2E-BOOKLET-ATTIC-CHANGE-SECRET-001",
  archivedRoomName: "E2E-BOOKLET-ARCHIVED-ROOM-001",
  archivedRoomNotes: "E2E-BOOKLET-ARCHIVED-NOTES-SECRET-001",
  selectedMetricName: "E2E-BOOKLET-ELECTRICITY-PUBLIC-001",
  selectedMetricDescription: "E2E-BOOKLET-METRIC-DESC-PUBLIC-001",
  selectedMetricCategory: "E2E-BOOKLET-METRIC-CATEGORY-001",
  selectedReadingNotes: "E2E-BOOKLET-READING-NOTES-PUBLIC-001",
  unselectedMetricName: "E2E-BOOKLET-UNSELECTED-METRIC-001",
  unselectedMetricDescription: "E2E-BOOKLET-UNSELECTED-METRIC-DESC-001",
  archivedMetricName: "E2E-BOOKLET-ARCHIVED-METRIC-001",
  otherPropertyName: "E2E-BOOKLET-OTHER-PROPERTY-001",
  otherPropertyRoomName: "E2E-BOOKLET-OTHER-ROOM-001",
  otherPropertyMetricName: "E2E-BOOKLET-OTHER-METRIC-001",
  ownerNoteIntro: "E2E-BOOKLET-OWNER-INTRO-PUBLIC-001",
  ownerNoteTitle: "E2E-BOOKLET-OWNER-NOTE-TITLE-001",
  ownerNoteBody: "E2E-BOOKLET-OWNER-NOTE-BODY-001",
} as const;

const sourceExcludedCanaries = [
  CANARIES.rawPropertyNotes,
  CANARIES.archivedChangeTitle,
  CANARIES.archivedRoomName,
  CANARIES.archivedRoomNotes,
  CANARIES.archivedMetricName,
  CANARIES.otherPropertyName,
  CANARIES.otherPropertyRoomName,
  CANARIES.otherPropertyMetricName,
];

const sourceCanaries = [
  CANARIES.rawPropertyNotes,
  CANARIES.archivedChangeTitle,
  CANARIES.unselectedRoomName,
  CANARIES.unselectedRoomNotes,
  CANARIES.unselectedRoomPaintColor,
  CANARIES.unselectedRoomChangeTitle,
  CANARIES.archivedRoomName,
  CANARIES.archivedRoomNotes,
  CANARIES.unselectedMetricName,
  CANARIES.unselectedMetricDescription,
  CANARIES.archivedMetricName,
  CANARIES.otherPropertyName,
  CANARIES.otherPropertyRoomName,
  CANARIES.otherPropertyMetricName,
];

const partialUnselectedDesignCanaries = [
  CANARIES.selectedRoomNotes,
  CANARIES.selectedPaintColorHex,
  CANARIES.selectedPaintBrand,
  CANARIES.selectedPaintFinish,
  CANARIES.selectedPaintCode,
  CANARIES.selectedChangeTitle,
  CANARIES.selectedChangeDescription,
];

function expectNoValues(haystack: string, values: readonly string[], label: string): void {
  for (const value of values) {
    expect(haystack, `${label} leaked ${value}`).not.toContain(value);
  }
}

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `booklet-e2e-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({
    id,
    name: `Booklet E2E ${label}`,
    email,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  return { id, email, actor: { userId: id, isAdmin } };
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(apiTokens).where(inArray(apiTokens.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
    await db.delete(account).where(inArray(account.userId, createdUserIds));
    await db.delete(session).where(inArray(session.userId, createdUserIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.userId, createdUserIds));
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

async function callRoute(
  handler: RouteHandler,
  method: string,
  url: string,
  token: string | null,
  options: {
    body?: unknown;
    rawBody?: boolean;
    params?: Record<string, string>;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (token) headers.authorization = `Bearer ${token}`;
  let body: string | undefined;
  if (options.body !== undefined) {
    headers["content-type"] = headers["content-type"] ?? "application/json";
    body = options.rawBody ? String(options.body) : JSON.stringify(options.body);
  }
  const request = new Request(`http://localhost${url}`, { method, headers, body });
  const response = await handler(
    request,
    options.params ? { params: Promise.resolve(options.params) } : undefined,
  );
  const bytes = Buffer.from(await response.arrayBuffer());
  const text = bytes.toString("utf8");
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: response.status, headers: response.headers, json: json as any, text, bytes };
}

interface ErrorBody {
  error: { code: string; message: string; issues?: Record<string, string[]> };
}

let admin: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;

let adminToken: string;
let editorToken: string;
let viewerToken: string;
let outsiderToken: string;

let sourceProperty: Property;
let otherProperty: Property;
let sourceName: string;
let sourceRoomId: string;
let unselectedRoomId: string;
let archivedRoomId: string;
let selectedMetricId: string;
let unselectedMetricId: string;
let archivedMetricId: string;
let otherRoomId: string;
let otherMetricId: string;

let draftId: string;
let partialDraftId: string;

const fullSelection = () => ({
  title: "Maple Grove handover booklet",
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
  metricIds: [selectedMetricId],
  includeOwnerNotes: true,
  ownerNotes: {
    intro: CANARIES.ownerNoteIntro,
    entries: [{ title: CANARIES.ownerNoteTitle, body: CANARIES.ownerNoteBody }],
  },
});

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  sourceName = `E2E Booklet House ${randomUUID().slice(0, 6)}`;
  sourceProperty = await createProperty(admin.actor, {
    name: sourceName,
    kind: "primary_residence",
    addressLine1: "17 Orchard Lane",
    addressLine2: "Unit B",
    city: "Springfield",
    region: "IL",
    postalCode: "62704",
    country: "US",
    timezone: "America/Chicago",
    currency: "USD",
    notes: CANARIES.rawPropertyNotes,
  });
  otherProperty = await createProperty(admin.actor, {
    name: CANARIES.otherPropertyName,
    kind: "secondary",
    notes: "Other property private notes.",
  });
  createdPropertyIds.push(sourceProperty.id, otherProperty.id);

  await addMember(admin.actor, sourceProperty.id, editor.id, "editor");
  await addMember(admin.actor, sourceProperty.id, viewer.id, "viewer");

  sourceRoomId = await insertRoom(sourceProperty.id, {
    name: CANARIES.selectedRoomName,
    roomType: "kitchen",
    notes: CANARIES.selectedRoomNotes,
    paintColor: CANARIES.selectedPaintColor,
    paintColorHex: CANARIES.selectedPaintColorHex,
    paintBrand: CANARIES.selectedPaintBrand,
    paintFinish: CANARIES.selectedPaintFinish,
    paintCode: CANARIES.selectedPaintCode,
  });
  unselectedRoomId = await insertRoom(sourceProperty.id, {
    name: CANARIES.unselectedRoomName,
    roomType: "attic",
    notes: CANARIES.unselectedRoomNotes,
    paintColor: CANARIES.unselectedRoomPaintColor,
  });
  archivedRoomId = await insertRoom(sourceProperty.id, {
    name: CANARIES.archivedRoomName,
    roomType: "outdoor",
    notes: CANARIES.archivedRoomNotes,
    archivedAt: new Date(),
  });
  otherRoomId = await insertRoom(otherProperty.id, {
    name: CANARIES.otherPropertyRoomName,
    roomType: "kitchen",
  });

  await db.insert(roomChanges).values([
    {
      propertyId: sourceProperty.id,
      roomId: sourceRoomId,
      title: CANARIES.selectedChangeTitle,
      description: CANARIES.selectedChangeDescription,
      status: "planned",
      createdBy: editor.id,
    },
    {
      propertyId: sourceProperty.id,
      roomId: sourceRoomId,
      title: CANARIES.archivedChangeTitle,
      description: "Archived change description.",
      status: "done",
      archivedAt: new Date(),
    },
    {
      propertyId: sourceProperty.id,
      roomId: unselectedRoomId,
      title: CANARIES.unselectedRoomChangeTitle,
      description: "Belongs to the unselected attic.",
      status: "dreaming",
    },
  ]);

  const selectedMetric = await createMetric(editor.actor, sourceProperty.id, {
    name: CANARIES.selectedMetricName,
    description: CANARIES.selectedMetricDescription,
    kind: "measurement",
    unit: "kWh",
    category: CANARIES.selectedMetricCategory,
    aggregation: "sum",
    targetValue: 900,
  });
  selectedMetricId = selectedMetric.id;
  await addReading(editor.actor, selectedMetric.id, {
    value: 712.5,
    recordedOn: new Date("2026-10-01"),
    notes: CANARIES.selectedReadingNotes,
  });

  const unselectedMetric = await createMetric(editor.actor, sourceProperty.id, {
    name: CANARIES.unselectedMetricName,
    description: CANARIES.unselectedMetricDescription,
    kind: "count",
    unit: "visits",
    aggregation: "sum",
  });
  unselectedMetricId = unselectedMetric.id;

  const archivedMetric = await createMetric(editor.actor, sourceProperty.id, {
    name: CANARIES.archivedMetricName,
    kind: "measurement",
    unit: "mm",
    aggregation: "sum",
  });
  await db
    .update(metrics)
    .set({ archivedAt: new Date() })
    .where(eq(metrics.id, archivedMetric.id));
  archivedMetricId = archivedMetric.id;

  const otherMetric = await createMetric(admin.actor, otherProperty.id, {
    name: CANARIES.otherPropertyMetricName,
    kind: "measurement",
    unit: "L",
    aggregation: "sum",
  });
  otherMetricId = otherMetric.id;

  adminToken = (
    await createTokenKey(admin.actor, {
      name: "booklet-e2e-admin",
      scopes: ["read", "write"],
      propertyId: null,
    })
  ).token;
  editorToken = (
    await createTokenKey(editor.actor, {
      name: "booklet-e2e-editor",
      scopes: ["read", "write"],
      propertyId: sourceProperty.id,
    })
  ).token;
  viewerToken = (
    await createTokenKey(viewer.actor, {
      name: "booklet-e2e-viewer",
      scopes: ["read"],
      propertyId: sourceProperty.id,
    })
  ).token;
  outsiderToken = (
    await createTokenKey(outsider.actor, {
      name: "booklet-e2e-outsider",
      scopes: ["read", "write"],
      propertyId: null,
    })
  ).token;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

beforeEach(() => {
  resetRateLimits();
});

describe("booklet selection and export end-to-end flow", () => {
  it("lists only shareable source material and persists, revises, and previews drafts through HTTP", async () => {
    const sourceResponse = await callRoute(
      getBookletSourceRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/source`,
      viewerToken,
      { params: { propertyId: sourceProperty.id } },
    );
    expect(sourceResponse.status).toBe(200);
    const source = sourceResponse.json.source as {
      property: Record<string, unknown>;
      rooms: Array<{ id: string }>;
      metrics: Array<{ id: string }>;
    };
    expect(source.property).toEqual({
      name: sourceName,
      kind: "primary_residence",
      addressLine1: "17 Orchard Lane",
      addressLine2: "Unit B",
      city: "Springfield",
      region: "IL",
      postalCode: "62704",
      country: "US",
      timezone: "America/Chicago",
      currency: "USD",
    });
    expect(Object.keys(source.property).sort()).not.toContain("notes");
    expect(Object.keys(source.property).sort()).not.toContain("slug");
    expect(source.rooms.map((room) => room.id).sort()).toEqual([sourceRoomId, unselectedRoomId].sort());
    expect(source.metrics.map((metric) => metric.id).sort()).toEqual(
      [selectedMetricId, unselectedMetricId].sort(),
    );
    expect(sourceResponse.text).not.toContain(archivedRoomId);
    expect(sourceResponse.text).not.toContain(archivedMetricId);
    expect(sourceResponse.text).not.toContain(otherProperty.id);
    expect(sourceResponse.text).not.toContain(otherRoomId);
    expect(sourceResponse.text).not.toContain(otherMetricId);
    expectNoValues(sourceResponse.text, sourceExcludedCanaries, "booklet source");
    expect(sourceResponse.text).not.toContain("createdBy");
    expect(sourceResponse.text).not.toContain("propertyId");

    const created = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      editorToken,
      { body: fullSelection(), params: { propertyId: sourceProperty.id } },
    );
    expect(created.status).toBe(201);
    draftId = created.json.draft.id as string;
    expect(created.json.draft).toMatchObject({
      propertyId: sourceProperty.id,
      title: fullSelection().title,
      roomIds: [sourceRoomId],
      metricIds: [selectedMetricId],
      includeOwnerNotes: true,
    });

    const partial = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      editorToken,
      {
        body: {
          title: "Paint colour only booklet",
          roomIds: [sourceRoomId],
          roomDesignFields: ["paintColor"],
          metricIds: [],
          includeOwnerNotes: false,
        },
        params: { propertyId: sourceProperty.id },
      },
    );
    expect(partial.status).toBe(201);
    partialDraftId = partial.json.draft.id as string;

    const listed = await callRoute(
      listBookletsRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      viewerToken,
      { params: { propertyId: sourceProperty.id } },
    );
    expect(listed.status).toBe(200);
    expect(
      (listed.json.drafts as Array<{ id: string }>).map((draft) => draft.id).sort(),
    ).toEqual(expect.arrayContaining([draftId, partialDraftId].sort()));

    const loaded = await callRoute(
      getBookletRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${draftId}`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: draftId } },
    );
    expect(loaded.status).toBe(200);
    expect(loaded.json.draft.id).toBe(draftId);

    const livePreview = await callRoute(
      previewBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets/preview`,
      viewerToken,
      {
        body: {
          title: "Live preview",
          roomIds: [sourceRoomId],
          roomDesignFields: ["paintColor"],
          metricIds: [],
          includeOwnerNotes: false,
        },
        params: { propertyId: sourceProperty.id },
      },
    );
    expect(livePreview.status).toBe(200);
    expect(livePreview.json.preview.ok).toBe(true);
    expect(livePreview.json.preview.booklet.rooms[0].design).toEqual({
      paintColor: CANARIES.selectedPaintColor,
    });
    expectNoValues(livePreview.text, partialUnselectedDesignCanaries, "live preview");

    const savedPreview = await callRoute(
      previewBookletDraftRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${draftId}/preview`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: draftId } },
    );
    expect(savedPreview.status).toBe(200);
    expect(savedPreview.json.preview.ok).toBe(true);
    expect(savedPreview.json.preview.booklet.rooms[0].design).toMatchObject({
      notes: CANARIES.selectedRoomNotes,
      paintBrand: CANARIES.selectedPaintBrand,
    });

    const revisionDraft = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      editorToken,
      { body: fullSelection(), params: { propertyId: sourceProperty.id } },
    );
    expect(revisionDraft.status).toBe(201);
    const revisionId = revisionDraft.json.draft.id as string;
    const cleared = await callRoute(
      updateBookletRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/properties/${sourceProperty.id}/booklets/${revisionId}`,
      editorToken,
      {
        body: { title: "Rooms removed", roomIds: [] },
        params: { propertyId: sourceProperty.id, bookletId: revisionId },
      },
    );
    expect(cleared.status).toBe(200);
    expect(cleared.json.draft.roomIds).toEqual([]);
    expect(cleared.json.draft.roomDesignFields).toEqual([]);
    expect(cleared.json.draft.metricIds).toEqual([selectedMetricId]);
    expect(cleared.json.draft.includeOwnerNotes).toBe(true);

    const revised = await callRoute(
      updateBookletRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/properties/${sourceProperty.id}/booklets/${revisionId}`,
      editorToken,
      {
        body: { roomIds: [unselectedRoomId], roomDesignFields: ["paintColor"] },
        params: { propertyId: sourceProperty.id, bookletId: revisionId },
      },
    );
    expect(revised.status).toBe(200);
    expect(revised.json.draft.roomIds).toEqual([unselectedRoomId]);
    expect(revised.json.draft.roomDesignFields).toEqual(["paintColor"]);
  });

  it("exports schema-valid JSON containing only the selected content and no private fields", async () => {
    const response = await callRoute(
      exportBookletJsonRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${draftId}/export/json`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: draftId } },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="Maple-Grove-handover-booklet-share-booklet-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");

    const booklet = response.json as ShareBooklet;
    expect(validateJsonSchema(booklet), JSON.stringify(validateJsonSchema.errors)).toBe(true);
    expect(validateShareBooklet(booklet).ok).toBe(true);
    expect(findPrivateFieldPaths(booklet)).toEqual([]);
    expect(Object.keys(booklet).sort()).toEqual(
      [
        "schemaVersion",
        "kind",
        "manifest",
        "rooms",
        "metrics",
        "ownerNotes",
        "exportMetadata",
      ].sort(),
    );
    expect(booklet.schemaVersion).toBe(1);
    expect(booklet.kind).toBe(SHARE_BOOKLET_KIND);
    expect(booklet.manifest.bookletId).toBe(draftId);
    expect(booklet.manifest.title).toBe("Maple Grove handover booklet");
    expect(booklet.manifest.sourceProperty).toEqual({
      name: sourceName,
      kind: "primary_residence",
      addressLine1: "17 Orchard Lane",
      addressLine2: "Unit B",
      city: "Springfield",
      region: "IL",
      postalCode: "62704",
      country: "US",
      timezone: "America/Chicago",
      currency: "USD",
    });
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
    expect(booklet.manifest.redaction).toEqual({
      policyVersion: SHARE_BOOKLET_REDACTION_POLICY_VERSION,
      mode: "omit",
      excludedCategories: [...SHARE_BOOKLET_EXCLUDED_CATEGORIES],
    });
    expect(booklet.exportMetadata.format).toBe("json");
    expect(booklet.exportMetadata.generator.name).toBe("hearth");

    expect(booklet.rooms).toHaveLength(1);
    expect(booklet.rooms[0]).toMatchObject({
      ref: "room-1",
      name: CANARIES.selectedRoomName,
      roomType: "kitchen",
      design: {
        notes: CANARIES.selectedRoomNotes,
        paintColor: CANARIES.selectedPaintColor,
        paintColorHex: CANARIES.selectedPaintColorHex,
        paintBrand: CANARIES.selectedPaintBrand,
        paintFinish: CANARIES.selectedPaintFinish,
        paintCode: CANARIES.selectedPaintCode,
        changes: [
          {
            title: CANARIES.selectedChangeTitle,
            description: CANARIES.selectedChangeDescription,
            status: "planned",
          },
        ],
      },
    });
    expect(booklet.rooms[0]?.design?.changes).toHaveLength(1);
    expect(booklet.metrics).toHaveLength(1);
    expect(booklet.metrics[0]).toMatchObject({
      ref: "metric-1",
      name: CANARIES.selectedMetricName,
      description: CANARIES.selectedMetricDescription,
      kind: "measurement",
      unit: "kWh",
      category: CANARIES.selectedMetricCategory,
      aggregation: "sum",
      targetValue: 900,
      readings: [
        {
          recordedOn: "2026-10-01",
          value: 712.5,
          notes: CANARIES.selectedReadingNotes,
        },
      ],
    });
    expect(booklet.ownerNotes).toEqual({
      intro: CANARIES.ownerNoteIntro,
      entries: [{ title: CANARIES.ownerNoteTitle, body: CANARIES.ownerNoteBody }],
    });

    expectNoValues(response.text, sourceCanaries, "JSON export");
    for (const id of [
      sourceProperty.id,
      sourceRoomId,
      unselectedRoomId,
      archivedRoomId,
      selectedMetricId,
      unselectedMetricId,
      archivedMetricId,
      otherProperty.id,
      otherRoomId,
      otherMetricId,
      admin.id,
      editor.id,
      viewer.id,
      outsider.id,
      editor.email,
      viewer.email,
    ]) {
      expect(response.text, `JSON export leaked id ${id}`).not.toContain(id);
    }
    for (const forbiddenKey of [
      "createdBy",
      "updatedBy",
      "propertyId",
      "storageKey",
      "archivedAt",
      "slug",
    ]) {
      expect(response.text).not.toContain(forbiddenKey);
    }
  });

  it("renders a print-safe A4 PDF with the same selected content and no private fields", async () => {
    const response = await callRoute(
      exportBookletPdfRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${draftId}/export/pdf`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: draftId } },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="Maple-Grove-handover-booklet-share-booklet-\d{4}-\d{2}-\d{2}\.pdf"$/,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");

    const parsed = inspectPdf(response.bytes);
    expect(parsed.pageCount).toBeGreaterThanOrEqual(2);
    for (const size of parsed.pageSizes) {
      expect(Math.round(size.width)).toBe(595);
      expect(Math.round(size.height)).toBe(842);
    }
    for (let page = 1; page <= parsed.pageCount; page++) {
      expect(parsed.pageTexts[page - 1]).toContain(`Page ${page} of ${parsed.pageCount}`);
    }

    const text = normalizePdfWhitespace(parsed.text);
    expect(text).toContain("Maple Grove handover booklet");
    expect(text).toContain(sourceName);
    expect(text).toContain("17 Orchard Lane");
    expect(text).toContain(CANARIES.selectedRoomName);
    expect(text).toContain(CANARIES.selectedRoomNotes);
    expect(text).toContain(CANARIES.selectedPaintColor);
    expect(text).toContain(CANARIES.selectedPaintColorHex);
    expect(text).toContain(CANARIES.selectedPaintBrand);
    expect(text).toContain(CANARIES.selectedPaintFinish);
    expect(text).toContain(CANARIES.selectedPaintCode);
    expect(text).toContain(CANARIES.selectedChangeTitle);
    expect(text).toContain(CANARIES.selectedMetricName);
    expect(text).toContain(CANARIES.selectedReadingNotes);
    expect(text).toContain(CANARIES.ownerNoteIntro);
    expect(text).toContain(CANARIES.ownerNoteTitle);
    expect(text).toContain(CANARIES.ownerNoteBody);

    expectNoValues(text, sourceCanaries, "PDF export");
    for (const id of [
      sourceProperty.id,
      sourceRoomId,
      unselectedRoomId,
      archivedRoomId,
      selectedMetricId,
      unselectedMetricId,
      archivedMetricId,
      otherProperty.id,
      otherRoomId,
      otherMetricId,
      admin.id,
      editor.id,
      viewer.id,
      editor.email,
      viewer.email,
    ]) {
      expect(text, `PDF export leaked id ${id}`).not.toContain(id);
    }
    for (const forbiddenKey of [
      "createdBy",
      "updatedBy",
      "propertyId",
      "storageKey",
      "archivedAt",
      "slug",
    ]) {
      expect(text).not.toContain(forbiddenKey);
    }
  });

  it("omits unselected rooms, design details, and metrics from both export formats", async () => {
    const jsonResponse = await callRoute(
      exportBookletJsonRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${partialDraftId}/export/json`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: partialDraftId } },
    );
    expect(jsonResponse.status).toBe(200);
    const booklet = jsonResponse.json as ShareBooklet;
    expect(validateJsonSchema(booklet), JSON.stringify(validateJsonSchema.errors)).toBe(true);
    expect(validateShareBooklet(booklet).ok).toBe(true);
    expect(booklet.manifest.selection).toEqual({
      roomCount: 1,
      metricCount: 0,
      roomDesignFields: ["paintColor"],
      includeOwnerNotes: false,
    });
    expect(booklet.rooms).toEqual([
      {
        ref: "room-1",
        name: CANARIES.selectedRoomName,
        roomType: "kitchen",
        design: { paintColor: CANARIES.selectedPaintColor },
      },
    ]);
    expect(booklet.metrics).toEqual([]);
    expect(booklet.ownerNotes).toBeUndefined();
    expect(Object.keys(booklet)).not.toContain("ownerNotes");

    expectNoValues(jsonResponse.text, partialUnselectedDesignCanaries, "partial JSON export");
    expectNoValues(
      jsonResponse.text,
      [
        CANARIES.selectedMetricName,
        CANARIES.selectedMetricDescription,
        CANARIES.selectedMetricCategory,
        CANARIES.selectedReadingNotes,
        CANARIES.ownerNoteIntro,
        CANARIES.ownerNoteTitle,
        CANARIES.ownerNoteBody,
        ...sourceCanaries,
      ],
      "partial JSON export",
    );

    const pdfResponse = await callRoute(
      exportBookletPdfRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${partialDraftId}/export/pdf`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: partialDraftId } },
    );
    expect(pdfResponse.status).toBe(200);
    const text = normalizePdfWhitespace(inspectPdf(pdfResponse.bytes).text);

    expect(text).toContain(CANARIES.selectedRoomName);
    expect(text).toContain(CANARIES.selectedPaintColor);
    expect(text).toContain("Paint colour");
    expect(text).toContain("No owner notes");
    expect(text).toContain("0 metrics");
    expect(text).toContain("1 room");

    expect(text).not.toContain("Room notes");
    expect(text).not.toContain("Paint colour swatch");
    expect(text).not.toContain("Paint brand");
    expect(text).not.toContain("Paint finish");
    expect(text).not.toContain("Paint code");
    expect(text).not.toContain("Room changes");
    expect(text).not.toContain("Selected metrics");
    expect(text).not.toContain("Owner notes included");
    expect(text).not.toContain(CANARIES.ownerNoteTitle);

    expectNoValues(text, partialUnselectedDesignCanaries, "partial PDF export");
    expectNoValues(
      text,
      [
        CANARIES.selectedMetricName,
        CANARIES.selectedMetricDescription,
        CANARIES.selectedMetricCategory,
        CANARIES.selectedReadingNotes,
        CANARIES.ownerNoteIntro,
        CANARIES.ownerNoteTitle,
        CANARIES.ownerNoteBody,
        ...sourceCanaries,
      ],
      "partial PDF export",
    );
  });

  it("round-trips exported JSON into a new house and re-exports the same selected content", async () => {
    const exportedResponse = await callRoute(
      exportBookletJsonRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${draftId}/export/json`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: draftId } },
    );
    expect(exportedResponse.status).toBe(200);
    const exported = exportedResponse.json as ShareBooklet;

    const importedResponse = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      { body: exported },
    );
    expect(importedResponse.status).toBe(201);
    const imported = importedResponse.json as {
      property: { id: string; slug: string; name: string; notes: string | null };
      counts: Record<string, unknown>;
    };
    createdPropertyIds.push(imported.property.id);

    expect(imported.property.id).not.toBe(sourceProperty.id);
    expect(imported.property.slug).not.toBe(sourceProperty.slug);
    expect(imported.property.slug.startsWith(slugifyPropertyName(sourceName))).toBe(true);
    expect(imported.property.name).toBe(sourceName);
    expect(imported.property.notes).toContain(CANARIES.ownerNoteIntro);
    expect(imported.property.notes).toContain(CANARIES.ownerNoteTitle);
    expect(imported.property.notes).toContain(CANARIES.ownerNoteBody);
    expect(imported.property.notes).not.toContain(CANARIES.rawPropertyNotes);
    expect(imported.counts).toMatchObject({
      rooms: 1,
      roomChanges: 1,
      metrics: 1,
      metricReadings: 1,
      ownerNoteEntries: 1,
      ownerNotesImported: true,
    });

    const importedRooms = await db
      .select()
      .from(rooms)
      .where(eq(rooms.propertyId, imported.property.id));
    expect(importedRooms).toHaveLength(1);
    expect(importedRooms[0]).toMatchObject({
      name: CANARIES.selectedRoomName,
      roomType: "kitchen",
      notes: CANARIES.selectedRoomNotes,
      paintColor: CANARIES.selectedPaintColor,
      paintColorHex: CANARIES.selectedPaintColorHex,
      paintBrand: CANARIES.selectedPaintBrand,
      paintFinish: CANARIES.selectedPaintFinish,
      paintCode: CANARIES.selectedPaintCode,
    });
    expect(importedRooms[0]?.id).not.toBe(sourceRoomId);

    const importedChanges = await db
      .select()
      .from(roomChanges)
      .where(eq(roomChanges.propertyId, imported.property.id));
    expect(importedChanges).toHaveLength(1);
    expect(importedChanges[0]).toMatchObject({
      title: CANARIES.selectedChangeTitle,
      description: CANARIES.selectedChangeDescription,
      status: "planned",
    });

    const importedMetrics = await db
      .select()
      .from(metrics)
      .where(eq(metrics.propertyId, imported.property.id));
    expect(importedMetrics).toHaveLength(1);
    expect(importedMetrics[0]).toMatchObject({
      name: CANARIES.selectedMetricName,
      description: CANARIES.selectedMetricDescription,
      kind: "measurement",
      unit: "kWh",
      category: CANARIES.selectedMetricCategory,
      aggregation: "sum",
    });
    expect(importedMetrics[0]?.id).not.toBe(selectedMetricId);
    expect(Number(importedMetrics[0]?.targetValue)).toBe(900);

    const importedReadings = await db
      .select()
      .from(metricReadings)
      .where(eq(metricReadings.propertyId, imported.property.id));
    expect(importedReadings).toHaveLength(1);
    expect(importedReadings[0]).toMatchObject({
      recordedOn: "2026-10-01",
      notes: CANARIES.selectedReadingNotes,
    });
    expect(Number(importedReadings[0]?.value)).toBe(712.5);

    const importedRows = JSON.stringify({
      property: imported.property,
      rooms: importedRooms,
      changes: importedChanges,
      metrics: importedMetrics,
      readings: importedReadings,
    });
    expectNoValues(importedRows, sourceCanaries, "imported house");
    expect(importedRows).not.toContain(sourceProperty.id);
    expect(importedRows).not.toContain(otherProperty.id);

    // Re-importing creates another independent house instead of merging.
    const repeatedResponse = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      { body: exported },
    );
    expect(repeatedResponse.status).toBe(201);
    const repeated = repeatedResponse.json as {
      property: { id: string; slug: string };
      counts: Record<string, unknown>;
    };
    createdPropertyIds.push(repeated.property.id);
    expect(repeated.property.id).not.toBe(imported.property.id);
    expect(repeated.property.slug).not.toBe(imported.property.slug);
    expect(repeated.property.slug.startsWith(slugifyPropertyName(sourceName))).toBe(true);

    // A booklet built from the imported rows exports the same selected content.
    const reExportDraft = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${imported.property.id}/booklets`,
      adminToken,
      {
        body: {
          title: "Round-tripped booklet",
          roomIds: [importedRooms[0]!.id],
          roomDesignFields: [
            "notes",
            "paintColor",
            "paintColorHex",
            "paintBrand",
            "paintFinish",
            "paintCode",
            "changes",
          ],
          metricIds: [importedMetrics[0]!.id],
          includeOwnerNotes: true,
          ownerNotes: {
            intro: CANARIES.ownerNoteIntro,
            entries: [{ title: CANARIES.ownerNoteTitle, body: CANARIES.ownerNoteBody }],
          },
        },
        params: { propertyId: imported.property.id },
      },
    );
    expect(reExportDraft.status).toBe(201);
    const reDraftId = reExportDraft.json.draft.id as string;
    const reExportResponse = await callRoute(
      exportBookletJsonRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${imported.property.id}/booklets/${reDraftId}/export/json`,
      adminToken,
      { params: { propertyId: imported.property.id, bookletId: reDraftId } },
    );
    expect(reExportResponse.status).toBe(200);
    const reExported = reExportResponse.json as ShareBooklet;
    expect(validateJsonSchema(reExported), JSON.stringify(validateJsonSchema.errors)).toBe(true);
    expect(validateShareBooklet(reExported).ok).toBe(true);
    expect(findPrivateFieldPaths(reExported)).toEqual([]);
    expect(reExported.manifest.sourceProperty).toEqual(exported.manifest.sourceProperty);
    expect(reExported.rooms).toEqual(exported.rooms);
    expect(reExported.metrics).toEqual(exported.metrics);
    expect(reExported.ownerNotes).toEqual(exported.ownerNotes);
    expect(reExported.manifest.bookletId).not.toBe(exported.manifest.bookletId);
    expectNoValues(reExportResponse.text, sourceCanaries, "round-tripped JSON export");
  });

  it("rejects malformed, incompatible, private, and conflicting booklet imports with clear errors", async () => {
    const exportedResponse = await callRoute(
      exportBookletJsonRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${draftId}/export/json`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: draftId } },
    );
    expect(exportedResponse.status).toBe(200);
    const exported = exportedResponse.json as ShareBooklet;

    const before = await db
      .select({ id: properties.id })
      .from(properties)
      .where(eq(properties.name, sourceName));

    const malformed = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      { body: "{not json", rawBody: true },
    );
    expect(malformed.status).toBe(400);
    expect((malformed.json as ErrorBody).error.code).toBe("validation_error");
    expect((malformed.json as ErrorBody).error.message).toMatch(/valid JSON/i);

    const notAnObject = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      { body: ["not a booklet"] },
    );
    expect(notAnObject.status).toBe(400);
    expect((notAnObject.json as ErrorBody).error.message).toMatch(/couldn't be read/i);

    const oversized = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      {
        body: {},
        headers: { "content-length": String(26 * 1024 * 1024) },
      },
    );
    expect(oversized.status).toBe(400);
    expect((oversized.json as ErrorBody).error.issues?.file?.[0]).toMatch(/Maximum size/i);

    const future = clone(exported) as unknown as Record<string, unknown>;
    future.schemaVersion = 2;
    const futureResponse = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      { body: future },
    );
    expect(futureResponse.status).toBe(400);
    expect(
      (futureResponse.json as ErrorBody).error.issues?.schemaVersion?.[0],
    ).toContain("Expected schemaVersion 1");

    const wrongKind = clone(exported) as unknown as Record<string, unknown>;
    wrongKind.kind = "hearth.export-bundle";
    const wrongKindResponse = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      { body: wrongKind },
    );
    expect(wrongKindResponse.status).toBe(400);
    expect((wrongKindResponse.json as ErrorBody).error.issues?.kind?.[0]).toMatch(
      /share booklet/i,
    );

    const privateLeak = clone(exported) as unknown as {
      rooms: Array<Record<string, unknown>>;
    };
    privateLeak.rooms[0]!.createdBy = "user-private";
    const privateResponse = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      { body: privateLeak },
    );
    expect(privateResponse.status).toBe(400);
    expect(
      (privateResponse.json as ErrorBody).error.issues?.["$.rooms[0].createdBy"]?.[0],
    ).toContain("Private fields");

    const mismatch = clone(exported);
    mismatch.manifest.selection.roomCount = 9;
    const mismatchResponse = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      { body: mismatch },
    );
    expect(mismatchResponse.status).toBe(400);
    expect(
      (mismatchResponse.json as ErrorBody).error.issues?.["manifest.selection.roomCount"]?.[0],
    ).toContain("roomCount is 9");

    const duplicateRefs = clone(exported);
    duplicateRefs.rooms.push({ ...clone(duplicateRefs.rooms[0]!), name: "Kitchen copy" });
    duplicateRefs.manifest.selection.roomCount = 2;
    const duplicateResponse = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      { body: duplicateRefs },
    );
    expect(duplicateResponse.status).toBe(400);
    expect(duplicateResponse.text).toContain("Room references must be unique.");

    const notesMismatch = clone(exported) as Record<string, unknown>;
    delete notesMismatch.ownerNotes;
    const notesResponse = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      adminToken,
      { body: notesMismatch },
    );
    expect(notesResponse.status).toBe(400);
    expect(notesResponse.text).toContain("ownerNotes is required");

    const nonAdmin = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      editorToken,
      { body: exported, headers: { "x-forwarded-for": "203.0.113.20" } },
    );
    expect(nonAdmin.status).toBe(403);
    expect((nonAdmin.json as ErrorBody).error.code).toBe("forbidden");

    const anonymous = await callRoute(
      importBookletRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/booklets/import",
      null,
      { body: exported, headers: { "x-forwarded-for": "203.0.113.21" } },
    );
    expect(anonymous.status).toBe(401);

    const after = await db
      .select({ id: properties.id })
      .from(properties)
      .where(eq(properties.name, sourceName));
    expect(after).toHaveLength(before.length);
  });

  it("enforces authentication, property roles, and selection validation across booklet routes", async () => {
    const anonymousSource = await callRoute(
      getBookletSourceRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/source`,
      null,
      { params: { propertyId: sourceProperty.id } },
    );
    expect(anonymousSource.status).toBe(401);

    const anonymousCreate = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      null,
      { body: fullSelection(), params: { propertyId: sourceProperty.id } },
    );
    expect(anonymousCreate.status).toBe(401);

    const readTokenCreate = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      viewerToken,
      { body: fullSelection(), params: { propertyId: sourceProperty.id } },
    );
    expect(readTokenCreate.status).toBe(403);

    const readerEdits = await callRoute(
      updateBookletRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/properties/${sourceProperty.id}/booklets/${draftId}`,
      viewerToken,
      {
        body: { title: "Viewer cannot edit" },
        params: { propertyId: sourceProperty.id, bookletId: draftId },
      },
    );
    expect(readerEdits.status).toBe(403);

    const outsiderSource = await callRoute(
      getBookletSourceRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/source`,
      outsiderToken,
      { params: { propertyId: sourceProperty.id } },
    );
    expect(outsiderSource.status).toBe(403);

    const outsiderExport = await callRoute(
      exportBookletJsonRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${draftId}/export/json`,
      outsiderToken,
      { params: { propertyId: sourceProperty.id, bookletId: draftId } },
    );
    expect(outsiderExport.status).toBe(403);

    const outsiderPdf = await callRoute(
      exportBookletPdfRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${draftId}/export/pdf`,
      outsiderToken,
      { params: { propertyId: sourceProperty.id, bookletId: draftId } },
    );
    expect(outsiderPdf.status).toBe(403);

    const anonymousExport = await callRoute(
      exportBookletJsonRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${draftId}/export/json`,
      null,
      { params: { propertyId: sourceProperty.id, bookletId: draftId } },
    );
    expect(anonymousExport.status).toBe(401);

    const wrongProperty = await callRoute(
      exportBookletJsonRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${otherProperty.id}/booklets/${draftId}/export/json`,
      adminToken,
      { params: { propertyId: otherProperty.id, bookletId: draftId } },
    );
    expect(wrongProperty.status).toBe(404);

    const missingBooklet = await callRoute(
      exportBookletJsonRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${randomUUID()}/export/json`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: randomUUID() } },
    );
    expect(missingBooklet.status).toBe(404);

    const badId = await callRoute(
      exportBookletPdfRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/not-a-booklet/export/pdf`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: "not-a-booklet" } },
    );
    expect(badId.status).toBe(404);

    const crossPropertyRoom = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      editorToken,
      {
        body: {
          title: "Cross-property room",
          roomIds: [otherRoomId],
          roomDesignFields: [],
          metricIds: [],
          includeOwnerNotes: false,
        },
        params: { propertyId: sourceProperty.id },
      },
    );
    expect(crossPropertyRoom.status).toBe(400);

    const archivedRoom = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      editorToken,
      {
        body: {
          title: "Archived room",
          roomIds: [archivedRoomId],
          roomDesignFields: [],
          metricIds: [],
          includeOwnerNotes: false,
        },
        params: { propertyId: sourceProperty.id },
      },
    );
    expect(archivedRoom.status).toBe(400);

    const crossPropertyMetric = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      editorToken,
      {
        body: {
          title: "Cross-property metric",
          roomIds: [],
          roomDesignFields: [],
          metricIds: [otherMetricId],
          includeOwnerNotes: false,
        },
        params: { propertyId: sourceProperty.id },
      },
    );
    expect(crossPropertyMetric.status).toBe(400);

    const designWithoutRooms = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      editorToken,
      {
        body: {
          title: "Design fields without rooms",
          roomIds: [],
          roomDesignFields: ["paintColor"],
          metricIds: [],
          includeOwnerNotes: false,
        },
        params: { propertyId: sourceProperty.id },
      },
    );
    expect(designWithoutRooms.status).toBe(400);

    const duplicateRooms = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      editorToken,
      {
        body: {
          title: "Duplicate room",
          roomIds: [sourceRoomId, sourceRoomId],
          roomDesignFields: [],
          metricIds: [],
          includeOwnerNotes: false,
        },
        params: { propertyId: sourceProperty.id },
      },
    );
    expect(duplicateRooms.status).toBe(400);

    const emptyDraft = await callRoute(
      createBookletRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/properties/${sourceProperty.id}/booklets`,
      editorToken,
      {
        body: {
          title: "Empty draft",
          roomIds: [],
          roomDesignFields: [],
          metricIds: [],
          includeOwnerNotes: false,
        },
        params: { propertyId: sourceProperty.id },
      },
    );
    expect(emptyDraft.status).toBe(201);
    const emptyDraftId = emptyDraft.json.draft.id as string;

    const emptyPreview = await callRoute(
      previewBookletDraftRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${emptyDraftId}/preview`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: emptyDraftId } },
    );
    expect(emptyPreview.status).toBe(200);
    expect(emptyPreview.json.preview.ok).toBe(false);
    expect(
      Object.values(emptyPreview.json.preview.issues as Record<string, string[]>)
        .flat()
        .join(" "),
    ).toMatch(/at least one room|owner notes/i);

    const emptyJson = await callRoute(
      exportBookletJsonRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${emptyDraftId}/export/json`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: emptyDraftId } },
    );
    expect(emptyJson.status).toBe(400);
    expect((emptyJson.json as ErrorBody).error.code).toBe("validation_error");
    expect((emptyJson.json as ErrorBody).error.message).toMatch(/at least one/i);

    const emptyPdf = await callRoute(
      exportBookletPdfRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/properties/${sourceProperty.id}/booklets/${emptyDraftId}/export/pdf`,
      viewerToken,
      { params: { propertyId: sourceProperty.id, bookletId: emptyDraftId } },
    );
    expect(emptyPdf.status).toBe(400);
  });

  it("records redacted audit events for booklet actions", async () => {
    const rows = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, draftId));
    const actions = rows.map((row) => row.action);
    expect(actions).toContain("share_booklet.create");
    expect(actions).toContain("share_booklet.export");
    expect(actions).toContain("share_booklet.import");

    const exportRows = rows.filter((row) => row.action === "share_booklet.export");
    const formats = exportRows
      .map((row) => (row.diff as { format?: string } | null)?.format)
      .filter(Boolean)
      .sort();
    expect(formats).toContain("json");
    expect(formats).toContain("pdf");
    expect(new Set(formats)).toEqual(new Set(["json", "pdf"]));

    for (const row of rows) {
      const diff = JSON.stringify(row.diff);
      expectNoValues(diff, [CANARIES.ownerNoteIntro, CANARIES.rawPropertyNotes], "audit diff");
      expect(diff).not.toContain(CANARIES.selectedRoomNotes);
      expect(diff).not.toContain(CANARIES.selectedMetricDescription);
    }
  });
});
