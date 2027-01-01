import { and, asc, eq, ilike, inArray, isNull, or, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { properties } from "@/server/db/schema/properties";
import { projects } from "@/server/db/schema/projects";
import {
  roomChanges,
  roomMediaAssets,
  roomProjects,
  rooms,
  type RoomChangeStatus,
  type RoomMediaCategory,
  type RoomType,
} from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";
import {
  newStorageKey,
  openStoredFileStream,
  putStoredFile,
  removeStoredFile,
  storedFileExists,
} from "@/server/storage/files";
import { stripExif } from "@/server/storage/images";
import {
  IMAGE_MIME_TYPES,
  normalizeCaption,
  normalizeFilename,
  normalizeMimeType,
  validateUpload,
} from "@/server/storage/upload";
import { writeAudit } from "./audit";
import { requirePropertyAccess } from "./authorization";
import { listAccessibleProperties } from "./properties";

export type RoomRow = typeof rooms.$inferSelect;
export type DesignEntryRow = typeof roomChanges.$inferSelect;
export type RoomMediaRow = typeof roomMediaAssets.$inferSelect;
export type RoomProjectLinkRow = typeof roomProjects.$inferSelect;

export interface RoomMediaView {
  id: string;
  roomId: string;
  category: RoomMediaCategory;
  filename: string;
  caption: string | null;
  mimeType: string;
  sizeBytes: number;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
  hasThumbnail: boolean;
  contentUrl: string;
  thumbnailUrl: string | null;
}

export interface RoomProjectLinkView {
  id: string;
  roomId: string;
  kind: "internal" | "external";
  projectId: string | null;
  projectName: string | null;
  projectStatus: string | null;
  url: string | null;
  title: string;
  createdAt: Date;
}

export interface RoomDetail extends RoomRow {
  designEntries: DesignEntryRow[];
  inspirationPhotos: RoomMediaView[];
  otherPhotos: RoomMediaView[];
  projectLinks: RoomProjectLinkView[];
}

export interface SelectableRoom {
  id: string;
  name: string;
  roomType: RoomType;
  paintColor: string | null;
  paintColorHex: string | null;
}

export interface SelectableHouse {
  propertyId: string;
  propertyName: string;
  propertySlug: string;
  rooms: SelectableRoom[];
}

export interface SelectableRoomsResult {
  houses: SelectableHouse[];
  total: number;
}

export interface ListRoomsQuery {
  search?: string | null;
  roomType?: RoomType | string | null;
  includeArchived?: boolean;
}

export interface CreateRoomInput {
  name: string;
  roomType?: RoomType | string;
  notes?: string | null;
  paintColor?: string | null;
  paintColorHex?: string | null;
  paintBrand?: string | null;
  paintFinish?: string | null;
  paintCode?: string | null;
  sortOrder?: number;
}

export type UpdateRoomInput = Partial<CreateRoomInput>;

export interface ListDesignEntriesQuery {
  status?: RoomChangeStatus | string | null;
  includeArchived?: boolean;
}

export interface CreateDesignEntryInput {
  title: string;
  description?: string | null;
  status?: RoomChangeStatus | string;
  projectId?: string | null;
}

export type UpdateDesignEntryInput = Partial<CreateDesignEntryInput>;

export interface CreateRoomProjectLinkInput {
  projectId?: string | null;
  url?: string | null;
  title?: string | null;
}

export interface ListRoomMediaQuery {
  category?: RoomMediaCategory | string | null;
  includeArchived?: boolean;
}

export interface UploadRoomMediaInput {
  file: File;
  category: RoomMediaCategory | string;
  caption?: string | null;
}

export interface UpdateRoomMediaInput {
  caption?: string | null;
}

export interface RoomMediaDownload {
  media: RoomMediaRow;
  stream: ReadableStream<Uint8Array>;
}

export interface SelectableRoomsQuery {
  propertyId?: string | null;
  search?: string | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

const ROOM_TYPES: readonly RoomType[] = [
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
const ROOM_CHANGE_STATUSES: readonly RoomChangeStatus[] = [
  "dreaming",
  "planned",
  "in_progress",
  "done",
];
const ROOM_MEDIA_CATEGORIES: readonly RoomMediaCategory[] = ["inspiration", "other"];

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function assertUuidParam(value: string, message: string): void {
  if (!isUuid(value)) throw new NotFoundError(message);
}

function parseRoomType(value: unknown): RoomType {
  if (typeof value === "string" && (ROOM_TYPES as readonly string[]).includes(value)) {
    return value as RoomType;
  }
  throw new ValidationError("Choose a valid room type.", {
    roomType: ["Choose one of the supported room types."],
  });
}

function parseChangeStatus(value: unknown): RoomChangeStatus {
  if (
    typeof value === "string" &&
    (ROOM_CHANGE_STATUSES as readonly string[]).includes(value)
  ) {
    return value as RoomChangeStatus;
  }
  throw new ValidationError("Choose a valid design entry status.", {
    status: ["Choose dreaming, planned, in progress, or done."],
  });
}

function parseMediaCategory(value: unknown): RoomMediaCategory {
  if (
    typeof value === "string" &&
    (ROOM_MEDIA_CATEGORIES as readonly string[]).includes(value)
  ) {
    return value as RoomMediaCategory;
  }
  throw new ValidationError("Choose what kind of photo this is.", {
    category: ["Choose inspiration or other."],
  });
}

function normalizeRequiredText(
  value: unknown,
  field: string,
  message: string,
  max: number,
): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    throw new ValidationError(message, { [field]: [message] });
  }
  if (text.length > max) {
    throw new ValidationError("That value is a little too long.", {
      [field]: [`Keep it under ${max} characters.`],
    });
  }
  return text;
}

function cleanOptional(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (trimmed.length > max) {
    throw new ValidationError("That value is a little too long.", {
      [field]: [`Keep it under ${max} characters.`],
    });
  }
  return trimmed ? trimmed : null;
}

function normalizePaintHex(value: unknown): string | null {
  const hex = cleanOptional(value, "paintColorHex", 7);
  if (hex === null) return null;
  if (!HEX_COLOR_PATTERN.test(hex)) {
    throw new ValidationError("Use a six-digit hex colour like #A7B39A.", {
      paintColorHex: ["Use a six-digit hex colour like #A7B39A."],
    });
  }
  return hex.toUpperCase();
}

function normalizeExternalUrl(value: unknown): string {
  if (typeof value !== "string") {
    throw new ValidationError("Enter a web link starting with http:// or https://.", {
      url: ["Enter a web link starting with http:// or https://."],
    });
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new ValidationError("That link isn't valid.", {
      url: ["Enter a web link under 2048 characters."],
    });
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("scheme");
  } catch {
    throw new ValidationError("Enter a web link starting with http:// or https://.", {
      url: ["Enter a web link starting with http:// or https://."],
    });
  }
  return trimmed;
}

function parseSortOrder(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > 1_000_000) {
    throw new ValidationError("Sort order must be a whole number.", {
      sortOrder: ["Use a whole number of zero or more."],
    });
  }
  return numeric;
}

function escapeSearch(search: string): string {
  return search.replace(/[%_\\]/g, (char) => `\\${char}`);
}

async function requireActiveProperty(propertyId: string): Promise<void> {
  if (!isUuid(propertyId)) {
    throw new NotFoundError("We couldn't find that property.");
  }
  const rows = await db
    .select({ id: properties.id, archivedAt: properties.archivedAt })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  const property = rows[0];
  if (!property || property.archivedAt) {
    throw new NotFoundError("We couldn't find that property.");
  }
}

async function getRawRoom(roomId: string): Promise<RoomRow> {
  assertUuidParam(roomId, "We couldn't find that room.");
  const rows = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
  const room = rows[0];
  if (!room || room.archivedAt) {
    throw new NotFoundError("We couldn't find that room.");
  }
  return room;
}

async function getRoomForEntry(entry: DesignEntryRow): Promise<RoomRow> {
  const rows = await db
    .select()
    .from(rooms)
    .where(eq(rooms.id, entry.roomId))
    .limit(1);
  const room = rows[0];
  if (!room || room.archivedAt) {
    throw new NotFoundError("We couldn't find that design entry.");
  }
  return room;
}

async function getRawDesignEntry(entryId: string): Promise<DesignEntryRow> {
  assertUuidParam(entryId, "We couldn't find that design entry.");
  const rows = await db
    .select()
    .from(roomChanges)
    .where(eq(roomChanges.id, entryId))
    .limit(1);
  const entry = rows[0];
  if (!entry || entry.archivedAt) {
    throw new NotFoundError("We couldn't find that design entry.");
  }
  return entry;
}

async function getActiveMediaRow(roomId: string, mediaId: string): Promise<RoomMediaRow> {
  assertUuidParam(mediaId, "We couldn't find that photo.");
  const rows = await db
    .select()
    .from(roomMediaAssets)
    .where(
      and(
        eq(roomMediaAssets.id, mediaId),
        eq(roomMediaAssets.roomId, roomId),
        isNull(roomMediaAssets.archivedAt),
      ),
    )
    .limit(1);
  const media = rows[0];
  if (!media) throw new NotFoundError("We couldn't find that photo.");
  return media;
}

async function getRawProjectLink(
  roomId: string,
  linkId: string,
): Promise<RoomProjectLinkRow> {
  assertUuidParam(linkId, "We couldn't find that link.");
  const rows = await db
    .select()
    .from(roomProjects)
    .where(and(eq(roomProjects.id, linkId), eq(roomProjects.roomId, roomId)))
    .limit(1);
  const link = rows[0];
  if (!link) throw new NotFoundError("We couldn't find that link on this room.");
  return link;
}

async function assertProjectInProperty(
  propertyId: string,
  projectId: string,
): Promise<{ id: string; name: string; status: string }> {
  if (!isUuid(projectId)) {
    throw new ValidationError("Choose a project at this home.", {
      projectId: ["That project isn't available at this home."],
    });
  }
  const rows = await db
    .select({ id: projects.id, name: projects.name, status: projects.status })
    .from(projects)
    .where(
      and(
        eq(projects.id, projectId),
        eq(projects.propertyId, propertyId),
        isNull(projects.archivedAt),
      ),
    )
    .limit(1);
  const project = rows[0];
  if (!project) {
    throw new ValidationError("Choose a project at this home.", {
      projectId: ["That project isn't available at this home."],
    });
  }
  return project;
}

function serializeRoomMedia(row: RoomMediaRow): RoomMediaView {
  const base = `/api/v1/rooms/${row.roomId}/media/${row.id}`;
  return {
    id: row.id,
    roomId: row.roomId,
    category: row.category,
    filename: row.filename,
    caption: row.caption,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    hasThumbnail: Boolean(row.thumbnailStorageKey),
    contentUrl: `${base}/content`,
    thumbnailUrl: row.thumbnailStorageKey ? `${base}/thumbnail` : null,
  };
}

function serializeRoomProjectLink(
  link: RoomProjectLinkRow,
  project: { name: string; status: string } | null,
): RoomProjectLinkView {
  if (link.projectId) {
    const title = project?.name ?? link.title ?? "Project";
    return {
      id: link.id,
      roomId: link.roomId,
      kind: "internal",
      projectId: link.projectId,
      projectName: project?.name ?? null,
      projectStatus: project?.status ?? null,
      url: null,
      title,
      createdAt: link.createdAt,
    };
  }
  return {
    id: link.id,
    roomId: link.roomId,
    kind: "external",
    projectId: null,
    projectName: null,
    projectStatus: null,
    url: link.url,
    title: link.title ?? link.url ?? "",
    createdAt: link.createdAt,
  };
}

async function loadRoomProjectLinks(roomId: string): Promise<RoomProjectLinkView[]> {
  const rows = await db
    .select({
      link: roomProjects,
      projectName: projects.name,
      projectStatus: projects.status,
    })
    .from(roomProjects)
    .leftJoin(projects, eq(roomProjects.projectId, projects.id))
    .where(eq(roomProjects.roomId, roomId))
    .orderBy(asc(roomProjects.createdAt), asc(roomProjects.id));

  return rows.map((row) =>
    serializeRoomProjectLink(
      row.link,
      row.projectName && row.projectStatus
        ? { name: row.projectName, status: row.projectStatus }
        : null,
    ),
  );
}

export async function listRooms(
  actor: Actor,
  propertyId: string,
  query: ListRoomsQuery = {},
): Promise<RoomRow[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  await requireActiveProperty(propertyId);

  const conditions: SQL[] = [eq(rooms.propertyId, propertyId)];
  if (!query.includeArchived) conditions.push(isNull(rooms.archivedAt));
  if (query.roomType) conditions.push(eq(rooms.roomType, parseRoomType(query.roomType)));
  const search = query.search?.trim();
  if (search) {
    const escaped = escapeSearch(search);
    const searchFilter = or(
      ilike(rooms.name, `%${escaped}%`),
      ilike(rooms.notes, `%${escaped}%`),
      ilike(rooms.paintColor, `%${escaped}%`),
    );
    if (searchFilter) conditions.push(searchFilter);
  }

  return db
    .select()
    .from(rooms)
    .where(and(...conditions))
    .orderBy(asc(rooms.sortOrder), asc(rooms.name), asc(rooms.id));
}

export async function getRoomDesign(actor: Actor, roomId: string): Promise<RoomDetail> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "viewer", "read");

  const [designEntries, mediaRows, projectLinks] = await Promise.all([
    db
      .select()
      .from(roomChanges)
      .where(
        and(
          eq(roomChanges.roomId, room.id),
          eq(roomChanges.propertyId, room.propertyId),
          isNull(roomChanges.archivedAt),
        ),
      )
      .orderBy(asc(roomChanges.createdAt), asc(roomChanges.id)),
    db
      .select()
      .from(roomMediaAssets)
      .where(
        and(
          eq(roomMediaAssets.roomId, room.id),
          eq(roomMediaAssets.propertyId, room.propertyId),
          isNull(roomMediaAssets.archivedAt),
        ),
      )
      .orderBy(
        asc(roomMediaAssets.sortOrder),
        asc(roomMediaAssets.createdAt),
        asc(roomMediaAssets.id),
      ),
    loadRoomProjectLinks(room.id),
  ]);

  return {
    ...room,
    designEntries,
    inspirationPhotos: mediaRows
      .filter((row) => row.category === "inspiration")
      .map(serializeRoomMedia),
    otherPhotos: mediaRows.filter((row) => row.category === "other").map(serializeRoomMedia),
    projectLinks,
  };
}

export async function createRoom(
  actor: Actor,
  propertyId: string,
  input: CreateRoomInput,
): Promise<RoomRow> {
  await requirePropertyAccess(actor, propertyId, "editor", "write");
  await requireActiveProperty(propertyId);

  const name = normalizeRequiredText(input.name, "name", "Give this room a name.", 120);
  const roomType =
    input.roomType === undefined ? "other" : parseRoomType(input.roomType);
  const notes = cleanOptional(input.notes, "notes", 5000);
  const paintColor = cleanOptional(input.paintColor, "paintColor", 120);
  const paintColorHex = normalizePaintHex(input.paintColorHex);
  const paintBrand = cleanOptional(input.paintBrand, "paintBrand", 120);
  const paintFinish = cleanOptional(input.paintFinish, "paintFinish", 120);
  const paintCode = cleanOptional(input.paintCode, "paintCode", 64);
  const sortOrder = parseSortOrder(input.sortOrder ?? 0);

  const inserted = await db
    .insert(rooms)
    .values({
      propertyId,
      name,
      roomType,
      notes,
      paintColor,
      paintColorHex,
      paintBrand,
      paintFinish,
      paintCode,
      sortOrder,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning();
  const room = inserted[0];
  if (!room) throw new Error("Room insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "room.create",
    entityType: "room",
    entityId: room.id,
    diff: { name: room.name, roomType: room.roomType },
  });

  return room;
}

export async function updateRoom(
  actor: Actor,
  roomId: string,
  input: UpdateRoomInput,
): Promise<RoomRow> {
  const existing = await getRawRoom(roomId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const updates: Partial<typeof rooms.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.name !== undefined) {
    const name = normalizeRequiredText(input.name, "name", "Give this room a name.", 120);
    if (name !== existing.name) {
      updates.name = name;
      diff.name = { from: existing.name, to: name };
    }
  }
  if (input.roomType !== undefined) {
    const roomType = parseRoomType(input.roomType);
    if (roomType !== existing.roomType) {
      updates.roomType = roomType;
      diff.roomType = { from: existing.roomType, to: roomType };
    }
  }
  if (input.notes !== undefined) {
    const notes = cleanOptional(input.notes, "notes", 5000);
    if (notes !== existing.notes) {
      updates.notes = notes;
      diff.notes = { from: existing.notes, to: notes };
    }
  }
  if (input.paintColor !== undefined) {
    const paintColor = cleanOptional(input.paintColor, "paintColor", 120);
    if (paintColor !== existing.paintColor) {
      updates.paintColor = paintColor;
      diff.paintColor = { from: existing.paintColor, to: paintColor };
    }
  }
  if (input.paintColorHex !== undefined) {
    const paintColorHex = normalizePaintHex(input.paintColorHex);
    if (paintColorHex !== existing.paintColorHex) {
      updates.paintColorHex = paintColorHex;
      diff.paintColorHex = { from: existing.paintColorHex, to: paintColorHex };
    }
  }
  if (input.paintBrand !== undefined) {
    const paintBrand = cleanOptional(input.paintBrand, "paintBrand", 120);
    if (paintBrand !== existing.paintBrand) {
      updates.paintBrand = paintBrand;
      diff.paintBrand = { from: existing.paintBrand, to: paintBrand };
    }
  }
  if (input.paintFinish !== undefined) {
    const paintFinish = cleanOptional(input.paintFinish, "paintFinish", 120);
    if (paintFinish !== existing.paintFinish) {
      updates.paintFinish = paintFinish;
      diff.paintFinish = { from: existing.paintFinish, to: paintFinish };
    }
  }
  if (input.paintCode !== undefined) {
    const paintCode = cleanOptional(input.paintCode, "paintCode", 64);
    if (paintCode !== existing.paintCode) {
      updates.paintCode = paintCode;
      diff.paintCode = { from: existing.paintCode, to: paintCode };
    }
  }
  if (input.sortOrder !== undefined) {
    const sortOrder = parseSortOrder(input.sortOrder);
    if (sortOrder !== existing.sortOrder) {
      updates.sortOrder = sortOrder;
      diff.sortOrder = { from: existing.sortOrder, to: sortOrder };
    }
  }

  if (Object.keys(updates).length === 0) return existing;

  updates.updatedAt = new Date();
  updates.updatedBy = actor.userId;

  const updatedRows = await db
    .update(rooms)
    .set(updates)
    .where(eq(rooms.id, roomId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that room.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "room.update",
    entityType: "room",
    entityId: roomId,
    diff,
  });

  return updated;
}

export async function archiveRoom(actor: Actor, roomId: string): Promise<RoomRow> {
  const existing = await getRawRoom(roomId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const now = new Date();
  const updatedRows = await db
    .update(rooms)
    .set({ archivedAt: now, updatedAt: now, updatedBy: actor.userId })
    .where(eq(rooms.id, roomId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that room.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "room.archive",
    entityType: "room",
    entityId: roomId,
    diff: { name: existing.name, archived: true },
  });

  return updated;
}

export async function listDesignEntries(
  actor: Actor,
  roomId: string,
  query: ListDesignEntriesQuery = {},
): Promise<DesignEntryRow[]> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "viewer", "read");

  const conditions: SQL[] = [
    eq(roomChanges.roomId, room.id),
    eq(roomChanges.propertyId, room.propertyId),
  ];
  if (!query.includeArchived) conditions.push(isNull(roomChanges.archivedAt));
  if (query.status) conditions.push(eq(roomChanges.status, parseChangeStatus(query.status)));

  return db
    .select()
    .from(roomChanges)
    .where(and(...conditions))
    .orderBy(asc(roomChanges.createdAt), asc(roomChanges.id));
}

export async function getDesignEntry(actor: Actor, entryId: string): Promise<DesignEntryRow> {
  const entry = await getRawDesignEntry(entryId);
  const room = await getRoomForEntry(entry);
  await requirePropertyAccess(actor, room.propertyId, "viewer", "read");
  return entry;
}

export async function createDesignEntry(
  actor: Actor,
  roomId: string,
  input: CreateDesignEntryInput,
): Promise<DesignEntryRow> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");

  const title = normalizeRequiredText(
    input.title,
    "title",
    "Give this design entry a title.",
    160,
  );
  const description = cleanOptional(input.description, "description", 5000);
  const status =
    input.status === undefined ? "dreaming" : parseChangeStatus(input.status);
  const projectId = cleanOptional(input.projectId, "projectId", 100);
  if (projectId) {
    await assertProjectInProperty(room.propertyId, projectId);
  }

  const inserted = await db
    .insert(roomChanges)
    .values({
      propertyId: room.propertyId,
      roomId: room.id,
      title,
      description,
      status,
      projectId,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning();
  const entry = inserted[0];
  if (!entry) throw new Error("Design entry insert returned no row");

  await writeAudit(actor, {
    propertyId: room.propertyId,
    action: "room_change.create",
    entityType: "room_change",
    entityId: entry.id,
    diff: { roomId: room.id, title: entry.title, status: entry.status, projectId },
  });

  return entry;
}

export async function updateDesignEntry(
  actor: Actor,
  entryId: string,
  input: UpdateDesignEntryInput,
): Promise<DesignEntryRow> {
  const existing = await getRawDesignEntry(entryId);
  const room = await getRoomForEntry(existing);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");

  const updates: Partial<typeof roomChanges.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.title !== undefined) {
    const title = normalizeRequiredText(
      input.title,
      "title",
      "Give this design entry a title.",
      160,
    );
    if (title !== existing.title) {
      updates.title = title;
      diff.title = { from: existing.title, to: title };
    }
  }
  if (input.description !== undefined) {
    const description = cleanOptional(input.description, "description", 5000);
    if (description !== existing.description) {
      updates.description = description;
      diff.description = { from: existing.description, to: description };
    }
  }
  if (input.status !== undefined) {
    const status = parseChangeStatus(input.status);
    if (status !== existing.status) {
      updates.status = status;
      diff.status = { from: existing.status, to: status };
    }
  }
  if (input.projectId !== undefined) {
    const projectId = cleanOptional(input.projectId, "projectId", 100);
    if (projectId) await assertProjectInProperty(room.propertyId, projectId);
    if (projectId !== existing.projectId) {
      updates.projectId = projectId;
      diff.projectId = { from: existing.projectId, to: projectId };
    }
  }

  if (Object.keys(updates).length === 0) return existing;

  updates.updatedAt = new Date();
  updates.updatedBy = actor.userId;

  const updatedRows = await db
    .update(roomChanges)
    .set(updates)
    .where(eq(roomChanges.id, entryId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that design entry.");

  await writeAudit(actor, {
    propertyId: room.propertyId,
    action: "room_change.update",
    entityType: "room_change",
    entityId: entryId,
    diff,
  });

  return updated;
}

export async function archiveDesignEntry(
  actor: Actor,
  entryId: string,
): Promise<DesignEntryRow> {
  const existing = await getRawDesignEntry(entryId);
  const room = await getRoomForEntry(existing);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");

  const now = new Date();
  const updatedRows = await db
    .update(roomChanges)
    .set({ archivedAt: now, updatedAt: now, updatedBy: actor.userId })
    .where(eq(roomChanges.id, entryId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that design entry.");

  await writeAudit(actor, {
    propertyId: room.propertyId,
    action: "room_change.archive",
    entityType: "room_change",
    entityId: entryId,
    diff: { title: existing.title, archived: true },
  });

  return updated;
}

export async function listRoomProjectLinks(
  actor: Actor,
  roomId: string,
): Promise<RoomProjectLinkView[]> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "viewer", "read");
  return loadRoomProjectLinks(room.id);
}

export async function createRoomProjectLink(
  actor: Actor,
  roomId: string,
  input: CreateRoomProjectLinkInput,
): Promise<RoomProjectLinkView> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");

  const projectId = cleanOptional(input.projectId, "projectId", 100);
  const rawUrl = cleanOptional(input.url, "url", 2048);
  if ((projectId && rawUrl) || (!projectId && !rawUrl)) {
    throw new ValidationError("Choose either an internal project or an external link.", {
      form: ["Choose either an internal project or an external link."],
    });
  }

  if (projectId) {
    const project = await assertProjectInProperty(room.propertyId, projectId);
    const existing = await db
      .select({ id: roomProjects.id })
      .from(roomProjects)
      .where(
        and(
          eq(roomProjects.roomId, room.id),
          eq(roomProjects.projectId, projectId),
        ),
      )
      .limit(1);
    if (existing[0]) {
      throw new ConflictError("That project is already linked to this room.");
    }

    const inserted = await db
      .insert(roomProjects)
      .values({
        propertyId: room.propertyId,
        roomId: room.id,
        projectId,
        url: null,
        title: null,
        createdBy: actor.userId,
      })
      .returning();
    const link = inserted[0];
    if (!link) throw new Error("Room project link insert returned no row");

    await writeAudit(actor, {
      propertyId: room.propertyId,
      action: "room_project_link.create",
      entityType: "room_project_link",
      entityId: link.id,
      diff: { roomId: room.id, kind: "internal", projectId },
    });

    return serializeRoomProjectLink(link, { name: project.name, status: project.status });
  }

  const url = normalizeExternalUrl(rawUrl);
  const title = cleanOptional(input.title, "title", 200);
  const existing = await db
    .select({ id: roomProjects.id })
    .from(roomProjects)
    .where(and(eq(roomProjects.roomId, room.id), eq(roomProjects.url, url)))
    .limit(1);
  if (existing[0]) {
    throw new ConflictError("That link is already attached to this room.");
  }

  const inserted = await db
    .insert(roomProjects)
    .values({
      propertyId: room.propertyId,
      roomId: room.id,
      projectId: null,
      url,
      title,
      createdBy: actor.userId,
    })
    .returning();
  const link = inserted[0];
  if (!link) throw new Error("Room project link insert returned no row");

  await writeAudit(actor, {
    propertyId: room.propertyId,
    action: "room_project_link.create",
    entityType: "room_project_link",
    entityId: link.id,
    diff: { roomId: room.id, kind: "external", url },
  });

  return serializeRoomProjectLink(link, null);
}

export async function deleteRoomProjectLink(
  actor: Actor,
  roomId: string,
  linkId: string,
): Promise<void> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");
  const link = await getRawProjectLink(roomId, linkId);

  await db
    .delete(roomProjects)
    .where(and(eq(roomProjects.id, linkId), eq(roomProjects.roomId, roomId)));

  await writeAudit(actor, {
    propertyId: room.propertyId,
    action: "room_project_link.delete",
    entityType: "room_project_link",
    entityId: linkId,
    diff: {
      roomId,
      kind: link.projectId ? "internal" : "external",
      projectId: link.projectId,
      url: link.url,
    },
  });
}

export async function listRoomMedia(
  actor: Actor,
  roomId: string,
  query: ListRoomMediaQuery = {},
): Promise<RoomMediaView[]> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "viewer", "read");

  const conditions: SQL[] = [
    eq(roomMediaAssets.roomId, room.id),
    eq(roomMediaAssets.propertyId, room.propertyId),
  ];
  if (!query.includeArchived) conditions.push(isNull(roomMediaAssets.archivedAt));
  if (query.category) {
    conditions.push(eq(roomMediaAssets.category, parseMediaCategory(query.category)));
  }

  const rows = await db
    .select()
    .from(roomMediaAssets)
    .where(and(...conditions))
    .orderBy(
      asc(roomMediaAssets.sortOrder),
      asc(roomMediaAssets.createdAt),
      asc(roomMediaAssets.id),
    );
  return rows.map(serializeRoomMedia);
}

export async function getRoomMedia(
  actor: Actor,
  roomId: string,
  mediaId: string,
): Promise<RoomMediaView> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "viewer", "read");
  const media = await getActiveMediaRow(room.id, mediaId);
  return serializeRoomMedia(media);
}

export async function uploadRoomMedia(
  actor: Actor,
  roomId: string,
  input: UploadRoomMediaInput,
): Promise<RoomMediaView> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");

  const file = input.file;
  if (
    !file ||
    typeof file.arrayBuffer !== "function" ||
    typeof file.size !== "number" ||
    typeof file.type !== "string"
  ) {
    throw new ValidationError("Choose a photo to upload.", {
      file: ["A file is required."],
    });
  }

  const category = parseMediaCategory(input.category);
  const caption = normalizeCaption(input.caption);
  const filename = normalizeFilename(file.name ?? "photo");
  validateUpload({ size: file.size, type: file.type });

  const mimeType = normalizeMimeType(file.type);
  if (!IMAGE_MIME_TYPES.has(mimeType)) {
    throw new ValidationError("That file isn't a photo. Add a JPG, PNG, WebP, or GIF image.", {
      file: ["Choose a JPG, PNG, WebP, or GIF image."],
    });
  }

  const original = Buffer.from(await file.arrayBuffer());
  const maxBytes = config.MAX_UPLOAD_MB * 1024 * 1024;
  if (original.length === 0) {
    throw new ValidationError("That file looks empty. Choose a photo with something in it.", {
      file: ["The file is empty."],
    });
  }
  if (original.length > maxBytes) {
    throw new ValidationError(
      `That photo is too large. Keep it under ${config.MAX_UPLOAD_MB} MB, or choose a smaller one.`,
      { file: [`Maximum size is ${config.MAX_UPLOAD_MB} MB.`] },
    );
  }

  const mainKey = newStorageKey(room.propertyId);
  const thumbnailKey = `${mainKey}.thumb`;
  let wroteMain = false;
  let thumbnailStorageKey: string | null = null;

  try {
    const processed = await stripExif(original);
    await putStoredFile(mainKey, processed.buffer);
    wroteMain = true;
    await putStoredFile(thumbnailKey, processed.thumbnail);
    thumbnailStorageKey = thumbnailKey;

    const inserted = await db
      .insert(roomMediaAssets)
      .values({
        propertyId: room.propertyId,
        roomId: room.id,
        category,
        filename,
        caption,
        mimeType: processed.mimeType,
        sizeBytes: processed.buffer.length,
        storageKey: mainKey,
        thumbnailStorageKey,
        sortOrder: 0,
        uploadedBy: actor.userId,
      })
      .returning();
    const media = inserted[0];
    if (!media) throw new Error("Room media insert returned no row");

    await writeAudit(actor, {
      propertyId: room.propertyId,
      action: "room_media_asset.create",
      entityType: "room_media_asset",
      entityId: media.id,
      diff: {
        roomId: room.id,
        category,
        filename,
        mimeType: processed.mimeType,
        sizeBytes: processed.buffer.length,
      },
    });

    return serializeRoomMedia(media);
  } catch (error) {
    if (wroteMain) await removeStoredFile(mainKey).catch(() => undefined);
    if (thumbnailStorageKey) {
      await removeStoredFile(thumbnailStorageKey).catch(() => undefined);
    }
    throw error;
  }
}

export async function updateRoomMedia(
  actor: Actor,
  roomId: string,
  mediaId: string,
  input: UpdateRoomMediaInput,
): Promise<RoomMediaView> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");
  const media = await getActiveMediaRow(room.id, mediaId);

  if (input.caption === undefined) {
    throw new ValidationError("Nothing to update.", {
      form: ["Nothing to update."],
    });
  }

  const caption = normalizeCaption(input.caption);
  if (caption === media.caption) return serializeRoomMedia(media);

  const updatedRows = await db
    .update(roomMediaAssets)
    .set({ caption, updatedAt: new Date() })
    .where(eq(roomMediaAssets.id, media.id))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that photo.");

  await writeAudit(actor, {
    propertyId: room.propertyId,
    action: "room_media_asset.update",
    entityType: "room_media_asset",
    entityId: media.id,
    diff: { caption: { from: media.caption, to: caption } },
  });

  return serializeRoomMedia(updated);
}

export async function deleteRoomMedia(
  actor: Actor,
  roomId: string,
  mediaId: string,
): Promise<void> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");
  const media = await getActiveMediaRow(room.id, mediaId);

  const now = new Date();
  await db
    .update(roomMediaAssets)
    .set({ archivedAt: now, updatedAt: now })
    .where(eq(roomMediaAssets.id, media.id));

  await removeStoredFile(media.storageKey).catch(() => undefined);
  if (media.thumbnailStorageKey) {
    await removeStoredFile(media.thumbnailStorageKey).catch(() => undefined);
  }

  await writeAudit(actor, {
    propertyId: room.propertyId,
    action: "room_media_asset.delete",
    entityType: "room_media_asset",
    entityId: media.id,
    diff: { roomId: room.id, category: media.category, filename: media.filename },
  });
}

async function openRoomMediaFile(
  actor: Actor,
  roomId: string,
  mediaId: string,
  thumbnail: boolean,
): Promise<RoomMediaDownload> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "viewer", "read");
  const media = await getActiveMediaRow(room.id, mediaId);
  const storageKey = thumbnail ? media.thumbnailStorageKey : media.storageKey;
  if (!storageKey) {
    throw new NotFoundError("There's no preview for this photo.");
  }
  const exists = await storedFileExists(storageKey).catch(() => false);
  if (!exists) {
    throw new NotFoundError(
      thumbnail ? "There's no preview for this photo." : "That photo isn't available anymore.",
    );
  }
  const stream = await openStoredFileStream(storageKey).catch(() => {
    throw new NotFoundError(
      thumbnail ? "There's no preview for this photo." : "That photo isn't available anymore.",
    );
  });
  return { media, stream };
}

export async function readRoomMediaContent(
  actor: Actor,
  roomId: string,
  mediaId: string,
): Promise<RoomMediaDownload> {
  return openRoomMediaFile(actor, roomId, mediaId, false);
}

export async function readRoomMediaThumbnail(
  actor: Actor,
  roomId: string,
  mediaId: string,
): Promise<RoomMediaDownload> {
  return openRoomMediaFile(actor, roomId, mediaId, true);
}

/**
 * Catalog rooms an inventory item can link to, grouped by house. Only active
 * rooms in properties the caller can read are returned; a property-scoped API
 * token sees only its own house.
 */
export async function listSelectableRooms(
  actor: Actor,
  query: SelectableRoomsQuery = {},
): Promise<SelectableRoomsResult> {
  if (
    actor.token &&
    !actor.token.scopes.includes("read") &&
    !actor.token.scopes.includes("write")
  ) {
    throw new ForbiddenError("This API key can't read this property.");
  }

  const search = query.search?.trim() ?? "";
  const escaped = escapeSearch(search);
  const searchFilter = search
    ? or(ilike(rooms.name, `%${escaped}%`), ilike(rooms.paintColor, `%${escaped}%`))
    : undefined;
  const selectableFields = {
    id: rooms.id,
    name: rooms.name,
    roomType: rooms.roomType,
    paintColor: rooms.paintColor,
    paintColorHex: rooms.paintColorHex,
  };

  if (query.propertyId) {
    const propertyId = query.propertyId.trim();
    if (!isUuid(propertyId)) {
      throw new NotFoundError("We couldn't find that property.");
    }
    await requirePropertyAccess(actor, propertyId, "viewer", "read");
    const propertyRows = await db
      .select({
        id: properties.id,
        name: properties.name,
        slug: properties.slug,
        archivedAt: properties.archivedAt,
      })
      .from(properties)
      .where(eq(properties.id, propertyId))
      .limit(1);
    const property = propertyRows[0];
    if (!property || property.archivedAt) {
      throw new NotFoundError("We couldn't find that property.");
    }

    const conditions: SQL[] = [eq(rooms.propertyId, propertyId), isNull(rooms.archivedAt)];
    if (searchFilter) conditions.push(searchFilter);
    const roomRows = await db
      .select(selectableFields)
      .from(rooms)
      .where(and(...conditions))
      .orderBy(asc(rooms.sortOrder), asc(rooms.name), asc(rooms.id));

    return {
      houses:
        roomRows.length > 0
          ? [
              {
                propertyId: property.id,
                propertyName: property.name,
                propertySlug: property.slug,
                rooms: roomRows,
              },
            ]
          : [],
      total: roomRows.length,
    };
  }

  const accessible = await listAccessibleProperties(actor);
  const scopedPropertyId = actor.token?.propertyId ?? null;
  const allowed = scopedPropertyId
    ? accessible.filter((property) => property.id === scopedPropertyId)
    : accessible;
  if (allowed.length === 0) return { houses: [], total: 0 };

  const conditions: SQL[] = [
    inArray(
      rooms.propertyId,
      allowed.map((property) => property.id),
    ),
    isNull(rooms.archivedAt),
  ];
  if (searchFilter) conditions.push(searchFilter);

  const rows = await db
    .select({
      ...selectableFields,
      propertyId: properties.id,
      propertyName: properties.name,
      propertySlug: properties.slug,
    })
    .from(rooms)
    .innerJoin(properties, eq(rooms.propertyId, properties.id))
    .where(and(...conditions))
    .orderBy(asc(properties.name), asc(rooms.sortOrder), asc(rooms.name), asc(rooms.id));

  const housesById = new Map<string, SelectableHouse>();
  for (const row of rows) {
    let house = housesById.get(row.propertyId);
    if (!house) {
      house = {
        propertyId: row.propertyId,
        propertyName: row.propertyName,
        propertySlug: row.propertySlug,
        rooms: [],
      };
      housesById.set(row.propertyId, house);
    }
    house.rooms.push({
      id: row.id,
      name: row.name,
      roomType: row.roomType,
      paintColor: row.paintColor,
      paintColorHex: row.paintColorHex,
    });
  }

  return { houses: Array.from(housesById.values()), total: rows.length };
}
