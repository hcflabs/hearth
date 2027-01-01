import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import {
  shareBooklets,
  type BookletOwnerNotes,
  type BookletOwnerNoteEntry,
} from "@/server/db/schema/booklets";
import { metricReadings, metrics } from "@/server/db/schema/metrics";
import { properties } from "@/server/db/schema/properties";
import {
  roomChanges,
  rooms,
  type RoomChangeStatus,
  type RoomType,
} from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import {
  parseShareBooklet,
  redactMetricForBooklet,
  redactOwnerNotesForBooklet,
  redactPropertyMetadata,
  redactRoomForBooklet,
  SHARE_BOOKLET_EXCLUDED_CATEGORIES,
  SHARE_BOOKLET_KIND,
  SHARE_BOOKLET_REDACTION_POLICY_VERSION,
  SHARE_BOOKLET_SCHEMA_VERSION,
  SHAREABLE_DESIGN_FIELDS,
  validateShareBooklet,
  type ShareBooklet,
  type ShareBookletDesignField,
} from "@/server/validation/share-booklet";
import { HEARTH_VERSION } from "@/server/version";
import { renderShareBookletPdf } from "@/lib/booklets-pdf";
import { writeAudit } from "./audit";
import { requirePropertyAccess } from "./authorization";

export interface BookletDraftView {
  id: string;
  propertyId: string;
  title: string;
  locale: string;
  roomIds: string[];
  roomDesignFields: ShareBookletDesignField[];
  metricIds: string[];
  includeOwnerNotes: boolean;
  ownerNotes: BookletOwnerNotes | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BookletSourceRoomChange {
  title: string;
  description: string | null;
  status: RoomChangeStatus;
}

export interface BookletSourceRoom {
  id: string;
  name: string;
  roomType: RoomType;
  notes: string | null;
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand: string | null;
  paintFinish: string | null;
  paintCode: string | null;
  changes: BookletSourceRoomChange[];
}

export interface BookletSourceMetric {
  id: string;
  name: string;
  description: string | null;
  kind: "measurement" | "currency" | "count" | "ratio";
  unit: string;
  category: string | null;
  aggregation: "sum" | "avg" | "last" | "max" | "min";
  targetValue: number | null;
}

export interface BookletSource {
  property: ShareBooklet["manifest"]["sourceProperty"];
  rooms: BookletSourceRoom[];
  metrics: BookletSourceMetric[];
}

export type BookletPreviewResult =
  | { ok: true; booklet: ShareBooklet }
  | { ok: false; issues: Record<string, string[]> };

export interface CreateBookletDraftData {
  title: string;
  locale?: string;
  roomIds?: string[];
  roomDesignFields?: ShareBookletDesignField[];
  metricIds?: string[];
  includeOwnerNotes?: boolean;
  ownerNotes?: {
    intro?: string | null;
    entries?: BookletOwnerNoteEntry[];
  } | null;
}

export interface UpdateBookletDraftData {
  title?: string;
  locale?: string;
  roomIds?: string[];
  roomDesignFields?: ShareBookletDesignField[];
  metricIds?: string[];
  includeOwnerNotes?: boolean;
  ownerNotes?: {
    intro?: string | null;
    entries?: BookletOwnerNoteEntry[];
  } | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type BookletRow = typeof shareBooklets.$inferSelect;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function uniqueStrings(values: readonly string[] | undefined): string[] {
  return Array.from(new Set(values ?? []));
}

function normalizeDesignFields(
  fields: readonly ShareBookletDesignField[] | undefined,
): ShareBookletDesignField[] {
  const chosen = new Set(fields ?? []);
  return SHAREABLE_DESIGN_FIELDS.filter((field) => chosen.has(field));
}

function normalizeOwnerNotes(
  notes:
    | {
        intro?: string | null;
        entries?: BookletOwnerNoteEntry[];
      }
    | null
    | undefined,
): BookletOwnerNotes | null {
  if (!notes) return null;
  const intro = typeof notes.intro === "string" && notes.intro.trim() !== "" ? notes.intro.trim() : undefined;
  const entries = (notes.entries ?? [])
    .map((entry) => ({ title: entry.title.trim(), body: entry.body.trim() }))
    .filter((entry) => entry.title !== "" && entry.body !== "");
  if (!intro && entries.length === 0) return null;
  return {
    ...(intro ? { intro } : {}),
    ...(entries.length > 0 ? { entries } : {}),
  };
}

function toDraftView(row: BookletRow): BookletDraftView {
  return {
    id: row.id,
    propertyId: row.propertyId,
    title: row.title,
    locale: row.locale,
    roomIds: row.roomIds,
    roomDesignFields: row.roomDesignFields,
    metricIds: row.metricIds,
    includeOwnerNotes: row.includeOwnerNotes,
    ownerNotes: row.ownerNotes ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function assertSelectionReferences(
  propertyId: string,
  selection: {
    roomIds: readonly string[];
    roomDesignFields: readonly ShareBookletDesignField[];
    metricIds: readonly string[];
  },
): Promise<void> {
  const issues: Record<string, string[]> = {};
  if (selection.roomIds.length === 0 && selection.roomDesignFields.length > 0) {
    issues.roomDesignFields = ["Select a room before choosing room-design details."];
  }

  if (selection.roomIds.length > 0) {
    const found = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(
        and(
          eq(rooms.propertyId, propertyId),
          inArray(rooms.id, [...selection.roomIds]),
          isNull(rooms.archivedAt),
        ),
      );
    const foundIds = new Set(found.map((row) => row.id));
    if (selection.roomIds.some((id) => !foundIds.has(id))) {
      issues.roomIds = [
        "One or more selected rooms aren't available on this property. Refresh the list and try again.",
      ];
    }
  }

  if (selection.metricIds.length > 0) {
    const found = await db
      .select({ id: metrics.id })
      .from(metrics)
      .where(
        and(
          eq(metrics.propertyId, propertyId),
          inArray(metrics.id, [...selection.metricIds]),
          isNull(metrics.archivedAt),
        ),
      );
    const foundIds = new Set(found.map((row) => row.id));
    if (selection.metricIds.some((id) => !foundIds.has(id))) {
      issues.metricIds = [
        "One or more selected metrics aren't available on this property. Refresh the list and try again.",
      ];
    }
  }

  if (Object.keys(issues).length > 0) {
    throw new ValidationError(Object.values(issues)[0]?.[0] ?? "Check the selected items.", issues);
  }
}

async function findBookletRow(propertyId: string, bookletId: string): Promise<BookletRow> {
  if (!isUuid(bookletId)) throw new NotFoundError("We couldn't find that booklet.");
  const rows = await db
    .select()
    .from(shareBooklets)
    .where(
      and(
        eq(shareBooklets.id, bookletId),
        eq(shareBooklets.propertyId, propertyId),
        isNull(shareBooklets.archivedAt),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find that booklet.");
  return row;
}

function auditDiff(row: BookletRow): Record<string, unknown> {
  return {
    title: row.title,
    roomCount: row.roomIds.length,
    metricCount: row.metricIds.length,
    roomDesignFields: row.roomDesignFields,
    includeOwnerNotes: row.includeOwnerNotes,
  };
}

/**
 * Lists the shareable source material a booklet can draw from: property
 * metadata, rooms (with their shareable design fields and active changes),
 * and metrics. Only allowlisted fields are returned — never raw property
 * notes, ownership, timestamps, slugs, or storage/account data.
 */
export async function getBookletSource(actor: Actor, propertyId: string): Promise<BookletSource> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const propertyRows = await db
    .select()
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  const property = propertyRows[0];
  if (!property) throw new NotFoundError("We couldn't find that property.");

  const roomRows = await db
    .select()
    .from(rooms)
    .where(and(eq(rooms.propertyId, propertyId), isNull(rooms.archivedAt)))
    .orderBy(asc(rooms.sortOrder), asc(rooms.name));
  const roomIds = roomRows.map((room) => room.id);

  const changeRows = roomIds.length
    ? await db
        .select()
        .from(roomChanges)
        .where(
          and(
            eq(roomChanges.propertyId, propertyId),
            inArray(roomChanges.roomId, roomIds),
            isNull(roomChanges.archivedAt),
          ),
        )
        .orderBy(asc(roomChanges.createdAt), asc(roomChanges.id))
    : [];
  const changesByRoom = new Map<string, BookletSourceRoomChange[]>();
  for (const change of changeRows) {
    const bucket = changesByRoom.get(change.roomId) ?? [];
    bucket.push({ title: change.title, description: change.description, status: change.status });
    changesByRoom.set(change.roomId, bucket);
  }

  const metricRows = await db
    .select()
    .from(metrics)
    .where(and(eq(metrics.propertyId, propertyId), isNull(metrics.archivedAt)))
    .orderBy(asc(metrics.name));

  return {
    property: redactPropertyMetadata(property) as ShareBooklet["manifest"]["sourceProperty"],
    rooms: roomRows.map((room) => ({
      id: room.id,
      name: room.name,
      roomType: room.roomType,
      notes: room.notes,
      paintColor: room.paintColor,
      paintColorHex: room.paintColorHex,
      paintBrand: room.paintBrand,
      paintFinish: room.paintFinish,
      paintCode: room.paintCode,
      changes: changesByRoom.get(room.id) ?? [],
    })),
    metrics: metricRows.map((metric) => ({
      id: metric.id,
      name: metric.name,
      description: metric.description,
      kind: metric.kind,
      unit: metric.unit,
      category: metric.category,
      aggregation: metric.aggregation,
      targetValue: metric.targetValue === null ? null : Number(metric.targetValue),
    })),
  };
}

export async function listBookletDrafts(
  actor: Actor,
  propertyId: string,
): Promise<BookletDraftView[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  const rows = await db
    .select()
    .from(shareBooklets)
    .where(and(eq(shareBooklets.propertyId, propertyId), isNull(shareBooklets.archivedAt)))
    .orderBy(desc(shareBooklets.updatedAt), desc(shareBooklets.createdAt));
  return rows.map(toDraftView);
}

export async function getBookletDraft(
  actor: Actor,
  propertyId: string,
  bookletId: string,
): Promise<BookletDraftView> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  const row = await findBookletRow(propertyId, bookletId);
  return toDraftView(row);
}

export async function createBookletDraft(
  actor: Actor,
  propertyId: string,
  input: CreateBookletDraftData,
): Promise<BookletDraftView> {
  await requirePropertyAccess(actor, propertyId, "editor", "write");

  const roomIds = uniqueStrings(input.roomIds);
  const roomDesignFields = normalizeDesignFields(input.roomDesignFields);
  const metricIds = uniqueStrings(input.metricIds);
  const includeOwnerNotes = input.includeOwnerNotes ?? false;
  const ownerNotes = normalizeOwnerNotes(input.ownerNotes);

  await assertSelectionReferences(propertyId, { roomIds, roomDesignFields, metricIds });

  const inserted = await db
    .insert(shareBooklets)
    .values({
      propertyId,
      title: input.title.trim(),
      locale: input.locale ?? "en-US",
      roomIds,
      roomDesignFields,
      metricIds,
      includeOwnerNotes,
      ownerNotes,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning();
  const row = inserted[0];
  if (!row) throw new Error("Booklet draft was not created.");

  await writeAudit(actor, {
    propertyId,
    action: "share_booklet.create",
    entityType: "share_booklet",
    entityId: row.id,
    diff: auditDiff(row),
  });
  return toDraftView(row);
}

export async function updateBookletDraft(
  actor: Actor,
  propertyId: string,
  bookletId: string,
  input: UpdateBookletDraftData,
): Promise<BookletDraftView> {
  await requirePropertyAccess(actor, propertyId, "editor", "write");
  const existing = await findBookletRow(propertyId, bookletId);

  const roomIds = input.roomIds !== undefined ? uniqueStrings(input.roomIds) : existing.roomIds;
  let roomDesignFields =
    input.roomDesignFields !== undefined
      ? normalizeDesignFields(input.roomDesignFields)
      : existing.roomDesignFields;
  if (roomIds.length === 0) roomDesignFields = [];
  const metricIds = input.metricIds !== undefined ? uniqueStrings(input.metricIds) : existing.metricIds;
  const includeOwnerNotes = input.includeOwnerNotes ?? existing.includeOwnerNotes;
  const ownerNotes =
    input.ownerNotes !== undefined ? normalizeOwnerNotes(input.ownerNotes) : existing.ownerNotes;
  const title = input.title !== undefined ? input.title.trim() : existing.title;
  const locale = input.locale ?? existing.locale;

  await assertSelectionReferences(propertyId, { roomIds, roomDesignFields, metricIds });

  const updated = await db
    .update(shareBooklets)
    .set({
      title,
      locale,
      roomIds,
      roomDesignFields,
      metricIds,
      includeOwnerNotes,
      ownerNotes,
      updatedBy: actor.userId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(shareBooklets.id, existing.id),
        eq(shareBooklets.propertyId, propertyId),
        isNull(shareBooklets.archivedAt),
      ),
    )
    .returning();
  const row = updated[0];
  if (!row) throw new NotFoundError("We couldn't find that booklet.");

  await writeAudit(actor, {
    propertyId,
    action: "share_booklet.update",
    entityType: "share_booklet",
    entityId: row.id,
    diff: auditDiff(row),
  });
  return toDraftView(row);
}

function draftFromInput(
  propertyId: string,
  input: {
    title?: string;
    locale?: string;
    roomIds?: string[];
    roomDesignFields?: ShareBookletDesignField[];
    metricIds?: string[];
    includeOwnerNotes?: boolean;
    ownerNotes?: {
      intro?: string | null;
      entries?: BookletOwnerNoteEntry[];
    } | null;
  },
): BookletRow {
  const now = new Date();
  return {
    id: randomUUID(),
    propertyId,
    title: input.title?.trim() || "Share booklet preview",
    locale: input.locale ?? "en-US",
    roomIds: uniqueStrings(input.roomIds),
    roomDesignFields: normalizeDesignFields(input.roomDesignFields),
    metricIds: uniqueStrings(input.metricIds),
    includeOwnerNotes: input.includeOwnerNotes ?? false,
    ownerNotes: normalizeOwnerNotes(input.ownerNotes),
    createdBy: null,
    updatedBy: null,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
  };
}

async function composeBooklet(
  draft: BookletRow,
  exportedAt: Date,
): Promise<BookletPreviewResult> {
  const issues: Record<string, string[]> = {};

  const propertyRows = await db
    .select()
    .from(properties)
    .where(eq(properties.id, draft.propertyId))
    .limit(1);
  const property = propertyRows[0];
  if (!property) {
    return { ok: false, issues: { property: ["This property is no longer available."] } };
  }

  const selectedRoomIds = draft.roomIds;
  const roomRows = selectedRoomIds.length
    ? await db
        .select()
        .from(rooms)
        .where(
          and(
            eq(rooms.propertyId, draft.propertyId),
            inArray(rooms.id, selectedRoomIds),
            isNull(rooms.archivedAt),
          ),
        )
    : [];
  const roomById = new Map(roomRows.map((room) => [room.id, room]));
  if (selectedRoomIds.some((id) => !roomById.has(id))) {
    issues.roomIds = [
      "One or more selected rooms aren't available on this property anymore. Refresh the room list and update the draft.",
    ];
  }

  const selectedMetricIds = draft.metricIds;
  const metricRows = selectedMetricIds.length
    ? await db
        .select()
        .from(metrics)
        .where(
          and(
            eq(metrics.propertyId, draft.propertyId),
            inArray(metrics.id, selectedMetricIds),
            isNull(metrics.archivedAt),
          ),
        )
    : [];
  const metricById = new Map(metricRows.map((metric) => [metric.id, metric]));
  if (selectedMetricIds.some((id) => !metricById.has(id))) {
    issues.metricIds = [
      "One or more selected metrics aren't available on this property anymore. Refresh the metric list and update the draft.",
    ];
  }

  if (Object.keys(issues).length > 0) return { ok: false, issues };

  const resolvedRooms = selectedRoomIds
    .map((id) => roomById.get(id))
    .filter((room): room is NonNullable<typeof room> => Boolean(room));
  const resolvedMetrics = selectedMetricIds
    .map((id) => metricById.get(id))
    .filter((metric): metric is NonNullable<typeof metric> => Boolean(metric));

  const changeRows = selectedRoomIds.length
    ? await db
        .select()
        .from(roomChanges)
        .where(
          and(
            eq(roomChanges.propertyId, draft.propertyId),
            inArray(roomChanges.roomId, selectedRoomIds),
            isNull(roomChanges.archivedAt),
          ),
        )
        .orderBy(asc(roomChanges.createdAt), asc(roomChanges.id))
    : [];
  const changesByRoom = new Map<string, typeof changeRows>();
  for (const change of changeRows) {
    const bucket = changesByRoom.get(change.roomId) ?? [];
    bucket.push(change);
    changesByRoom.set(change.roomId, bucket);
  }

  const readingRows = selectedMetricIds.length
    ? await db
        .select()
        .from(metricReadings)
        .where(
          and(
            eq(metricReadings.propertyId, draft.propertyId),
            inArray(metricReadings.metricId, selectedMetricIds),
          ),
        )
        .orderBy(asc(metricReadings.recordedOn), asc(metricReadings.createdAt), asc(metricReadings.id))
    : [];
  const readingsByMetric = new Map<string, typeof readingRows>();
  for (const reading of readingRows) {
    const bucket = readingsByMetric.get(reading.metricId) ?? [];
    bucket.push(reading);
    readingsByMetric.set(reading.metricId, bucket);
  }

  const effectiveDesignFields =
    resolvedRooms.length === 0
      ? []
      : SHAREABLE_DESIGN_FIELDS.filter((field) => draft.roomDesignFields.includes(field));

  const ownerNotes = draft.includeOwnerNotes
    ? redactOwnerNotesForBooklet((draft.ownerNotes ?? {}) as Record<string, unknown>)
    : undefined;

  const rawBooklet: Record<string, unknown> = {
    schemaVersion: SHARE_BOOKLET_SCHEMA_VERSION,
    kind: SHARE_BOOKLET_KIND,
    manifest: {
      bookletId: draft.id,
      title: draft.title,
      createdAt: draft.createdAt.toISOString(),
      locale: draft.locale,
      sourceProperty: redactPropertyMetadata(property as unknown as Record<string, unknown>),
      selection: {
        roomCount: resolvedRooms.length,
        metricCount: resolvedMetrics.length,
        roomDesignFields: effectiveDesignFields,
        includeOwnerNotes: draft.includeOwnerNotes,
      },
      redaction: {
        policyVersion: SHARE_BOOKLET_REDACTION_POLICY_VERSION,
        mode: "omit",
        excludedCategories: [...SHARE_BOOKLET_EXCLUDED_CATEGORIES],
      },
    },
    rooms: resolvedRooms.map((room, index) =>
      redactRoomForBooklet(
        `room-${index + 1}`,
        room as unknown as Record<string, unknown>,
        (changesByRoom.get(room.id) ?? []) as unknown as Record<string, unknown>[],
        effectiveDesignFields,
      ),
    ),
    metrics: resolvedMetrics.map((metric, index) =>
      redactMetricForBooklet(
        `metric-${index + 1}`,
        metric as unknown as Record<string, unknown>,
        (readingsByMetric.get(metric.id) ?? []) as unknown as Record<string, unknown>[],
      ),
    ),
    exportMetadata: {
      format: "json",
      exportedAt: exportedAt.toISOString(),
      generator: { name: "hearth", version: HEARTH_VERSION },
    },
  };
  if (ownerNotes !== undefined) rawBooklet.ownerNotes = ownerNotes;

  const result = validateShareBooklet(rawBooklet);
  if (!result.ok) return { ok: false, issues: result.issues };
  return { ok: true, booklet: result.booklet };
}

/**
 * Builds and validates a booklet from an unsaved selection for the preview
 * step. Content problems (empty selection, missing owner notes, unavailable
 * references) come back as `issues` rather than throwing, so the workflow can
 * show what needs fixing.
 */
export async function previewBooklet(
  actor: Actor,
  propertyId: string,
  input: {
    title?: string;
    locale?: string;
    roomIds?: string[];
    roomDesignFields?: ShareBookletDesignField[];
    metricIds?: string[];
    includeOwnerNotes?: boolean;
    ownerNotes?: {
      intro?: string | null;
      entries?: BookletOwnerNoteEntry[];
    } | null;
  },
): Promise<BookletPreviewResult> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  const draft = draftFromInput(propertyId, input);
  return composeBooklet(draft, new Date());
}

/** Builds and validates a booklet from a saved draft for preview. */
export async function previewBookletDraft(
  actor: Actor,
  propertyId: string,
  bookletId: string,
): Promise<BookletPreviewResult> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  const row = await findBookletRow(propertyId, bookletId);
  return composeBooklet(row, new Date());
}

/**
 * Builds the final validated share-booklet document from a saved draft. This
 * is the shared output hook for both export formats (JSON serialization and
 * PDF rendering): no export path should read source rows directly.
 */
export async function buildShareBookletForExport(
  actor: Actor,
  propertyId: string,
  bookletId: string,
): Promise<ShareBooklet> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  const row = await findBookletRow(propertyId, bookletId);
  const now = new Date();
  const result = await composeBooklet(row, now);
  if (!result.ok) {
    const firstMessage = Object.values(result.issues)[0]?.[0] ?? "This booklet isn't ready to export yet.";
    throw new ValidationError(firstMessage, result.issues);
  }
  return parseShareBooklet(result.booklet);
}

/**
 * Builds the validated booklet document for JSON download and records the
 * export in the property audit trail. Only the redacted, schema-validated
 * document is ever serialized; source rows are never dumped directly.
 */
export async function exportBookletJson(
  actor: Actor,
  propertyId: string,
  bookletId: string,
): Promise<ShareBooklet> {
  const booklet = await buildShareBookletForExport(actor, propertyId, bookletId);
  await writeAudit(actor, {
    propertyId,
    action: "share_booklet.export",
    entityType: "share_booklet",
    entityId: bookletId,
    diff: {
      format: "json",
      schemaVersion: booklet.schemaVersion,
      title: booklet.manifest.title,
      roomCount: booklet.manifest.selection.roomCount,
      metricCount: booklet.manifest.selection.metricCount,
      includeOwnerNotes: booklet.manifest.selection.includeOwnerNotes,
    },
  });
  return booklet;
}

export interface BookletPdfExport {
  pdf: Buffer;
  booklet: ShareBooklet;
}

/**
 * Renders the validated, redacted booklet as a print-safe PDF and records the
 * export in the audit trail. The PDF renderer consumes only the shared
 * `buildShareBookletForExport` document, so selection and redaction match the
 * JSON export exactly.
 */
export async function exportBookletPdf(
  actor: Actor,
  propertyId: string,
  bookletId: string,
): Promise<BookletPdfExport> {
  const booklet = await buildShareBookletForExport(actor, propertyId, bookletId);
  const pdf = await renderShareBookletPdf(booklet);
  await writeAudit(actor, {
    propertyId,
    action: "share_booklet.export",
    entityType: "share_booklet",
    entityId: bookletId,
    diff: {
      format: "pdf",
      schemaVersion: booklet.schemaVersion,
      title: booklet.manifest.title,
      roomCount: booklet.manifest.selection.roomCount,
      metricCount: booklet.manifest.selection.metricCount,
      includeOwnerNotes: booklet.manifest.selection.includeOwnerNotes,
    },
  });
  return { pdf, booklet };
}
