import { DEMO_ADMIN, DEMO_PROPERTIES, DEMO_PROJECT_IDS, DEMO_ROOM_IDS } from "@/demo/constants";
import type {
  DesignEntry,
  RoomChangeStatus,
  RoomDetail,
  RoomMediaCategory,
  RoomMediaView,
  RoomProjectLinkView,
  RoomSummary,
  RoomType,
} from "@/lib/rooms-ui/types";

/**
 * Browser-side room catalog fixtures for the static demo build. Shapes mirror
 * the catalog API exactly; state lives in memory and resets on reload.
 */

type Json = Record<string, unknown>;

const ROOM_TYPES: RoomType[] = [
  "living_room",
  "bedroom",
  "kitchen",
  "dining_room",
  "bathroom",
  "office",
  "hallway",
  "laundry",
  "garage",
  "basement",
  "attic",
  "outdoor",
  "other",
];
const CHANGE_STATUSES: RoomChangeStatus[] = ["dreaming", "planned", "in_progress", "done"];
const MEDIA_CATEGORIES: RoomMediaCategory[] = ["inspiration", "other"];
const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

const PROJECT_NAMES: Record<string, { name: string; status: string }> = {
  [DEMO_PROJECT_IDS["willow-creek"]![0]!]: { name: "Basement refinish", status: "active" },
  [DEMO_PROJECT_IDS["blue-pine"]![0]!]: { name: "Winterize the cabin", status: "planned" },
};

/** Returns the project when it belongs to the house, otherwise null. */
function projectInProperty(propertyId: string, projectId: string): { name: string; status: string } | null {
  const owner =
    projectId === DEMO_PROJECT_IDS["willow-creek"]![0]!
      ? DEMO_PROPERTIES[0].id
      : projectId === DEMO_PROJECT_IDS["blue-pine"]![0]!
        ? DEMO_PROPERTIES[1].id
        : null;
  if (owner !== propertyId) return null;
  return PROJECT_NAMES[projectId] ?? null;
}

interface DemoRoomStore {
  rooms: RoomSummary[];
  entries: DesignEntry[];
  media: RoomMediaView[];
  links: RoomProjectLinkView[];
}

const ROOM_1 = DEMO_ROOM_IDS["willow-creek"]![0]!;
const ROOM_2 = DEMO_ROOM_IDS["willow-creek"]![1]!;
const ROOM_3 = DEMO_ROOM_IDS["blue-pine"]![0]!;
const BASEMENT_PROJECT = DEMO_PROJECT_IDS["willow-creek"]![0]!;
const WINTERIZE_PROJECT = DEMO_PROJECT_IDS["blue-pine"]![0]!;
const NOW = "2026-12-28T15:00:00.000Z";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "x-request-id": "demo-request" },
  });
}

function badRequest(message: string, issues: Record<string, string[]> = {}, status = 400): Response {
  return json(
    { error: { code: status === 409 ? "conflict" : "validation_error", message, issues, details: issues } },
    status,
  );
}

function notFound(message: string): Response {
  return json({ error: { code: "not_found", message } }, 404);
}

function mediaUrl(roomId: string, mediaId: string, suffix: "content" | "thumbnail"): string {
  return `/api/v1/rooms/${roomId}/media/${mediaId}/${suffix}`;
}

function makeRoom(
  id: string,
  propertyId: string,
  input: Partial<RoomSummary> & Pick<RoomSummary, "name" | "roomType">,
): RoomSummary {
  return {
    id,
    propertyId,
    name: input.name,
    roomType: input.roomType,
    notes: input.notes ?? null,
    paintColor: input.paintColor ?? null,
    paintColorHex: input.paintColorHex ?? null,
    paintBrand: input.paintBrand ?? null,
    paintFinish: input.paintFinish ?? null,
    paintCode: input.paintCode ?? null,
    sortOrder: input.sortOrder ?? 0,
    createdBy: DEMO_ADMIN.id,
    updatedBy: DEMO_ADMIN.id,
    createdAt: input.createdAt ?? NOW,
    updatedAt: input.updatedAt ?? NOW,
    archivedAt: null,
  };
}

function makeMedia(
  id: string,
  roomId: string,
  category: RoomMediaCategory,
  filename: string,
  caption: string | null,
): RoomMediaView {
  return {
    id,
    roomId,
    category,
    filename,
    caption,
    mimeType: "image/svg+xml",
    sizeBytes: 2048,
    sortOrder: 0,
    createdAt: NOW,
    updatedAt: NOW,
    hasThumbnail: true,
    contentUrl: mediaUrl(roomId, id, "content"),
    thumbnailUrl: mediaUrl(roomId, id, "thumbnail"),
  };
}

function seedStore(): DemoRoomStore {
  const p1 = DEMO_PROPERTIES[0].id;
  const p2 = DEMO_PROPERTIES[1].id;
  const rooms: RoomSummary[] = [
    makeRoom(ROOM_1, p1, {
      name: "Basement studio",
      roomType: "basement",
      notes: "Unfinished ceiling stays exposed — paint it a warm dark tone so the room feels cozy.",
      paintColor: "Warm putty",
      paintColorHex: "#C9B8A4",
      paintBrand: "Benjamin Moore",
      paintFinish: "Eggshell",
      paintCode: "1010-30",
    }),
    makeRoom(ROOM_2, p1, {
      name: "Living room",
      roomType: "living_room",
      notes: "South-facing windows flood the room in the afternoon. Keep the palette calm and natural.",
      paintColor: "Sage olive",
      paintColorHex: "#A7B39A",
      paintBrand: "Benjamin Moore",
      paintFinish: "Satin",
      paintCode: "2147-50",
      sortOrder: 1,
    }),
    makeRoom(ROOM_3, p2, {
      name: "Loft bedroom",
      roomType: "bedroom",
      notes: "Cooler tones work with the skylight; a wool rug would soften the stair landing.",
      paintColor: "Alpine mist",
      paintColorHex: "#D7DEE1",
      paintBrand: "Sherwin-Williams",
      paintFinish: "Matte",
      paintCode: "SW 6219",
    }),
  ];

  const media: RoomMediaView[] = [
    makeMedia("41000000-0000-4000-8000-000000000001", ROOM_1, "inspiration", "studio-corner.svg", "Sunlit studio corner"),
    makeMedia("41000000-0000-4000-8000-000000000002", ROOM_1, "other", "cinderblock.svg", "Cinderblock wall before framing"),
    makeMedia("41000000-0000-4000-8000-000000000003", ROOM_2, "inspiration", "reading-nook.svg", "Reading nook by the window"),
    makeMedia("41000000-0000-4000-8000-000000000004", ROOM_3, "other", "skylight.svg", "Loft skylight"),
  ];

  const entries: DesignEntry[] = [
    {
      id: "42000000-0000-4000-8000-000000000001",
      propertyId: p1,
      roomId: ROOM_1,
      title: "Paint the stairwell trim",
      description: "Match the trim to the walls so the stair feels quieter.",
      status: "planned",
      projectId: BASEMENT_PROJECT,
      createdBy: DEMO_ADMIN.id,
      updatedBy: DEMO_ADMIN.id,
      createdAt: NOW,
      updatedAt: NOW,
      archivedAt: null,
    },
    {
      id: "42000000-0000-4000-8000-000000000002",
      propertyId: p1,
      roomId: ROOM_1,
      title: "Add a drying rack",
      description: "Something wall-mounted that folds away when it isn't in use.",
      status: "dreaming",
      projectId: null,
      createdBy: DEMO_ADMIN.id,
      updatedBy: DEMO_ADMIN.id,
      createdAt: NOW,
      updatedAt: NOW,
      archivedAt: null,
    },
    {
      id: "42000000-0000-4000-8000-000000000003",
      propertyId: p2,
      roomId: ROOM_3,
      title: "Layered bedding for winter",
      description: "Heavy linen duvet with a wool throw at the foot of the bed.",
      status: "in_progress",
      projectId: null,
      createdBy: DEMO_ADMIN.id,
      updatedBy: DEMO_ADMIN.id,
      createdAt: NOW,
      updatedAt: NOW,
      archivedAt: null,
    },
  ];

  const links: RoomProjectLinkView[] = [
    {
      id: "43000000-0000-4000-8000-000000000001",
      roomId: ROOM_1,
      kind: "internal",
      projectId: BASEMENT_PROJECT,
      projectName: "Basement refinish",
      projectStatus: "active",
      url: null,
      title: "Basement refinish",
      createdAt: NOW,
    },
    {
      id: "43000000-0000-4000-8000-000000000002",
      roomId: ROOM_2,
      kind: "external",
      projectId: null,
      projectName: null,
      projectStatus: null,
      url: "https://example.com/linen-curtains",
      title: "Linen curtain ideas",
      createdAt: NOW,
    },
    {
      id: "43000000-0000-4000-8000-000000000003",
      roomId: ROOM_3,
      kind: "internal",
      projectId: WINTERIZE_PROJECT,
      projectName: "Winterize the cabin",
      projectStatus: "planned",
      url: null,
      title: "Winterize the cabin",
      createdAt: NOW,
    },
  ];

  return { rooms, entries, media, links };
}

let store: DemoRoomStore | null = null;

function getStore(): DemoRoomStore {
  if (!store) store = seedStore();
  return store;
}

export function _resetDemoRoomsForTests(): void {
  store = null;
}

function newId(prefix: string): string {
  const suffix = Math.random().toString(16).slice(2, 14).padEnd(12, "0");
  return `${prefix}-0000-4000-8000-${suffix}`;
}

function cleanOptional(value: unknown, max: number): string | null | false {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length > max) return false;
  return trimmed ? trimmed : null;
}

function readRoomFields(body: Json, partial: boolean) {
  const issues: Record<string, string[]> = {};
  const updates: Partial<RoomSummary> = {};

  if (body.name !== undefined || !partial) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) issues.name = ["Give this room a name."];
    else if (name.length > 120) issues.name = ["That room name is a little too long."];
    else updates.name = name;
  }
  if (body.roomType !== undefined) {
    if (typeof body.roomType !== "string" || !ROOM_TYPES.includes(body.roomType as RoomType)) {
      issues.roomType = ["Choose one of the supported room types."];
    } else {
      updates.roomType = body.roomType as RoomType;
    }
  } else if (!partial) {
    updates.roomType = "other";
  }

  const optionalFields: Array<[keyof RoomSummary, number]> = [
    ["notes", 5000],
    ["paintColor", 120],
    ["paintBrand", 120],
    ["paintFinish", 120],
    ["paintCode", 64],
  ];
  for (const [field, max] of optionalFields) {
    if (body[field] === undefined) continue;
    const cleaned = cleanOptional(body[field], max);
    if (cleaned === false) issues[field] = [`Keep it under ${max} characters.`];
    else (updates as Record<string, unknown>)[field] = cleaned;
  }

  if (body.paintColorHex !== undefined) {
    const cleaned = cleanOptional(body.paintColorHex, 7);
    if (cleaned === false) {
      issues.paintColorHex = ["Use a six-digit hex colour like #A7B39A."];
    } else if (cleaned !== null && !HEX_PATTERN.test(cleaned)) {
      issues.paintColorHex = ["Use a six-digit hex colour like #A7B39A."];
    } else {
      updates.paintColorHex = cleaned === null ? null : cleaned.toUpperCase();
    }
  }

  return { issues, updates };
}

function toMediaView(media: RoomMediaView): RoomMediaView {
  return { ...media };
}

function serializeLink(link: RoomProjectLinkView): RoomProjectLinkView {
  if (link.kind === "internal" && link.projectId) {
    const project = PROJECT_NAMES[link.projectId];
    return {
      ...link,
      projectName: project?.name ?? null,
      projectStatus: project?.status ?? null,
      title: project?.name ?? link.title,
    };
  }
  return link;
}

function findRoom(roomId: string): RoomSummary | undefined {
  return getStore().rooms.find((room) => room.id === roomId && room.archivedAt === null);
}

function roomDetail(room: RoomSummary): RoomDetail {
  const current = getStore();
  const media = current.media.filter((item) => item.roomId === room.id);
  return {
    ...room,
    designEntries: current.entries.filter(
      (entry) => entry.roomId === room.id && entry.archivedAt === null,
    ),
    inspirationPhotos: media
      .filter((item) => item.category === "inspiration")
      .map(toMediaView),
    otherPhotos: media.filter((item) => item.category === "other").map(toMediaView),
    projectLinks: current.links
      .filter((link) => link.roomId === room.id)
      .map(serializeLink),
  };
}

function parseSearch(search: string): URLSearchParams {
  return new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
}

/**
 * Handles room catalog endpoints (plus the property project list the room link
 * picker reads) for the static demo. Returns null for unrelated paths.
 */
export function handleRoomsApi(method: string, path: string, search: string, body: Json): Response | null {
  const current = getStore();
  const params = parseSearch(search);

  // Property project list — read by the room link picker.
  const projectListMatch = /^\/api\/v1\/properties\/([^/]+)\/projects$/.exec(path);
  if (projectListMatch && method === "GET") {
    const propertyId = projectListMatch[1];
    const projects = Object.entries(PROJECT_NAMES)
      .filter(([id]) =>
        (propertyId === DEMO_PROPERTIES[0].id && id === BASEMENT_PROJECT) ||
        (propertyId === DEMO_PROPERTIES[1].id && id === WINTERIZE_PROJECT),
      )
      .map(([id, project]) => ({
        id,
        propertyId,
        name: project.name,
        status: project.status,
        priority: "medium",
        budgetCents: 0,
        actualCents: 0,
        tags: [],
      }));
    return json({ projects });
  }

  // Selectable rooms for the inventory picker.
  if (path === "/api/v1/rooms/selectable" && method === "GET") {
    const scope = params.get("propertyId");
    const needle = (params.get("search") ?? "").trim().toLowerCase();
    const houses = DEMO_PROPERTIES.filter((property) => !scope || property.id === scope)
      .map((property) => ({
        propertyId: property.id,
        propertyName: property.name,
        propertySlug: property.slug,
        rooms: current.rooms
          .filter((room) => room.propertyId === property.id && room.archivedAt === null)
          .filter(
            (room) =>
              !needle ||
              room.name.toLowerCase().includes(needle) ||
              (room.paintColor ?? "").toLowerCase().includes(needle),
          )
          .map((room) => ({
            id: room.id,
            name: room.name,
            roomType: room.roomType,
            paintColor: room.paintColor,
            paintColorHex: room.paintColorHex,
          })),
      }))
      .filter((house) => house.rooms.length > 0 || !scope);
    return json({ houses, total: houses.reduce((sum, house) => sum + house.rooms.length, 0) });
  }

  const propertyRoomsMatch = /^\/api\/v1\/properties\/([^/]+)\/rooms$/.exec(path);
  if (propertyRoomsMatch) {
    const propertyId = propertyRoomsMatch[1]!;
    if (!DEMO_PROPERTIES.some((property) => property.id === propertyId)) {
      return notFound("We couldn't find that property.");
    }
    if (method === "GET") {
      const needle = (params.get("search") ?? "").trim().toLowerCase();
      const roomType = params.get("roomType");
      const includeArchived = params.get("includeArchived") === "true";
      const rooms = current.rooms
        .filter((room) => room.propertyId === propertyId)
        .filter((room) => includeArchived || room.archivedAt === null)
        .filter((room) => !roomType || room.roomType === roomType)
        .filter(
          (room) =>
            !needle ||
            [room.name, room.notes ?? "", room.paintColor ?? ""].some((value) =>
              value.toLowerCase().includes(needle),
            ),
        )
        .sort(
          (left, right) =>
            left.sortOrder - right.sortOrder || left.name.localeCompare(right.name),
        );
      return json({ rooms });
    }
    if (method === "POST") {
      const { issues, updates } = readRoomFields(body, false);
      if (Object.keys(issues).length > 0) {
        return badRequest("Please check the highlighted fields.", issues);
      }
      const room: RoomSummary = {
        ...makeRoom(newId("44000000"), propertyId, {
          name: updates.name!,
          roomType: updates.roomType ?? "other",
        }),
        ...updates,
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      current.rooms.push(room);
      return json({ room }, 201);
    }
    return null;
  }

  const roomMatch = /^\/api\/v1\/rooms\/([^/]+)$/.exec(path);
  if (roomMatch) {
    const roomId = roomMatch[1]!;
    const room = findRoom(roomId);
    if (method === "GET") {
      if (!room) return notFound("We couldn't find that room.");
      return json({ room: roomDetail(room) });
    }
    if (method === "PATCH") {
      if (!room) return notFound("We couldn't find that room.");
      const { issues, updates } = readRoomFields(body, true);
      if (Object.keys(issues).length > 0) {
        return badRequest("Please check the highlighted fields.", issues);
      }
      Object.assign(room, updates, { updatedAt: new Date().toISOString() });
      return json({ room });
    }
    if (method === "DELETE") {
      if (!room) return notFound("We couldn't find that room.");
      room.archivedAt = new Date().toISOString();
      return json({ ok: true });
    }
    return null;
  }

  const entriesMatch = /^\/api\/v1\/rooms\/([^/]+)\/design-entries$/.exec(path);
  if (entriesMatch) {
    const roomId = entriesMatch[1]!;
    const room = findRoom(roomId);
    if (!room) return notFound("We couldn't find that room.");
    if (method === "GET") {
      return json({
        designEntries: current.entries.filter(
          (entry) => entry.roomId === roomId && entry.archivedAt === null,
        ),
      });
    }
    if (method === "POST") {
      const issues: Record<string, string[]> = {};
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (!title) issues.title = ["Give this design entry a title."];
      else if (title.length > 160) issues.title = ["That title is a little too long."];
      const status =
        typeof body.status === "string" ? (body.status as RoomChangeStatus) : "dreaming";
      if (!CHANGE_STATUSES.includes(status)) issues.status = ["Choose a valid status."];
      const description = cleanOptional(body.description, 5000);
      if (description === false) issues.description = ["Keep it under 5000 characters."];
      if (Object.keys(issues).length > 0) {
        return badRequest("Please check the highlighted fields.", issues);
      }
      const now = new Date().toISOString();
      const entry: DesignEntry = {
        id: newId("45000000"),
        propertyId: room.propertyId,
        roomId,
        title,
        description: description || null,
        status,
        projectId: null,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
      };
      current.entries.push(entry);
      return json({ designEntry: entry }, 201);
    }
    return null;
  }

  const entryMatch = /^\/api\/v1\/design-entries\/([^/]+)$/.exec(path);
  if (entryMatch) {
    const entryId = entryMatch[1]!;
    const entry = current.entries.find((item) => item.id === entryId && item.archivedAt === null);
    if (method === "GET") {
      if (!entry) return notFound("We couldn't find that design entry.");
      return json({ designEntry: entry });
    }
    if (method === "PATCH") {
      if (!entry) return notFound("We couldn't find that design entry.");
      const updates: Partial<DesignEntry> = {};
      if (body.title !== undefined) {
        const title = typeof body.title === "string" ? body.title.trim() : "";
        if (!title) {
          return badRequest("Give this design entry a title.", {
            title: ["Give this design entry a title."],
          });
        }
        updates.title = title;
      }
      if (body.description !== undefined) {
        const description = cleanOptional(body.description, 5000);
        if (description === false) {
          return badRequest("That description is a little too long.", {
            description: ["Keep it under 5000 characters."],
          });
        }
        updates.description = description;
      }
      if (body.status !== undefined) {
        if (
          typeof body.status !== "string" ||
          !CHANGE_STATUSES.includes(body.status as RoomChangeStatus)
        ) {
          return badRequest("Choose a valid status.", { status: ["Choose a valid status."] });
        }
        updates.status = body.status as RoomChangeStatus;
      }
      Object.assign(entry, updates, { updatedAt: new Date().toISOString() });
      return json({ designEntry: entry });
    }
    if (method === "DELETE") {
      if (!entry) return notFound("We couldn't find that design entry.");
      entry.archivedAt = new Date().toISOString();
      return json({ ok: true });
    }
    return null;
  }

  const mediaMatch = /^\/api\/v1\/rooms\/([^/]+)\/media$/.exec(path);
  if (mediaMatch) {
    const roomId = mediaMatch[1]!;
    const room = findRoom(roomId);
    if (!room) return notFound("We couldn't find that room.");
    if (method === "GET") {
      const category = params.get("category");
      return json({
        media: current.media.filter(
          (item) => item.roomId === roomId && (!category || item.category === category),
        ),
      });
    }
    if (method === "POST") {
      const category = typeof body.category === "string" ? body.category : "";
      const issues: Record<string, string[]> = {};
      if (!MEDIA_CATEGORIES.includes(category as RoomMediaCategory)) {
        issues.category = ["Choose inspiration or other."];
      }
      const file = (body.file ?? {}) as { name?: string; type?: string; size?: number };
      const filename = typeof file.name === "string" && file.name.trim() ? file.name.trim() : "";
      const mimeType = typeof file.type === "string" ? file.type : "";
      if (!filename) issues.file = ["Choose a photo to upload."];
      else if (!["image/jpeg", "image/png", "image/webp", "image/gif", "image/svg+xml"].includes(mimeType)) {
        issues.file = ["Choose a JPG, PNG, WebP, or GIF image."];
      }
      const caption = cleanOptional(body.caption, 500);
      if (caption === false) issues.caption = ["Keep it under 500 characters."];
      if (Object.keys(issues).length > 0) {
        return badRequest("Please check the highlighted fields.", issues);
      }
      const media = makeMedia(
        newId("46000000"),
        roomId,
        category as RoomMediaCategory,
        filename,
        caption || null,
      );
      media.mimeType = mimeType;
      media.createdAt = new Date().toISOString();
      media.updatedAt = media.createdAt;
      current.media.push(media);
      return json({ media }, 201);
    }
    return null;
  }

  const mediaItemMatch = /^\/api\/v1\/rooms\/([^/]+)\/media\/([^/]+)(?:\/(content|thumbnail))?$/.exec(path);
  if (mediaItemMatch) {
    const roomId = mediaItemMatch[1]!;
    const mediaId = mediaItemMatch[2]!;
    const suffix = mediaItemMatch[3];
    if (!findRoom(roomId)) return notFound("We couldn't find that room.");
    const media = current.media.find((item) => item.id === mediaId && item.roomId === roomId);
    if (!media) return notFound("We couldn't find that photo.");
    if (suffix === "content" || suffix === "thumbnail") {
      if (method !== "GET") return null;
      return new Response(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360"><rect width="480" height="360" fill="#efe4d6"/><text x="240" y="190" text-anchor="middle" font-family="Georgia, serif" font-size="22" fill="#6b5a48">${media.caption ?? "Hearth demo room photo"}</text></svg>`,
        { status: 200, headers: { "content-type": "image/svg+xml; charset=utf-8" } },
      );
    }
    if (method === "GET") return json({ media: toMediaView(media) });
    if (method === "PATCH") {
      const caption = cleanOptional(body.caption, 500);
      if (caption === false) {
        return badRequest("That caption is a little too long.", {
          caption: ["Keep it under 500 characters."],
        });
      }
      media.caption = caption;
      media.updatedAt = new Date().toISOString();
      return json({ media: toMediaView(media) });
    }
    if (method === "DELETE") {
      current.media = current.media.filter((item) => item.id !== media.id);
      return json({ ok: true });
    }
    return null;
  }

  const linksMatch = /^\/api\/v1\/rooms\/([^/]+)\/projects$/.exec(path);
  if (linksMatch) {
    const roomId = linksMatch[1]!;
    const room = findRoom(roomId);
    if (!room) return notFound("We couldn't find that room.");
    if (method === "GET") {
      return json({
        projectLinks: current.links
          .filter((link) => link.roomId === roomId)
          .map(serializeLink),
      });
    }
    if (method === "POST") {
      const projectId = cleanOptional(body.projectId, 100);
      const rawUrl = cleanOptional(body.url, 2048);
      if ((projectId && rawUrl) || (!projectId && !rawUrl)) {
        return badRequest("Choose either an internal project or an external link.", {
          form: ["Choose either an internal project or an external link."],
        });
      }
      if (projectId) {
        const project = projectInProperty(room.propertyId, projectId);
        if (!project) {
          return badRequest("Choose a project at this home.", {
            projectId: ["That project isn't available at this home."],
          });
        }
        const duplicate = current.links.some(
          (link) => link.roomId === roomId && link.projectId === projectId,
        );
        if (duplicate) return badRequest("That project is already linked to this room.", {}, 409);
        const link: RoomProjectLinkView = {
          id: newId("47000000"),
          roomId,
          kind: "internal",
          projectId,
          projectName: project.name,
          projectStatus: project.status,
          url: null,
          title: project.name,
          createdAt: new Date().toISOString(),
        };
        current.links.push(link);
        return json({ projectLink: link }, 201);
      }
      let validUrl = false;
      if (typeof rawUrl === "string") {
        try {
          const parsed = new URL(rawUrl);
          validUrl = parsed.protocol === "http:" || parsed.protocol === "https:";
        } catch {
          validUrl = false;
        }
      }
      if (!validUrl || typeof rawUrl !== "string") {
        return badRequest("Enter a web link starting with http:// or https://.", {
          url: ["Enter a web link starting with http:// or https://."],
        });
      }
      const title = cleanOptional(body.title, 200);
      if (title === false) {
        return badRequest("That title is a little too long.", {
          title: ["Keep it under 200 characters."],
        });
      }
      const duplicate = current.links.some(
        (link) => link.roomId === roomId && link.url === rawUrl,
      );
      if (duplicate) return badRequest("That link is already attached to this room.", {}, 409);
      const link: RoomProjectLinkView = {
        id: newId("47000000"),
        roomId,
        kind: "external",
        projectId: null,
        projectName: null,
        projectStatus: null,
        url: rawUrl,
        title: title || rawUrl || "",
        createdAt: new Date().toISOString(),
      };
      current.links.push(link);
      return json({ projectLink: link }, 201);
    }
    return null;
  }

  const linkMatch = /^\/api\/v1\/rooms\/([^/]+)\/projects\/([^/]+)$/.exec(path);
  if (linkMatch) {
    const roomId = linkMatch[1]!;
    const linkId = linkMatch[2]!;
    if (!findRoom(roomId)) return notFound("We couldn't find that room.");
    const exists = current.links.some((link) => link.id === linkId && link.roomId === roomId);
    if (method === "DELETE") {
      if (!exists) return notFound("We couldn't find that link on this room.");
      current.links = current.links.filter((link) => link.id !== linkId);
      return json({ ok: true });
    }
    return null;
  }

  return null;
}
