import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { itemRoomLinks } from "@/server/db/schema/inventory";
import { rooms, type RoomType } from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";
import { writeAudit } from "../audit";
import { requirePropertyAccess } from "../authorization";
import { getItem } from "./items";

export type ItemRoomLinkRow = typeof itemRoomLinks.$inferSelect;

/**
 * A linked catalog room with the key details an inventory item should show.
 * Optional room fields stay nullable; presentation handles missing values
 * without inventing paint or finish data.
 */
export interface ItemRoomLinkView {
  id: string;
  roomId: string;
  name: string;
  roomType: RoomType;
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand: string | null;
  paintFinish: string | null;
  paintCode: string | null;
  notes: string | null;
  archived: boolean;
  createdAt: Date;
}

export interface LinkItemRoomInput {
  roomId: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function isUniqueViolation(error: unknown): boolean {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code === "23505" || candidate?.cause?.code === "23505";
}

function invalidRoom(): ValidationError {
  return new ValidationError("Choose a room from this home's design catalog.", {
    roomId: ["That room isn't available at this home."],
  });
}

interface ActiveRoomRow {
  id: string;
  propertyId: string;
  name: string;
  roomType: RoomType;
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand: string | null;
  paintFinish: string | null;
  paintCode: string | null;
  notes: string | null;
  archivedAt: Date | null;
}

async function getActiveRoomInProperty(
  propertyId: string,
  roomId: string,
): Promise<ActiveRoomRow> {
  if (!roomId || !isUuid(roomId)) throw invalidRoom();
  const rows = await db
    .select({
      id: rooms.id,
      propertyId: rooms.propertyId,
      name: rooms.name,
      roomType: rooms.roomType,
      paintColor: rooms.paintColor,
      paintColorHex: rooms.paintColorHex,
      paintBrand: rooms.paintBrand,
      paintFinish: rooms.paintFinish,
      paintCode: rooms.paintCode,
      notes: rooms.notes,
      archivedAt: rooms.archivedAt,
    })
    .from(rooms)
    .where(and(eq(rooms.id, roomId), isNull(rooms.archivedAt)))
    .limit(1);
  const room = rows[0];
  if (!room || room.propertyId !== propertyId) throw invalidRoom();
  return room;
}

async function getLinkForItem(itemId: string, linkId: string): Promise<ItemRoomLinkRow> {
  if (!linkId || !isUuid(linkId)) {
    throw new NotFoundError("We couldn't find that linked room on this item.");
  }
  const rows = await db
    .select()
    .from(itemRoomLinks)
    .where(and(eq(itemRoomLinks.id, linkId), eq(itemRoomLinks.itemId, itemId)))
    .limit(1);
  const link = rows[0];
  if (!link) throw new NotFoundError("We couldn't find that linked room on this item.");
  return link;
}

function toView(row: {
  id: string;
  roomId: string;
  createdAt: Date;
  name: string;
  roomType: RoomType;
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand: string | null;
  paintFinish: string | null;
  paintCode: string | null;
  notes: string | null;
  archivedAt: Date | null;
}): ItemRoomLinkView {
  return {
    id: row.id,
    roomId: row.roomId,
    name: row.name,
    roomType: row.roomType,
    paintColor: row.paintColor,
    paintColorHex: row.paintColorHex,
    paintBrand: row.paintBrand,
    paintFinish: row.paintFinish,
    paintCode: row.paintCode,
    notes: row.notes,
    archived: row.archivedAt !== null,
    createdAt: row.createdAt,
  };
}

/** Lists the catalog rooms linked to an inventory item, with key details. */
export async function listItemRooms(
  actor: Actor,
  itemId: string,
): Promise<ItemRoomLinkView[]> {
  const item = await getItem(actor, itemId);
  await requirePropertyAccess(actor, item.propertyId, "viewer", "read");

  const rows = await db
    .select({
      id: itemRoomLinks.id,
      roomId: itemRoomLinks.roomId,
      createdAt: itemRoomLinks.createdAt,
      name: rooms.name,
      roomType: rooms.roomType,
      paintColor: rooms.paintColor,
      paintColorHex: rooms.paintColorHex,
      paintBrand: rooms.paintBrand,
      paintFinish: rooms.paintFinish,
      paintCode: rooms.paintCode,
      notes: rooms.notes,
      archivedAt: rooms.archivedAt,
    })
    .from(itemRoomLinks)
    .innerJoin(rooms, eq(itemRoomLinks.roomId, rooms.id))
    .where(eq(itemRoomLinks.itemId, itemId))
    .orderBy(asc(rooms.sortOrder), asc(rooms.name), asc(itemRoomLinks.createdAt));

  return rows.map(toView);
}

/**
 * Links an inventory item to an active catalog room in the same house.
 * Rejects archived, missing, or cross-property rooms and duplicate links.
 */
export async function linkItemRoom(
  actor: Actor,
  itemId: string,
  input: LinkItemRoomInput,
): Promise<ItemRoomLinkView> {
  const item = await getItem(actor, itemId);
  if (item.archivedAt) {
    throw new NotFoundError("We couldn't find that item.");
  }
  await requirePropertyAccess(actor, item.propertyId, "editor", "write");

  const room = await getActiveRoomInProperty(item.propertyId, input.roomId);

  const existing = await db
    .select({ id: itemRoomLinks.id })
    .from(itemRoomLinks)
    .where(and(eq(itemRoomLinks.itemId, itemId), eq(itemRoomLinks.roomId, room.id)))
    .limit(1);
  if (existing[0]) {
    throw new ConflictError("That room is already linked to this item.");
  }

  let link: ItemRoomLinkRow;
  try {
    const inserted = await db
      .insert(itemRoomLinks)
      .values({
        propertyId: item.propertyId,
        itemId,
        roomId: room.id,
        createdBy: actor.userId,
      })
      .returning();
    const row = inserted[0];
    if (!row) throw new Error("Item room link insert returned no row");
    link = row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("That room is already linked to this item.");
    }
    throw error;
  }

  await writeAudit(actor, {
    propertyId: item.propertyId,
    action: "item.room_link",
    entityType: "item",
    entityId: itemId,
    diff: { roomId: room.id, roomName: room.name },
  });

  return toView({ ...room, id: link.id, roomId: room.id, createdAt: link.createdAt });
}

/** Removes a catalog room link from an inventory item. */
export async function unlinkItemRoom(
  actor: Actor,
  itemId: string,
  linkId: string,
): Promise<void> {
  const item = await getItem(actor, itemId);
  await requirePropertyAccess(actor, item.propertyId, "editor", "write");

  const link = await getLinkForItem(itemId, linkId);
  await db.delete(itemRoomLinks).where(eq(itemRoomLinks.id, link.id));

  await writeAudit(actor, {
    propertyId: link.propertyId,
    action: "item.room_unlink",
    entityType: "item",
    entityId: itemId,
    diff: { roomId: link.roomId, linkId: link.id },
  });
}
