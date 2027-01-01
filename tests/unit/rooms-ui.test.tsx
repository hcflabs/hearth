import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { RoomCard } from "@/components/rooms/room-catalog";
import { RoomPaintAndNotes } from "@/components/rooms/room-detail";
import type { RoomCatalogCard } from "@/lib/rooms-ui/api";
import {
  paintSummary,
  roomMediaSrc,
  roomStatusBadgeVariant,
  roomStatusLabel,
  roomTypeLabel,
  ROOM_STATUS_OPTIONS,
  ROOM_TYPE_OPTIONS,
} from "@/lib/rooms-ui/format";
import type { RoomDetail } from "@/lib/rooms-ui/types";
import {
  designEntryFormSchema,
  emptyToNull,
  normalizeRoomHex,
  parseIssues,
  projectLinkFormSchema,
  roomFormSchema,
} from "@/lib/rooms-ui/validation";
import { _resetDemoRoomsForTests, handleRoomsApi } from "@/demo/rooms";
import { DEMO_PROPERTIES, DEMO_ROOM_IDS } from "@/demo/constants";

const P1 = DEMO_PROPERTIES[0].id;
const P2 = DEMO_PROPERTIES[1].id;
const ROOM_STUDIO = DEMO_ROOM_IDS["willow-creek"]![0]!;
const ROOM_LIVING = DEMO_ROOM_IDS["willow-creek"]![1]!;
const BASEMENT_PROJECT = "50000000-0000-4000-8000-000000000001";
const WINTERIZE_PROJECT = "50000000-0000-4000-8000-000000000002";

type Json = Record<string, unknown>;

function api(method: string, path: string, search = "", body: Json = {}) {
  return handleRoomsApi(method, path, search, body);
}

async function jsonOf<T>(response: Response | null, status = 200): Promise<T> {
  expect(response).not.toBeNull();
  expect(response!.status).toBe(status);
  return (await response!.json()) as T;
}

beforeEach(() => {
  _resetDemoRoomsForTests();
});

describe("room catalog copy helpers", () => {
  it("labels every room type and design-entry status", () => {
    expect(ROOM_TYPE_OPTIONS).toHaveLength(13);
    expect(roomTypeLabel("living_room")).toBe("Living room");
    expect(roomTypeLabel("basement")).toBe("Basement");
    expect(roomTypeLabel("mystery")).toBe("Other");
    expect(ROOM_STATUS_OPTIONS.map((option) => option.label)).toEqual([
      "Dreaming",
      "Planned",
      "In progress",
      "Done",
    ]);
    expect(roomStatusLabel("in_progress")).toBe("In progress");
    expect(roomStatusBadgeVariant("dreaming")).toBe("secondary");
    expect(roomStatusBadgeVariant("planned")).toBe("info");
    expect(roomStatusBadgeVariant("in_progress")).toBe("warning");
    expect(roomStatusBadgeVariant("done")).toBe("success");
  });

  it("summarizes paint fields without inventing values", () => {
    expect(paintSummary({ paintColor: "Sage olive", paintColorHex: "#A7B39A" })).toBe(
      "Sage olive",
    );
    expect(
      paintSummary({
        paintColor: "Sage olive",
        paintBrand: "Benjamin Moore",
        paintFinish: "Satin",
        paintCode: "2147-50",
      }),
    ).toBe("Sage olive · Benjamin Moore · Satin finish · Code 2147-50");
    expect(paintSummary({})).toBeNull();
  });

  it("leaves media URLs untouched outside the static demo", () => {
    expect(roomMediaSrc("/api/v1/rooms/r/media/m/content")).toBe(
      "/api/v1/rooms/r/media/m/content",
    );
    expect(roomMediaSrc(null)).toBeNull();
  });
});

describe("room form validation", () => {
  it("accepts a complete room payload and rejects bad names or hex values", () => {
    const good = parseIssues(roomFormSchema, {
      name: "Living room",
      roomType: "living_room",
      notes: emptyToNull("  "),
      paintColor: "Sage olive",
      paintColorHex: normalizeRoomHex("#a7b39a"),
      paintBrand: null,
      paintFinish: null,
      paintCode: null,
    });
    expect(good.issues).toEqual({});
    expect(good.data?.paintColorHex).toBe("#A7B39A");
    expect(good.data?.notes).toBeNull();

    const bad = parseIssues(roomFormSchema, {
      name: "  ",
      roomType: "living_room",
      notes: null,
      paintColor: null,
      paintColorHex: "sage",
      paintBrand: null,
      paintFinish: null,
      paintCode: null,
    });
    expect(bad.data).toBeUndefined();
    expect(bad.issues.name?.[0]).toBe("Give this room a name.");
    expect(bad.issues.paintColorHex?.[0]).toContain("six-digit hex");
  });

  it("requires a title on design entries", () => {
    const missing = designEntryFormSchema.safeParse({
      title: "   ",
      description: null,
      status: "dreaming",
      projectId: null,
    });
    expect(missing.success).toBe(false);
    const ok = designEntryFormSchema.safeParse({
      title: "Paint the trim",
      description: "Match the walls",
      status: "planned",
      projectId: null,
    });
    expect(ok.success).toBe(true);
  });

  it("validates internal versus external project links", () => {
    expect(
      projectLinkFormSchema.safeParse({
        mode: "internal",
        projectId: "not-a-uuid",
        url: "",
        title: "",
      }).success,
    ).toBe(false);
    expect(
      projectLinkFormSchema.safeParse({
        mode: "internal",
        projectId: BASEMENT_PROJECT,
        url: "",
        title: "",
      }).success,
    ).toBe(true);
    expect(
      projectLinkFormSchema.safeParse({
        mode: "external",
        projectId: "",
        url: "ftp://example.com/x",
        title: "",
      }).success,
    ).toBe(false);
    expect(
      projectLinkFormSchema.safeParse({
        mode: "external",
        projectId: "",
        url: "https://example.com/linen-curtains",
        title: "Linen curtains",
      }).success,
    ).toBe(true);
  });
});

describe("catalog card rendering", () => {
  const baseCard: RoomCatalogCard = {
    id: ROOM_LIVING,
    propertyId: P1,
    name: "Living room",
    roomType: "living_room",
    notes: "South-facing windows",
    paintColor: "Sage olive",
    paintColorHex: "#A7B39A",
    paintBrand: "Benjamin Moore",
    paintFinish: "Satin",
    paintCode: "2147-50",
    sortOrder: 1,
    createdBy: null,
    updatedBy: null,
    createdAt: "2026-12-20T15:00:00.000Z",
    updatedAt: "2026-12-27T15:00:00.000Z",
    archivedAt: null,
    coverUrl: "/api/v1/rooms/r/media/m/thumbnail",
    counts: { entries: 2, inspiration: 1, other: 0, links: 1 },
  };

  it("renders room name, type, paint, counts, and detail link", () => {
    const html = renderToStaticMarkup(
      createElement(RoomCard, { room: baseCard, propertySlug: "willow-creek" }),
    );
    expect(html).toContain("Living room");
    expect(html).toContain("Sage olive");
    expect(html).toContain("/p/willow-creek/rooms/");
    expect(html).toContain("1 inspiration");
    expect(html).toContain("2 ideas");
    expect(html).toContain("1 link");
    expect(html).toContain('src="/api/v1/rooms/r/media/m/thumbnail"');
  });

  it("renders a calm placeholder when a room has no photo", () => {
    const html = renderToStaticMarkup(
      createElement(RoomCard, {
        room: { ...baseCard, coverUrl: null, counts: { entries: 0, inspiration: 0, other: 0, links: 0 } },
        propertySlug: "willow-creek",
      }),
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("Living room");
  });
});

describe("room detail fields", () => {
  const baseDetail: RoomDetail = {
    id: ROOM_STUDIO,
    propertyId: P1,
    name: "Basement studio",
    roomType: "basement",
    notes: "Unfinished ceiling stays exposed",
    paintColor: "Warm putty",
    paintColorHex: "#C9B8A4",
    paintBrand: "Benjamin Moore",
    paintFinish: "Eggshell",
    paintCode: "1010-30",
    sortOrder: 0,
    createdBy: null,
    updatedBy: null,
    createdAt: "2026-12-20T15:00:00.000Z",
    updatedAt: "2026-12-27T15:00:00.000Z",
    archivedAt: null,
    designEntries: [],
    inspirationPhotos: [],
    otherPhotos: [],
    projectLinks: [],
  };

  it("shows paint details and notes in the detail view", () => {
    const html = renderToStaticMarkup(createElement(RoomPaintAndNotes, { room: baseDetail }));
    expect(html).toContain("Paint, finishes &amp; notes");
    expect(html).toContain("Warm putty");
    expect(html).toContain("#C9B8A4");
    expect(html).toContain("Benjamin Moore");
    expect(html).toContain("Eggshell");
    expect(html).toContain("1010-30");
    expect(html).toContain("Unfinished ceiling stays exposed");
    expect(html).toContain("background-color:#C9B8A4");
  });

  it("says when paint and notes have not been recorded yet", () => {
    const html = renderToStaticMarkup(
      createElement(RoomPaintAndNotes, {
        room: {
          ...baseDetail,
          notes: null,
          paintColor: null,
          paintColorHex: null,
          paintBrand: null,
          paintFinish: null,
          paintCode: null,
        },
      }),
    );
    expect(html).toContain("Nothing recorded yet");
    expect(html).not.toContain("Not recorded");
  });
});

describe("demo room catalog API", () => {
  it("lists rooms per house with search and room type filters", async () => {
    const listed = await jsonOf<{ rooms: Array<{ id: string; name: string }> }>(
      api("GET", `/api/v1/properties/${P1}/rooms`),
    );
    expect(listed.rooms.map((room) => room.name)).toEqual(["Basement studio", "Living room"]);

    const searched = await jsonOf<{ rooms: Array<{ id: string }> }>(
      api("GET", `/api/v1/properties/${P1}/rooms`, "?search=sage"),
    );
    expect(searched.rooms.map((room) => room.id)).toEqual([ROOM_LIVING]);

    const typed = await jsonOf<{ rooms: Array<{ id: string }> }>(
      api("GET", `/api/v1/properties/${P1}/rooms`, "?roomType=basement"),
    );
    expect(typed.rooms.map((room) => room.id)).toEqual([ROOM_STUDIO]);

    const cabin = await jsonOf<{ rooms: Array<{ name: string }> }>(
      api("GET", `/api/v1/properties/${P2}/rooms`),
    );
    expect(cabin.rooms.map((room) => room.name)).toEqual(["Loft bedroom"]);
  });

  it("returns a full room detail composed of every requested field", async () => {
    const body = await jsonOf<{ room: RoomDetail }>(
      api("GET", `/api/v1/rooms/${ROOM_STUDIO}`),
    );
    expect(body.room.name).toBe("Basement studio");
    expect(body.room.paintColor).toBe("Warm putty");
    expect(body.room.paintColorHex).toBe("#C9B8A4");
    expect(body.room.paintBrand).toBe("Benjamin Moore");
    expect(body.room.paintFinish).toBe("Eggshell");
    expect(body.room.paintCode).toBe("1010-30");
    expect(body.room.notes).toContain("Unfinished ceiling");
    expect(body.room.inspirationPhotos).toHaveLength(1);
    expect(body.room.inspirationPhotos[0]?.caption).toBe("Sunlit studio corner");
    expect(body.room.otherPhotos).toHaveLength(1);
    expect(body.room.designEntries.map((entry) => entry.status)).toEqual(["planned", "dreaming"]);
    expect(body.room.projectLinks).toHaveLength(1);
    expect(body.room.projectLinks[0]).toMatchObject({
      kind: "internal",
      projectId: BASEMENT_PROJECT,
      title: "Basement refinish",
    });
  });

  it("creates, edits, and archives a room through the API", async () => {
    const created = await jsonOf<{ room: { id: string; name: string; paintColorHex: string } }>(
      api("POST", `/api/v1/properties/${P1}/rooms`, "", {
        name: "Hallway nook",
        roomType: "hallway",
        paintColor: "Clay",
        paintColorHex: "#b06a4a",
      }),
      201,
    );
    expect(created.room.name).toBe("Hallway nook");
    expect(created.room.paintColorHex).toBe("#B06A4A");

    const updated = await jsonOf<{ room: { name: string; notes: string } }>(
      api("PATCH", `/api/v1/rooms/${created.room.id}`, "", {
        name: "Hallway bench nook",
        notes: "Add a bench and hooks.",
      }),
    );
    expect(updated.room.name).toBe("Hallway bench nook");
    expect(updated.room.notes).toBe("Add a bench and hooks.");

    await jsonOf<{ ok: boolean }>(api("DELETE", `/api/v1/rooms/${created.room.id}`));
    const listed = await jsonOf<{ rooms: Array<{ id: string }> }>(
      api("GET", `/api/v1/properties/${P1}/rooms`),
    );
    expect(listed.rooms.map((room) => room.id)).not.toContain(created.room.id);
  });

  it("validates room payloads", async () => {
    const missingName = await jsonOf<{ error: { message: string; issues: Record<string, string[]> } }>(
      api("POST", `/api/v1/properties/${P1}/rooms`, "", { name: "  " }),
      400,
    );
    expect(missingName.error.issues.name?.[0]).toBe("Give this room a name.");

    const badHex = await jsonOf<{ error: { issues: Record<string, string[]> } }>(
      api("POST", `/api/v1/properties/${P1}/rooms`, "", {
        name: "Kitchen",
        paintColorHex: "zzz",
      }),
      400,
    );
    expect(badHex.error.issues.paintColorHex?.[0]).toContain("six-digit hex");
  });

  it("persists design entries and their status changes", async () => {
    const created = await jsonOf<{ designEntry: { id: string; status: string } }>(
      api("POST", `/api/v1/rooms/${ROOM_STUDIO}/design-entries`, "", {
        title: "Build a window seat",
        description: "Under the stair landing.",
        status: "dreaming",
      }),
      201,
    );
    expect(created.designEntry.status).toBe("dreaming");

    const updated = await jsonOf<{ designEntry: { status: string; title: string } }>(
      api("PATCH", `/api/v1/design-entries/${created.designEntry.id}`, "", {
        status: "in_progress",
        title: "Build a window seat with storage",
      }),
    );
    expect(updated.designEntry.status).toBe("in_progress");

    await jsonOf<{ ok: boolean }>(api("DELETE", `/api/v1/design-entries/${created.designEntry.id}`));
    const detail = await jsonOf<{ room: RoomDetail }>(api("GET", `/api/v1/rooms/${ROOM_STUDIO}`));
    expect(detail.room.designEntries.map((entry) => entry.id)).not.toContain(
      created.designEntry.id,
    );
  });

  it("uploads photos, edits captions, and removes them", async () => {
    const uploaded = await jsonOf<{ media: { id: string; category: string; caption: string | null } }>(
      api("POST", `/api/v1/rooms/${ROOM_STUDIO}/media`, "", {
        file: { name: "sketch.png", type: "image/png", size: 1024 },
        category: "inspiration",
        caption: "Chalk sketch",
      }),
      201,
    );
    expect(uploaded.media.category).toBe("inspiration");
    expect(uploaded.media.caption).toBe("Chalk sketch");

    const recaptioned = await jsonOf<{ media: { caption: string | null } }>(
      api("PATCH", `/api/v1/rooms/${ROOM_STUDIO}/media/${uploaded.media.id}`, "", {
        caption: "Updated caption",
      }),
    );
    expect(recaptioned.media.caption).toBe("Updated caption");

    await jsonOf<{ ok: boolean }>(
      api("DELETE", `/api/v1/rooms/${ROOM_STUDIO}/media/${uploaded.media.id}`),
    );
    const detail = await jsonOf<{ room: RoomDetail }>(api("GET", `/api/v1/rooms/${ROOM_STUDIO}`));
    expect(detail.room.inspirationPhotos.map((photo) => photo.id)).not.toContain(uploaded.media.id);
  });

  it("rejects non-image uploads and bad captions", async () => {
    const wrongType = await jsonOf<{ error: { issues: Record<string, string[]> } }>(
      api("POST", `/api/v1/rooms/${ROOM_STUDIO}/media`, "", {
        file: { name: "notes.pdf", type: "application/pdf", size: 2048 },
        category: "other",
      }),
      400,
    );
    expect(wrongType.error.issues.file?.[0]).toContain("JPG, PNG, WebP, or GIF");

    const badCategory = await jsonOf<{ error: { issues: Record<string, string[]> } }>(
      api("POST", `/api/v1/rooms/${ROOM_STUDIO}/media`, "", {
        file: { name: "photo.png", type: "image/png", size: 2048 },
        category: "misc",
      }),
      400,
    );
    expect(badCategory.error.issues.category?.[0]).toBe("Choose inspiration or other.");
  });

  it("attaches and removes internal and external project links", async () => {
    const external = await jsonOf<{ projectLink: { id: string; kind: string; url: string } }>(
      api("POST", `/api/v1/rooms/${ROOM_LIVING}/projects`, "", {
        url: "https://example.com/rugs",
        title: "Wool rug ideas",
      }),
      201,
    );
    expect(external.projectLink.kind).toBe("external");
    expect(external.projectLink.url).toBe("https://example.com/rugs");

    const duplicate = await jsonOf<{ error: { code: string } }>(
      api("POST", `/api/v1/rooms/${ROOM_LIVING}/projects`, "", {
        url: "https://example.com/rugs",
      }),
      409,
    );
    expect(duplicate.error.code).toBe("conflict");

    const invalid = await jsonOf<{ error: { issues: Record<string, string[]> } }>(
      api("POST", `/api/v1/rooms/${ROOM_LIVING}/projects`, "", {
        url: "javascript:alert(1)",
      }),
      400,
    );
    expect(invalid.error.issues.url?.[0]).toContain("http:// or https://");

    const internal = await jsonOf<{ projectLink: { id: string; kind: string; title: string } }>(
      api("POST", `/api/v1/rooms/${ROOM_LIVING}/projects`, "", {
        projectId: BASEMENT_PROJECT,
      }),
      201,
    );
    expect(internal.projectLink.kind).toBe("internal");
    expect(internal.projectLink.title).toBe("Basement refinish");

    const crossProperty = await jsonOf<{ error: { issues: Record<string, string[]> } }>(
      api("POST", `/api/v1/rooms/${ROOM_LIVING}/projects`, "", {
        projectId: WINTERIZE_PROJECT,
      }),
      400,
    );
    expect(crossProperty.error.issues.projectId?.[0]).toContain("isn't available at this home");

    await jsonOf<{ ok: boolean }>(
      api("DELETE", `/api/v1/rooms/${ROOM_LIVING}/projects/${external.projectLink.id}`),
    );
    await jsonOf<{ ok: boolean }>(
      api("DELETE", `/api/v1/rooms/${ROOM_LIVING}/projects/${internal.projectLink.id}`),
    );
    const detail = await jsonOf<{ room: RoomDetail }>(api("GET", `/api/v1/rooms/${ROOM_LIVING}`));
    expect(detail.room.projectLinks.map((link) => link.id)).not.toContain(
      external.projectLink.id,
    );
    expect(detail.room.projectLinks.map((link) => link.id)).not.toContain(
      internal.projectLink.id,
    );
  });

  it("groups selectable rooms by accessible house for inventory", async () => {
    const body = await jsonOf<{
      houses: Array<{ propertyId: string; propertyName: string; rooms: Array<{ name: string }> }>;
      total: number;
    }>(api("GET", "/api/v1/rooms/selectable"));
    expect(body.total).toBe(3);
    expect(body.houses.map((house) => house.propertyName)).toEqual([
      DEMO_PROPERTIES[0].name,
      DEMO_PROPERTIES[1].name,
    ]);
    expect(body.houses[0]?.rooms.map((room) => room.name)).toEqual([
      "Basement studio",
      "Living room",
    ]);

    const scoped = await jsonOf<{ houses: Array<{ propertyId: string; rooms: unknown[] }>; total: number }>(
      api("GET", "/api/v1/rooms/selectable", `?propertyId=${P2}`),
    );
    expect(scoped.total).toBe(1);
    expect(scoped.houses).toHaveLength(1);
    expect(scoped.houses[0]?.propertyId).toBe(P2);
  });
});
