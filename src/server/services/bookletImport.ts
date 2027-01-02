import { assertScopes } from "@/server/auth/scopes";
import { eq } from "drizzle-orm";
import { ulid } from "ulid";
import { db } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { itemCategories } from "@/server/db/schema/inventory";
import { metricReadings, metrics } from "@/server/db/schema/metrics";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import { roomChanges, rooms } from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { ConflictError, ForbiddenError, ValidationError } from "@/server/http/errors";
import { validateShareBooklet, type ShareBooklet } from "@/server/validation/share-booklet";
import { DEFAULT_CATEGORY_NAMES } from "./inventory/categories";
import { slugifyPropertyName, type Property } from "./properties";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface BookletImportCounts {
  rooms: number;
  roomChanges: number;
  metrics: number;
  metricReadings: number;
  ownerNoteEntries: number;
  ownerNotesImported: boolean;
}

export interface BookletImportResult {
  property: Property;
  counts: BookletImportCounts;
}

/**
 * Owner-authored handover notes are imported into the new property's Notes
 * field. The booklet schema has already trimmed/validated every field; this
 * keeps the intro and titled entries as readable text without copying raw
 * source-property notes or any private source fields.
 */
export function formatImportedOwnerNotes(
  ownerNotes: ShareBooklet["ownerNotes"],
): string | null {
  if (!ownerNotes) return null;
  const parts: string[] = [];
  if (ownerNotes.intro) parts.push(ownerNotes.intro);
  for (const entry of ownerNotes.entries ?? []) {
    parts.push(`${entry.title}\n${entry.body}`);
  }
  return parts.length > 0 ? parts.join("\n\n") : null;
}

export function countBookletImportRows(booklet: ShareBooklet): number {
  let rows = 1; // the new property
  rows += booklet.rooms.length;
  rows += booklet.rooms.reduce((total, room) => total + (room.design?.changes?.length ?? 0), 0);
  rows += booklet.metrics.length;
  rows += booklet.metrics.reduce((total, metric) => total + metric.readings.length, 0);
  if (booklet.ownerNotes) {
    rows += 1;
    rows += booklet.ownerNotes.entries?.length ?? 0;
  }
  return rows;
}

async function uniquePropertySlug(tx: Tx, name: string): Promise<string> {
  const slugTaken = async (slug: string): Promise<boolean> => {
    const rows = await tx
      .select({ id: properties.id })
      .from(properties)
      .where(eq(properties.slug, slug))
      .limit(1);
    return rows.length > 0;
  };

  const base = slugifyPropertyName(name);
  if (!(await slugTaken(base))) return base;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `${base}-${ulid().toLowerCase().slice(-10)}`;
    if (!(await slugTaken(candidate))) return candidate;
  }
  throw new ConflictError("We couldn't find a unique slug for that property name.");
}

/**
 * Imports a validated v1 share booklet as a brand-new property. The operation
 * is admin-only (matching property creation), validates the complete booklet
 * including semantic and private-field checks before any writes, and applies
 * every row inside one transaction so a failure leaves nothing behind.
 *
 * Source database identifiers and refs are never reused; a fresh slug and ids
 * are generated. Duplicate source names are allowed: importing the same booklet
 * more than once creates separate houses with unique slugs instead of merging
 * or overwriting records.
 */
export async function importBookletAsNewHouse(
  actor: Actor,
  input: unknown,
): Promise<BookletImportResult> {
  assertScopes(actor, [
    "write:property",
    "write:property_member",
    "write:category",
    "write:room",
    "write:room_change",
    "write:metric",
    "write:metric_reading",
  ]);
  if (!actor.isAdmin) {
    throw new ForbiddenError("Only app admins can import a booklet as a new property.");
  }

  const validation = validateShareBooklet(input);
  if (!validation.ok) {
    const firstMessage =
      Object.values(validation.issues)[0]?.[0] ?? "That booklet isn't valid.";
    throw new ValidationError(firstMessage, validation.issues);
  }
  const booklet = validation.booklet;

  const totalRows = countBookletImportRows(booklet);
  if (totalRows > config.IMPORT_MAX_ROWS) {
    throw new ValidationError(
      `This booklet has more than the import limit of ${config.IMPORT_MAX_ROWS} rows.`,
    );
  }

  const source = booklet.manifest.sourceProperty;
  const notes = formatImportedOwnerNotes(booklet.ownerNotes);

  const counts: BookletImportCounts = {
    rooms: booklet.rooms.length,
    roomChanges: 0,
    metrics: booklet.metrics.length,
    metricReadings: 0,
    ownerNoteEntries: booklet.ownerNotes?.entries?.length ?? 0,
    ownerNotesImported: notes !== null,
  };

  return db.transaction(async (tx) => {
    const slug = await uniquePropertySlug(tx, source.name);
    const insertedProperty = await tx
      .insert(properties)
      .values({
        slug,
        name: source.name,
        kind: source.kind,
        addressLine1: source.addressLine1,
        addressLine2: source.addressLine2,
        city: source.city,
        region: source.region,
        postalCode: source.postalCode,
        country: source.country,
        timezone: source.timezone,
        currency: source.currency,
        notes,
        createdBy: actor.userId,
      })
      .returning();
    const property = insertedProperty[0];
    if (!property) throw new Error("Property insert returned no row");

    await tx.insert(propertyMembers).values({
      propertyId: property.id,
      userId: actor.userId,
      role: "owner",
      createdBy: actor.userId,
    });

    await tx
      .insert(itemCategories)
      .values(
        DEFAULT_CATEGORY_NAMES.map((name, index) => ({
          propertyId: property.id,
          name,
          sortOrder: index,
        })),
      )
      .onConflictDoNothing();

    for (const [index, room] of booklet.rooms.entries()) {
      const insertedRoom = await tx
        .insert(rooms)
        .values({
          propertyId: property.id,
          name: room.name,
          roomType: room.roomType,
          notes: room.design?.notes ?? null,
          paintColor: room.design?.paintColor ?? null,
          paintColorHex: room.design?.paintColorHex ?? null,
          paintBrand: room.design?.paintBrand ?? null,
          paintFinish: room.design?.paintFinish ?? null,
          paintCode: room.design?.paintCode ?? null,
          sortOrder: index,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: rooms.id });
      const roomId = insertedRoom[0]?.id;
      if (!roomId) throw new Error("Room insert returned no row");

      const changes = room.design?.changes ?? [];
      if (changes.length > 0) {
        await tx.insert(roomChanges).values(
          changes.map((change) => ({
            propertyId: property.id,
            roomId,
            title: change.title,
            description: change.description,
            status: change.status,
            projectId: null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })),
        );
        counts.roomChanges += changes.length;
      }
    }

    for (const metric of booklet.metrics) {
      const insertedMetric = await tx
        .insert(metrics)
        .values({
          propertyId: property.id,
          name: metric.name,
          description: metric.description,
          kind: metric.kind,
          unit: metric.unit,
          category: metric.category,
          aggregation: metric.aggregation,
          targetValue: metric.targetValue === null ? null : String(metric.targetValue),
          isActive: true,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: metrics.id });
      const metricId = insertedMetric[0]?.id;
      if (!metricId) throw new Error("Metric insert returned no row");

      if (metric.readings.length > 0) {
        await tx.insert(metricReadings).values(
          metric.readings.map((reading) => ({
            propertyId: property.id,
            metricId,
            value: String(reading.value),
            recordedOn: reading.recordedOn,
            notes: reading.notes,
            createdBy: actor.userId,
          })),
        );
        counts.metricReadings += metric.readings.length;
      }
    }

    await tx.insert(auditEvents).values([
      {
        propertyId: null,
        actorId: actor.userId,
        action: "property.create",
        entityType: "property",
        entityId: property.id,
        diff: { slug: property.slug, name: property.name, kind: property.kind, source: "share_booklet" },
      },
      {
        propertyId: property.id,
        actorId: actor.userId,
        action: "share_booklet.import",
        entityType: "share_booklet",
        entityId: booklet.manifest.bookletId,
        diff: {
          propertyId: property.id,
          bookletId: booklet.manifest.bookletId,
          schemaVersion: booklet.schemaVersion,
          counts,
        },
      },
    ]);

    return { property, counts };
  });
}
