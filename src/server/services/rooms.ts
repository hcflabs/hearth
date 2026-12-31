import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { attachments } from "@/server/db/schema/attachments";
import { items, locations } from "@/server/db/schema/inventory";
import { projects } from "@/server/db/schema/projects";
import { roomChanges, roomProjects, rooms, type RoomChangeStatus, type RoomType } from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { isRoomType } from "@/lib/rooms";
import { writeAudit } from "./audit";
import { requirePropertyAccess } from "./authorization";

export type Room = typeof rooms.$inferSelect;
export type RoomChange = typeof roomChanges.$inferSelect;

export const ROOM_TYPES: readonly RoomType[] = [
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

export const ROOM_CHANGE_STATUSES: readonly RoomChangeStatus[] = [
  "dreaming",
  "planned",
  "in_progress",
  "done",
];

export interface RoomView extends Room {
  inspirationCount: number;
  fileCount: number;
  projectCount: number;
  changeCount: number;
  itemCount: number;
  coverAttachmentId: string | null;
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
}

export type UpdateRoomInput = Partial<CreateRoomInput>;

export interface RoomProjectView {
  linkId: string;
  projectId: string;
  projectName: string;
  projectStatus: string;
  projectPriority: string;
  targetDate: string | null;
  linkedAt: Date;
}

export interface RoomChangeView extends RoomChange {
  projectName: string | null;
}

export interface CreateRoomChangeInput {
  title: string;
  description?: string | null;
  status?: RoomChangeStatus | string;
  projectId?: string | null;
}

export type UpdateRoomChangeInput = Partial<CreateRoomChangeInput>;

export interface RoomItemView {
  id: string;
  name: string;
  assetTag: string | null;
  status: string;
  condition: string;
  locationId: string | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function normalizeName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) {
    throw new ValidationError("Give this room a name.", {
      name: ["A room name is required."],
    });
  }
  if (name.length > 120) {
    throw new ValidationError("That room name is a little too long.", {
      name: ["Keep the room name under 120 characters."],
    });
  }
  return name;
}

function normalizeChangeTitle(value: unknown): string {
  const title = typeof value === "string" ? value.trim() : "";
  if (!title) {
    throw new ValidationError("Give this change a short title.", {
      title: ["A title is required."],
    });
  }
  if (title.length > 160) {
    throw new ValidationError("That title is a little too long.", {
      title: ["Keep the title under 160 characters."],
    });
  }
  return title;
}

function parseRoomType(value: unknown): RoomType {
  if (typeof value === "string" && isRoomType(value)) return value;
  throw new ValidationError("Choose a room type.", {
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
  throw new ValidationError("Choose a change status.", {
    status: ["Choose dreaming, planned, in progress, or done."],
  });
}

function cleanOptional(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}

function normalizeOptionalText(
  value: unknown,
  field: string,
  max: number,
): string | null {
  const cleaned = cleanOptional(value);
  if (cleaned && cleaned.length > max) {
    throw new ValidationError("That detail is a little too long.", {
      [field]: [`Keep it under ${max} characters.`],
    });
  }
  return cleaned;
}

function normalizeHexColor(value: unknown): string | null {
  const cleaned = cleanOptional(value);
  if (!cleaned) return null;
  if (!/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
    throw new ValidationError("Use a six-digit hex colour like #A7B39A.", {
      paintColorHex: ["Use a six-digit hex colour like #A7B39A."],
    });
  }
  return cleaned.toUpperCase();
}

async function getRawRoom(roomId: string): Promise<Room> {
  if (!roomId || !isUuid(roomId)) {
    throw new NotFoundError("We couldn't find that room.");
  }
  const rows = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
  const room = rows[0];
  if (!room) throw new NotFoundError("We couldn't find that room.");
  return room;
}

async function getRawChange(changeId: string): Promise<RoomChange> {
  if (!changeId || !isUuid(changeId)) {
    throw new NotFoundError("We couldn't find that change.");
  }
  const rows = await db
    .select()
    .from(roomChanges)
    .where(eq(roomChanges.id, changeId))
    .limit(1);
  const change = rows[0];
  if (!change) throw new NotFoundError("We couldn't find that change.");
  return change;
}

async function assertProjectInProperty(propertyId: string, projectId: string): Promise<void> {
  if (!isUuid(projectId)) {
    throw new ValidationError("Choose a project from this home.", {
      projectId: ["Choose an existing project."],
    });
  }
  const rows = await db
    .select({ propertyId: projects.propertyId, archivedAt: projects.archivedAt })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  const project = rows[0];
  if (!project || project.archivedAt || project.propertyId !== propertyId) {
    throw new ValidationError("Choose a project from this home.", {
      projectId: ["That project isn't part of this property."],
    });
  }
}

/**
 * Lists the active design rooms for a property with lightweight counts used
 * by the catalog cards. Every query is scoped to the property and its room
 * ids; attachment rows are grouped in one query to avoid per-room round trips.
 */
export async function listRooms(
  actor: Actor,
  propertyId: string,
  options: { roomType?: string } = {},
): Promise<RoomView[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const conditions = [eq(rooms.propertyId, propertyId), isNull(rooms.archivedAt)];
  if (options.roomType && isRoomType(options.roomType)) {
    conditions.push(eq(rooms.roomType, options.roomType));
  }

  const roomRows = await db
    .select()
    .from(rooms)
    .where(and(...conditions))
    .orderBy(asc(rooms.sortOrder), asc(rooms.name));
  if (roomRows.length === 0) return [];

  const roomIds = roomRows.map((room) => room.id);

  const [attachmentRows, projectCounts, changeCounts, itemCounts] = await Promise.all([
    db
      .select({
        id: attachments.id,
        entityId: attachments.entityId,
        kind: attachments.kind,
        mimeType: attachments.mimeType,
        sortOrder: attachments.sortOrder,
        createdAt: attachments.createdAt,
      })
      .from(attachments)
      .where(
        and(
          eq(attachments.propertyId, propertyId),
          eq(attachments.entityType, "room"),
          inArray(attachments.entityId, roomIds),
        ),
      )
      .orderBy(asc(attachments.sortOrder), desc(attachments.createdAt)),
    db
      .select({ roomId: roomProjects.roomId, n: sql<number>`count(*)::int` })
      .from(roomProjects)
      .where(and(eq(roomProjects.propertyId, propertyId), inArray(roomProjects.roomId, roomIds)))
      .groupBy(roomProjects.roomId),
    db
      .select({ roomId: roomChanges.roomId, n: sql<number>`count(*)::int` })
      .from(roomChanges)
      .where(
        and(
          eq(roomChanges.propertyId, propertyId),
          inArray(roomChanges.roomId, roomIds),
          isNull(roomChanges.archivedAt),
        ),
      )
      .groupBy(roomChanges.roomId),
    db
      .select({ roomId: items.roomId, n: sql<number>`count(*)::int` })
      .from(items)
      .where(
        and(
          eq(items.propertyId, propertyId),
          inArray(items.roomId, roomIds),
          isNull(items.archivedAt),
        ),
      )
      .groupBy(items.roomId),
  ]);

  const projectMap = new Map(projectCounts.map((row) => [row.roomId, row.n]));
  const changeMap = new Map(changeCounts.map((row) => [row.roomId, row.n]));
  const itemMap = new Map(itemCounts.map((row) => [row.roomId, row.n]));

  const perRoom = new Map<
    string,
    { inspirationCount: number; fileCount: number; coverAttachmentId: string | null }
  >();
  for (const attachment of attachmentRows) {
    const entry = perRoom.get(attachment.entityId) ?? {
      inspirationCount: 0,
      fileCount: 0,
      coverAttachmentId: null,
    };
    if (attachment.kind === "inspiration") {
      entry.inspirationCount += 1;
    } else {
      entry.fileCount += 1;
    }
    if (
      !entry.coverAttachmentId &&
      (attachment.kind === "inspiration" || attachment.kind === "photo") &&
      attachment.mimeType.startsWith("image/")
    ) {
      entry.coverAttachmentId = attachment.id;
    }
    perRoom.set(attachment.entityId, entry);
  }

  return roomRows.map((room) => {
    const stats = perRoom.get(room.id);
    return {
      ...room,
      inspirationCount: stats?.inspirationCount ?? 0,
      fileCount: stats?.fileCount ?? 0,
      projectCount: projectMap.get(room.id) ?? 0,
      changeCount: changeMap.get(room.id) ?? 0,
      itemCount: itemMap.get(room.id) ?? 0,
      coverAttachmentId: stats?.coverAttachmentId ?? null,
    };
  });
}

export async function getRoom(actor: Actor, roomId: string): Promise<Room> {
  const room = await getRawRoom(roomId);
  if (room.archivedAt) throw new NotFoundError("We couldn't find that room.");
  try {
    await requirePropertyAccess(actor, room.propertyId, "viewer", "read");
  } catch (error) {
    if (error instanceof ForbiddenError) {
      throw new NotFoundError("We couldn't find that room.");
    }
    throw error;
  }
  return room;
}

export async function createRoom(
  actor: Actor,
  propertyId: string,
  input: CreateRoomInput,
): Promise<Room> {
  await requirePropertyAccess(actor, propertyId, "editor", "write");
  const name = normalizeName(input.name);
  const roomType = parseRoomType(input.roomType ?? "other");

  const inserted = await db
    .insert(rooms)
    .values({
      propertyId,
      name,
      roomType,
      notes: normalizeOptionalText(input.notes, "notes", 4000),
      paintColor: normalizeOptionalText(input.paintColor, "paintColor", 120),
      paintColorHex: normalizeHexColor(input.paintColorHex),
      paintBrand: normalizeOptionalText(input.paintBrand, "paintBrand", 120),
      paintFinish: normalizeOptionalText(input.paintFinish, "paintFinish", 80),
      paintCode: normalizeOptionalText(input.paintCode, "paintCode", 80),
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
): Promise<Room> {
  const existing = await getRawRoom(roomId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const updates: Partial<typeof rooms.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.name !== undefined) {
    const name = normalizeName(input.name);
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

  const textFields = [
    ["notes", "notes", 4000],
    ["paintColor", "paintColor", 120],
    ["paintBrand", "paintBrand", 120],
    ["paintFinish", "paintFinish", 80],
    ["paintCode", "paintCode", 80],
  ] as const;

  for (const [field, payloadKey, max] of textFields) {
    if (input[field] === undefined) continue;
    const value = normalizeOptionalText(input[field], payloadKey, max);
    if (value !== existing[field]) {
      updates[field] = value;
      diff[field] = { from: existing[field], to: value };
    }
  }

  if (input.paintColorHex !== undefined) {
    const hex = normalizeHexColor(input.paintColorHex);
    if (hex !== existing.paintColorHex) {
      updates.paintColorHex = hex;
      diff.paintColorHex = { from: existing.paintColorHex, to: hex };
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

export async function archiveRoom(actor: Actor, roomId: string): Promise<Room> {
  const existing = await getRawRoom(roomId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");
  if (existing.archivedAt) return existing;

  const updatedRows = await db
    .update(rooms)
    .set({ archivedAt: new Date(), updatedAt: new Date(), updatedBy: actor.userId })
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

export async function listRoomProjects(actor: Actor, roomId: string): Promise<RoomProjectView[]> {
  const room = await getRoom(actor, roomId);
  const rows = await db
    .select({
      linkId: roomProjects.id,
      projectId: projects.id,
      projectName: projects.name,
      projectStatus: projects.status,
      projectPriority: projects.priority,
      targetDate: projects.targetDate,
      linkedAt: roomProjects.createdAt,
    })
    .from(roomProjects)
    .innerJoin(projects, eq(roomProjects.projectId, projects.id))
    .where(
      and(
        eq(roomProjects.propertyId, room.propertyId),
        eq(roomProjects.roomId, room.id),
        isNull(projects.archivedAt),
      ),
    )
    .orderBy(desc(roomProjects.createdAt));

  return rows;
}

export async function linkProjectToRoom(
  actor: Actor,
  roomId: string,
  projectId: string,
): Promise<RoomProjectView> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");
  await assertProjectInProperty(room.propertyId, projectId);

  const existing = await db
    .select({ id: roomProjects.id })
    .from(roomProjects)
    .where(and(eq(roomProjects.roomId, roomId), eq(roomProjects.projectId, projectId)))
    .limit(1);
  if (!existing[0]) {
    const inserted = await db
      .insert(roomProjects)
      .values({
        propertyId: room.propertyId,
        roomId,
        projectId,
        createdBy: actor.userId,
      })
      .returning();
    const link = inserted[0];
    if (!link) throw new Error("Room project link insert returned no row");
    await writeAudit(actor, {
      propertyId: room.propertyId,
      action: "room_project.create",
      entityType: "room_project",
      entityId: link.id,
      diff: { roomId, projectId },
    });
  }

  const rows = await listRoomProjects(actor, roomId);
  const linked = rows.find((row) => row.projectId === projectId);
  if (!linked) throw new Error("Room project link did not persist");
  return linked;
}

export async function unlinkProjectFromRoom(
  actor: Actor,
  roomId: string,
  projectId: string,
): Promise<void> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");
  if (!isUuid(projectId)) {
    throw new NotFoundError("We couldn't find that project link.");
  }

  const deleted = await db
    .delete(roomProjects)
    .where(
      and(
        eq(roomProjects.propertyId, room.propertyId),
        eq(roomProjects.roomId, roomId),
        eq(roomProjects.projectId, projectId),
      ),
    )
    .returning({ id: roomProjects.id });
  if (!deleted[0]) {
    throw new NotFoundError("That project isn't linked to this room.");
  }

  await writeAudit(actor, {
    propertyId: room.propertyId,
    action: "room_project.delete",
    entityType: "room_project",
    entityId: deleted[0].id,
    diff: { roomId, projectId },
  });
}

export async function listRoomChanges(actor: Actor, roomId: string): Promise<RoomChangeView[]> {
  const room = await getRoom(actor, roomId);
  const rows = await db
    .select({
      change: roomChanges,
      projectName: projects.name,
    })
    .from(roomChanges)
    .leftJoin(projects, eq(roomChanges.projectId, projects.id))
    .where(
      and(
        eq(roomChanges.propertyId, room.propertyId),
        eq(roomChanges.roomId, room.id),
        isNull(roomChanges.archivedAt),
      ),
    )
    .orderBy(desc(roomChanges.updatedAt));

  return rows.map((row) => ({ ...row.change, projectName: row.projectName ?? null }));
}

export async function createRoomChange(
  actor: Actor,
  roomId: string,
  input: CreateRoomChangeInput,
): Promise<RoomChange> {
  const room = await getRawRoom(roomId);
  await requirePropertyAccess(actor, room.propertyId, "editor", "write");

  const title = normalizeChangeTitle(input.title);
  const status = parseChangeStatus(input.status ?? "dreaming");
  const description = normalizeOptionalText(input.description, "description", 4000);
  const projectId = input.projectId ?? null;
  if (projectId) await assertProjectInProperty(room.propertyId, projectId);

  const inserted = await db
    .insert(roomChanges)
    .values({
      propertyId: room.propertyId,
      roomId,
      title,
      description,
      status,
      projectId,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning();
  const change = inserted[0];
  if (!change) throw new Error("Room change insert returned no row");

  await writeAudit(actor, {
    propertyId: room.propertyId,
    action: "room_change.create",
    entityType: "room_change",
    entityId: change.id,
    diff: { roomId, title: change.title, status: change.status },
  });

  return change;
}

export async function updateRoomChange(
  actor: Actor,
  changeId: string,
  input: UpdateRoomChangeInput,
): Promise<RoomChange> {
  const existing = await getRawChange(changeId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");
  if (existing.archivedAt) throw new NotFoundError("We couldn't find that change.");

  const updates: Partial<typeof roomChanges.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.title !== undefined) {
    const title = normalizeChangeTitle(input.title);
    if (title !== existing.title) {
      updates.title = title;
      diff.title = { from: existing.title, to: title };
    }
  }
  if (input.description !== undefined) {
    const description = normalizeOptionalText(input.description, "description", 4000);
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
    const projectId = input.projectId ?? null;
    if (projectId) await assertProjectInProperty(existing.propertyId, projectId);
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
    .where(eq(roomChanges.id, changeId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that change.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "room_change.update",
    entityType: "room_change",
    entityId: changeId,
    diff,
  });

  return updated;
}

export async function archiveRoomChange(actor: Actor, changeId: string): Promise<RoomChange> {
  const existing = await getRawChange(changeId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");
  if (existing.archivedAt) return existing;

  const updatedRows = await db
    .update(roomChanges)
    .set({ archivedAt: new Date(), updatedAt: new Date(), updatedBy: actor.userId })
    .where(eq(roomChanges.id, changeId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that change.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "room_change.archive",
    entityType: "room_change",
    entityId: changeId,
    diff: { roomId: existing.roomId, title: existing.title, archived: true },
  });

  return updated;
}

export async function listRoomItems(actor: Actor, roomId: string): Promise<RoomItemView[]> {
  const room = await getRoom(actor, roomId);
  const rows = await db
    .select({
      id: items.id,
      name: items.name,
      assetTag: items.assetTag,
      status: items.status,
      condition: items.condition,
      locationId: locations.id,
    })
    .from(items)
    .leftJoin(locations, eq(items.locationId, locations.id))
    .where(
      and(
        eq(items.propertyId, room.propertyId),
        eq(items.roomId, room.id),
        isNull(items.archivedAt),
      ),
    )
    .orderBy(asc(items.name))
    .limit(200);

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    assetTag: row.assetTag,
    status: row.status,
    condition: row.condition,
    locationId: row.locationId ?? null,
  }));
}
