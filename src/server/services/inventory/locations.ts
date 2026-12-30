import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { items, locations } from "@/server/db/schema/inventory";
import type { Actor } from "@/server/auth/types";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";
import { writeAudit } from "../audit";
import { requirePropertyAccess } from "../authorization";

export type Location = typeof locations.$inferSelect;

export const LOCATION_KINDS = [
  "building",
  "room",
  "area",
  "storage",
  "container",
  "other",
] as const;

export type LocationKind = (typeof LOCATION_KINDS)[number];

export interface LocationView extends Location {
  itemCount: number;
}

export interface CreateLocationInput {
  name: string;
  kind: LocationKind | string;
  parentId?: string | null;
  notes?: string | null;
}

export type UpdateLocationInput = Partial<Omit<CreateLocationInput, "kind">> & {
  kind?: LocationKind | string;
};

function parseLocationKind(value: unknown): LocationKind {
  if (typeof value === "string" && (LOCATION_KINDS as readonly string[]).includes(value)) {
    return value as LocationKind;
  }
  throw new ValidationError("Choose a location type.", {
    kind: ["Choose one of the supported location types."],
  });
}

function trimName(value: string): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) {
    throw new ValidationError("Give this location a name.", {
      name: ["A location name is required."],
    });
  }
  if (name.length > 120) {
    throw new ValidationError("That name is a little too long.", {
      name: ["Keep the name under 120 characters."],
    });
  }
  return name;
}

function cleanOptional(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

async function getLocation(locationId: string): Promise<Location> {
  if (!locationId || typeof locationId !== "string") {
    throw new NotFoundError("We couldn't find that location.");
  }
  const rows = await db.select().from(locations).where(eq(locations.id, locationId)).limit(1);
  const location = rows[0];
  if (!location) throw new NotFoundError("We couldn't find that location.");
  return location;
}

async function assertParentInProperty(propertyId: string, parentId: string): Promise<void> {
  const rows = await db
    .select({ propertyId: locations.propertyId })
    .from(locations)
    .where(eq(locations.id, parentId))
    .limit(1);
  const parent = rows[0];
  if (!parent) {
    throw new ValidationError("That parent location doesn't exist.", {
      parentId: ["Choose an existing location."],
    });
  }
  if (parent.propertyId !== propertyId) {
    throw new ValidationError("A parent location must belong to the same property.", {
      parentId: ["Choose a location from this property."],
    });
  }
}

/**
 * Walks up from `parentId` and rejects any move that would place `locationId`
 * beneath itself (directly or through a chain of descendants).
 */
async function assertNoCycle(
  locationId: string | null,
  parentId: string | null | undefined,
): Promise<void> {
  if (!parentId) return;
  if (locationId && parentId === locationId) {
    throw new ConflictError("A location can't be its own parent — that would create a cycle.");
  }

  const seen = new Set<string>();
  let cursor: string | null = parentId;
  while (cursor) {
    if (locationId && cursor === locationId) {
      throw new ConflictError("That move would create a cycle in the location tree.");
    }
    if (seen.has(cursor)) {
      throw new ConflictError("That move would create a cycle in the location tree.");
    }
    seen.add(cursor);
    const rows = await db
      .select({ parentId: locations.parentId })
      .from(locations)
      .where(eq(locations.id, cursor))
      .limit(1);
    cursor = rows[0]?.parentId ?? null;
  }
}

export async function listLocations(actor: Actor, propertyId: string): Promise<LocationView[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const rows = await db
    .select({
      id: locations.id,
      propertyId: locations.propertyId,
      parentId: locations.parentId,
      name: locations.name,
      kind: locations.kind,
      notes: locations.notes,
      sortOrder: locations.sortOrder,
      createdBy: locations.createdBy,
      createdAt: locations.createdAt,
      updatedAt: locations.updatedAt,
      itemCount: sql<number>`count(${items.id})::int`,
    })
    .from(locations)
    .leftJoin(items, and(eq(items.locationId, locations.id), isNull(items.archivedAt)))
    .where(eq(locations.propertyId, propertyId))
    .groupBy(locations.id)
    .orderBy(asc(locations.sortOrder), asc(locations.name));

  return rows.map((row) => ({ ...row, itemCount: row.itemCount ?? 0 }));
}

export async function createLocation(
  actor: Actor,
  propertyId: string,
  input: CreateLocationInput,
): Promise<Location> {
  await requirePropertyAccess(actor, propertyId, "editor", "write");
  const name = trimName(input.name);
  const kind = parseLocationKind(input.kind);
  const parentId = input.parentId ?? null;

  if (parentId) {
    await assertParentInProperty(propertyId, parentId);
    await assertNoCycle(null, parentId);
  }

  const inserted = await db
    .insert(locations)
    .values({
      propertyId,
      parentId,
      name,
      kind,
      notes: cleanOptional(input.notes),
      createdBy: actor.userId,
    })
    .returning();
  const location = inserted[0];
  if (!location) throw new Error("Location insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "location.create",
    entityType: "location",
    entityId: location.id,
    diff: { name: location.name, kind: location.kind, parentId: location.parentId },
  });

  return location;
}

export async function updateLocation(
  actor: Actor,
  locationId: string,
  input: UpdateLocationInput,
): Promise<Location> {
  const existing = await getLocation(locationId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const updates: Partial<typeof locations.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.name !== undefined) {
    const name = trimName(input.name);
    if (name !== existing.name) {
      updates.name = name;
      diff.name = { from: existing.name, to: name };
    }
  }
  if (input.kind !== undefined) {
    const kind = parseLocationKind(input.kind);
    if (kind !== existing.kind) {
      updates.kind = kind;
      diff.kind = { from: existing.kind, to: kind };
    }
  }
  if (input.notes !== undefined) {
    const notes = cleanOptional(input.notes);
    if (notes !== existing.notes) {
      updates.notes = notes;
      diff.notes = { from: existing.notes, to: notes };
    }
  }
  if (input.parentId !== undefined) {
    const parentId = input.parentId ?? null;
    if (parentId !== existing.parentId) {
      if (parentId) {
        await assertParentInProperty(existing.propertyId, parentId);
        await assertNoCycle(locationId, parentId);
      }
      updates.parentId = parentId;
      diff.parentId = { from: existing.parentId, to: parentId };
    }
  }

  if (Object.keys(updates).length === 0) return existing;

  updates.updatedAt = new Date();

  const updatedRows = await db
    .update(locations)
    .set(updates)
    .where(eq(locations.id, locationId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that location.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "location.update",
    entityType: "location",
    entityId: locationId,
    diff,
  });

  return updated;
}

export async function archiveLocation(actor: Actor, locationId: string): Promise<void> {
  const existing = await getLocation(locationId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  await db.delete(locations).where(eq(locations.id, locationId));

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "location.archive",
    entityType: "location",
    entityId: locationId,
    diff: { name: existing.name, kind: existing.kind, archived: true },
  });
}
