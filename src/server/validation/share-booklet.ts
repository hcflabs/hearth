import { z } from "zod";
import { ValidationError } from "@/server/http/errors";

/**
 * Share-booklet contract (schemaVersion 1).
 *
 * A share booklet is a deliberately narrow, redacted snapshot of a property
 * for the next owners. It is a separate format from the full export bundle:
 * only explicitly selected rooms, room-design fields, metrics, and owner notes
 * are carried, and every field is allowlisted. See docs/share-booklet-schema.md
 * for the field classification, privacy rules, and import mapping.
 */
export const SHARE_BOOKLET_KIND = "hearth.share-booklet" as const;
export const SHARE_BOOKLET_SCHEMA_VERSION = 1 as const;
export const SHARE_BOOKLET_REDACTION_POLICY_VERSION = "1" as const;

export const MAX_BOOKLET_ROOMS = 100;
export const MAX_BOOKLET_METRICS = 100;
export const MAX_BOOKLET_ROOM_CHANGES = 50;
export const MAX_BOOKLET_METRIC_READINGS = 2000;
export const MAX_BOOKLET_OWNER_NOTE_ENTRIES = 100;

/** Mirrors `properties.kind` values. */
const propertyKindSchema = z.enum([
  "primary_residence",
  "rental",
  "secondary",
  "land",
  "storage",
  "vehicle",
  "other",
]);

/**
 * Mirrors the room-design catalog's `rooms.room_type` values in
 * `src/server/db/schema/rooms.ts`. Keep the two lists in sync.
 */
const roomTypeSchema = z.enum([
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
]);

const roomChangeStatusSchema = z.enum(["dreaming", "planned", "in_progress", "done"]);

const metricKindSchema = z.enum(["measurement", "currency", "count", "ratio"]);
const metricAggregationSchema = z.enum(["sum", "avg", "last", "max", "min"]);

/** The room-design page fields that a booklet may include, when selected. */
export const SHAREABLE_DESIGN_FIELDS = [
  "notes",
  "paintColor",
  "paintColorHex",
  "paintBrand",
  "paintFinish",
  "paintCode",
  "changes",
] as const;
export type ShareBookletDesignField = (typeof SHAREABLE_DESIGN_FIELDS)[number];

const designFieldSchema = z.enum(SHAREABLE_DESIGN_FIELDS);

/**
 * Categories that are always omitted from a booklet. The exporter reports
 * which categories were applied; the values themselves are never serialized.
 */
export const SHARE_BOOKLET_EXCLUDED_CATEGORIES = [
  "account_identity",
  "credentials_and_tokens",
  "memberships_and_invitations",
  "audit_and_security_logs",
  "internal_identifiers",
  "source_timestamps_and_ownership",
  "attachment_storage",
  "private_inventory_and_finance",
  "projects_and_datasets",
  "raw_property_notes",
] as const;
export type ShareBookletExcludedCategory = (typeof SHARE_BOOKLET_EXCLUDED_CATEGORIES)[number];

const excludedCategorySchema = z.enum(SHARE_BOOKLET_EXCLUDED_CATEGORIES);

/** Fields copied from a property row into `manifest.sourceProperty`. */
export const SHAREABLE_PROPERTY_FIELDS = [
  "name",
  "kind",
  "addressLine1",
  "addressLine2",
  "city",
  "region",
  "postalCode",
  "country",
  "timezone",
  "currency",
] as const;

/** Fields copied from a room row into a booklet room. */
export const SHAREABLE_ROOM_FIELDS = ["name", "roomType"] as const;

/** Fields copied from a room-change row into a booklet room's design snapshot. */
export const SHAREABLE_ROOM_CHANGE_FIELDS = ["title", "description", "status"] as const;

/** Fields copied from a metric row into a booklet metric. */
export const SHAREABLE_METRIC_FIELDS = [
  "name",
  "description",
  "kind",
  "unit",
  "category",
  "aggregation",
  "targetValue",
] as const;

/** Fields copied from a metric-reading row into a booklet metric. */
export const SHAREABLE_METRIC_READING_FIELDS = ["recordedOn", "value", "notes"] as const;

/** Fields copied from owner notes into a booklet. */
export const SHAREABLE_OWNER_NOTE_FIELDS = ["intro", "entries"] as const;

/** Fields copied from an owner-note entry into a booklet. */
export const SHAREABLE_OWNER_NOTE_ENTRY_FIELDS = ["title", "body"] as const;

/**
 * Source fields that must never be copied into a booklet. This is a reference
 * list for redaction review and tests; enforcement is allowlist-first in the
 * schema and `redact*` helpers below.
 */
export const PRIVATE_SOURCE_FIELDS = [
  // Account, auth, sessions, and tokens. User-account display names are
  // intentionally not a booklet field; `name` in the booklet refers to a
  // property, room, or metric name.
  "id",
  "userId",
  "email",
  "emailVerified",
  "image",
  "role",
  "banned",
  "banReason",
  "banExpires",
  "password",
  "passwordHash",
  "token",
  "tokenHash",
  "tokenPrefix",
  "sessionToken",
  "accessToken",
  "refreshToken",
  "idToken",
  "accountId",
  "providerId",
  "twoFactorSecret",
  "totpSecret",
  "scopes",
  // Memberships, invitations, and audit/security metadata.
  "propertyMembers",
  "invitedBy",
  "inviteToken",
  "expiresAt",
  "actorId",
  "ipAddress",
  "userAgent",
  "auditEvents",
  "diff",
  // Internal identifiers and routing keys.
  "propertyId",
  "roomId",
  "locationId",
  "metricId",
  "readingId",
  "datasetId",
  "rowId",
  "projectId",
  "attachmentId",
  "entityId",
  "externalId",
  "slug",
  // Source-row ownership and lifecycle timestamps.
  "createdBy",
  "updatedBy",
  "createdAt",
  "updatedAt",
  "archivedAt",
  // Attachment storage internals.
  "storageKey",
  "thumbnailStorageKey",
  "uploadedBy",
  "downloadUrl",
  "archivePath",
  // Inventory, finance, and loan details not carried by the booklet schema.
  "serialNumber",
  "barcode",
  "assetTag",
  "purchaseCostCents",
  "currentValueCents",
  "replacementCostCents",
  "insuredValueCents",
  "receiptNumber",
  "borrowerName",
  "borrowerContact",
  "customFields",
] as const;

/**
 * Keys that must not appear anywhere in a booklet because they would leak
 * source records, account data, or storage internals. `createdAt` is excluded
 * here because `manifest.createdAt` is the booklet's own generated timestamp.
 */
const FORBIDDEN_BOOKLET_FIELDS: ReadonlySet<string> = new Set([
  "id",
  "userId",
  "email",
  "emailVerified",
  "password",
  "passwordHash",
  "token",
  "tokenHash",
  "tokenPrefix",
  "sessionToken",
  "accessToken",
  "refreshToken",
  "idToken",
  "accountId",
  "providerId",
  "role",
  "banned",
  "banReason",
  "banExpires",
  "twoFactorSecret",
  "totpSecret",
  "propertyMembers",
  "invitedBy",
  "invitedByEmail",
  "inviteToken",
  "expiresAt",
  "actorId",
  "ipAddress",
  "userAgent",
  "auditEvents",
  "diff",
  "propertyId",
  "roomId",
  "locationId",
  "metricId",
  "readingId",
  "datasetId",
  "rowId",
  "projectId",
  "attachmentId",
  "entityId",
  "externalId",
  "slug",
  "createdBy",
  "updatedBy",
  "updatedAt",
  "archivedAt",
  "storageKey",
  "thumbnailStorageKey",
  "uploadedBy",
  "downloadUrl",
  "archivePath",
  "serialNumber",
  "barcode",
  "assetTag",
  "purchaseCostCents",
  "currentValueCents",
  "replacementCostCents",
  "insuredValueCents",
  "receiptNumber",
  "borrowerName",
  "borrowerContact",
  "customFields",
]);

const REF_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const LOCALE_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const MAX_NUMBER = 1_000_000_000_000;

const refSchema = z
  .string()
  .regex(REF_PATTERN, "Use a short lowercase reference like room-kitchen.");

const nullableText = (max: number) =>
  z.string().trim().max(max, "That text is a little too long.").nullable();

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-01-31.")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "That date doesn't look right.");

const metricValueSchema = z
  .number()
  .refine((value) => Number.isFinite(value), "Use a finite number.")
  .min(-MAX_NUMBER, "That number is out of range.")
  .max(MAX_NUMBER, "That number is out of range.");

const sourcePropertySchema = z.strictObject({
  name: z.string().trim().min(1, "Add the property name.").max(160, "That name is a little too long."),
  kind: propertyKindSchema,
  addressLine1: nullableText(200),
  addressLine2: nullableText(200),
  city: nullableText(120),
  region: nullableText(120),
  postalCode: nullableText(32),
  country: nullableText(80),
  timezone: nullableText(100),
  currency: z
    .string()
    .trim()
    .regex(CURRENCY_PATTERN, "Use a three-letter uppercase currency code like USD."),
});

const selectionSchema = z.strictObject({
  roomCount: z.number().int().min(0).max(MAX_BOOKLET_ROOMS),
  metricCount: z.number().int().min(0).max(MAX_BOOKLET_METRICS),
  roomDesignFields: z
    .array(designFieldSchema)
    .max(SHAREABLE_DESIGN_FIELDS.length, "That's more design fields than exist.")
    .refine((fields) => new Set(fields).size === fields.length, "Choose each room design field once."),
  includeOwnerNotes: z.boolean(),
});

const redactionSchema = z.strictObject({
  policyVersion: z.literal(SHARE_BOOKLET_REDACTION_POLICY_VERSION),
  mode: z.literal("omit"),
  excludedCategories: z
    .array(excludedCategorySchema)
    .min(1, "List at least one excluded category.")
    .max(SHARE_BOOKLET_EXCLUDED_CATEGORIES.length)
    .refine((categories) => new Set(categories).size === categories.length, "List each category once."),
});

const manifestSchema = z.strictObject({
  bookletId: z.uuid("Use a UUID for the booklet id."),
  title: z.string().trim().min(1, "Give this booklet a title.").max(200, "That title is a little too long."),
  createdAt: z.iso.datetime({ offset: true }),
  locale: z.string().regex(LOCALE_PATTERN, "Use a locale like en-US."),
  sourceProperty: sourcePropertySchema,
  selection: selectionSchema,
  redaction: redactionSchema,
});

const roomChangeSchema = z.strictObject({
  title: z.string().trim().min(1, "Add a title for the change.").max(160, "That title is a little too long."),
  description: nullableText(5000),
  status: roomChangeStatusSchema,
});

const roomDesignSchema = z
  .strictObject({
    notes: nullableText(5000).optional(),
    paintColor: nullableText(120).optional(),
    paintColorHex: z
      .string()
      .trim()
      .regex(HEX_COLOR_PATTERN, "Use a six-digit hex colour like #A7B39A.")
      .nullable()
      .optional(),
    paintBrand: nullableText(120).optional(),
    paintFinish: nullableText(120).optional(),
    paintCode: nullableText(64).optional(),
    changes: z
      .array(roomChangeSchema)
      .max(MAX_BOOKLET_ROOM_CHANGES, "That's a lot of changes for one room.")
      .optional(),
  })
  .refine((design) => Object.keys(design).length > 0, "A room design section can't be empty.");

const roomSchema = z.strictObject({
  ref: refSchema,
  name: z.string().trim().min(1, "Give this room a name.").max(120, "That room name is a little too long."),
  roomType: roomTypeSchema,
  design: roomDesignSchema.optional(),
});

const metricReadingSchema = z.strictObject({
  recordedOn: dateOnlySchema,
  value: metricValueSchema,
  notes: nullableText(2000),
});

const metricSchema = z.strictObject({
  ref: refSchema,
  name: z.string().trim().min(1, "Give this metric a name.").max(200, "That metric name is a little too long."),
  description: nullableText(5000),
  kind: metricKindSchema,
  unit: z.string().trim().min(1, "Add a unit for this metric.").max(50, "That unit is a little too long."),
  category: nullableText(120),
  aggregation: metricAggregationSchema,
  targetValue: metricValueSchema.nullable(),
  readings: z
    .array(metricReadingSchema)
    .max(MAX_BOOKLET_METRIC_READINGS, "That's a lot of readings for one metric."),
});

const ownerNoteEntrySchema = z.strictObject({
  title: z.string().trim().min(1, "Give this note a title.").max(160, "That note title is a little too long."),
  body: z.string().trim().min(1, "Add the note text.").max(5000, "That note is a little too long."),
});

const ownerNotesSchema = z
  .strictObject({
    intro: z.string().trim().min(1, "That intro is empty.").max(5000).optional(),
    entries: z
      .array(ownerNoteEntrySchema)
      .max(MAX_BOOKLET_OWNER_NOTE_ENTRIES, "That's a lot of notes.")
      .optional(),
  })
  .refine(
    (notes) => Boolean(notes.intro) || (notes.entries?.length ?? 0) > 0,
    "Add an intro or at least one note.",
  );

const exportMetadataSchema = z.strictObject({
  format: z.literal("json"),
  exportedAt: z.iso.datetime({ offset: true }),
  generator: z.strictObject({
    name: z.literal("hearth"),
    version: z.string().regex(SEMVER_PATTERN, "Use a semantic version like 0.1.0."),
  }),
});

export const shareBookletSchema = z
  .strictObject({
    schemaVersion: z.literal(SHARE_BOOKLET_SCHEMA_VERSION),
    kind: z.literal(SHARE_BOOKLET_KIND),
    manifest: manifestSchema,
    rooms: z.array(roomSchema).max(MAX_BOOKLET_ROOMS, "That's a lot of rooms for one booklet."),
    metrics: z.array(metricSchema).max(MAX_BOOKLET_METRICS, "That's a lot of metrics for one booklet."),
    ownerNotes: ownerNotesSchema.optional(),
    exportMetadata: exportMetadataSchema,
  })
  .superRefine((booklet, ctx) => {
    const { selection } = booklet.manifest;

    if (selection.roomCount !== booklet.rooms.length) {
      ctx.addIssue({
        code: "custom",
        path: ["manifest", "selection", "roomCount"],
        message: `roomCount is ${selection.roomCount} but ${booklet.rooms.length} room(s) are included.`,
      });
    }

    if (selection.metricCount !== booklet.metrics.length) {
      ctx.addIssue({
        code: "custom",
        path: ["manifest", "selection", "metricCount"],
        message: `metricCount is ${selection.metricCount} but ${booklet.metrics.length} metric(s) are included.`,
      });
    }

    const hasOwnerNotes = booklet.ownerNotes !== undefined;
    if (selection.includeOwnerNotes && !hasOwnerNotes) {
      ctx.addIssue({
        code: "custom",
        path: ["ownerNotes"],
        message: "Owner notes were selected, so ownerNotes is required.",
      });
    }
    if (!selection.includeOwnerNotes && hasOwnerNotes) {
      ctx.addIssue({
        code: "custom",
        path: ["ownerNotes"],
        message: "Owner notes weren't selected, so remove ownerNotes.",
      });
    }

    if (booklet.rooms.length === 0 && booklet.metrics.length === 0 && !hasOwnerNotes) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "Add at least one room, metric, or owner note.",
      });
    }

    if (booklet.rooms.length === 0 && selection.roomDesignFields.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["manifest", "selection", "roomDesignFields"],
        message: "Room design fields were selected but no rooms are included.",
      });
    }

    const roomRefs = new Set<string>();
    booklet.rooms.forEach((room, index) => {
      if (roomRefs.has(room.ref)) {
        ctx.addIssue({
          code: "custom",
          path: ["rooms", index, "ref"],
          message: "Room references must be unique.",
        });
      }
      roomRefs.add(room.ref);

      if (room.design) {
        for (const field of Object.keys(room.design)) {
          if (!selection.roomDesignFields.includes(field as ShareBookletDesignField)) {
            ctx.addIssue({
              code: "custom",
              path: ["rooms", index, "design", field],
              message: `Room design field "${field}" wasn't selected in the manifest.`,
            });
          }
        }
      }
    });

    const metricRefs = new Set<string>();
    booklet.metrics.forEach((metric, index) => {
      if (metricRefs.has(metric.ref)) {
        ctx.addIssue({
          code: "custom",
          path: ["metrics", index, "ref"],
          message: "Metric references must be unique.",
        });
      }
      metricRefs.add(metric.ref);
    });
  });

export type ShareBooklet = z.infer<typeof shareBookletSchema>;
export type ShareBookletValidationResult =
  | { ok: true; booklet: ShareBooklet }
  | { ok: false; issues: Record<string, string[]> };

/**
 * Walks any JSON value and returns paths to keys that are private source
 * fields. Useful as defense-in-depth on top of the strict schema.
 */
export function findPrivateFieldPaths(value: unknown, path = "$"): string[] {
  const paths: string[] = [];
  const seen = new WeakSet<object>();

  const visit = (current: unknown, currentPath: string): void => {
    if (Array.isArray(current)) {
      current.forEach((item, index) => visit(item, `${currentPath}[${index}]`));
      return;
    }
    if (!current || typeof current !== "object") return;
    if (seen.has(current)) return;
    seen.add(current);

    for (const [key, child] of Object.entries(current as Record<string, unknown>)) {
      const childPath = `${currentPath}.${key}`;
      if (FORBIDDEN_BOOKLET_FIELDS.has(key)) paths.push(childPath);
      visit(child, childPath);
    }
  };

  visit(value, path);
  return paths;
}

function addIssue(issues: Record<string, string[]>, key: string, message: string): void {
  const bucket = issues[key] ?? [];
  if (!bucket.includes(message)) bucket.push(message);
  issues[key] = bucket;
}

function precheck(input: unknown): Record<string, string[]> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { form: ["That booklet couldn't be read."] };
  }
  const raw = input as Record<string, unknown>;
  const issues: Record<string, string[]> = {};

  if (raw.kind !== SHARE_BOOKLET_KIND) {
    addIssue(
      issues,
      "kind",
      `This file isn't a Hearth share booklet. Expected kind "${SHARE_BOOKLET_KIND}".`,
    );
  }
  if (typeof raw.schemaVersion !== "number" || !Number.isInteger(raw.schemaVersion)) {
    addIssue(issues, "schemaVersion", "This booklet is missing a valid schemaVersion.");
  } else if (raw.schemaVersion !== SHARE_BOOKLET_SCHEMA_VERSION) {
    addIssue(
      issues,
      "schemaVersion",
      `This booklet version isn't supported. Expected schemaVersion ${SHARE_BOOKLET_SCHEMA_VERSION}.`,
    );
  }

  return Object.keys(issues).length > 0 ? issues : null;
}

/**
 * Validates a candidate booklet against the versioned contract. Structural
 * rules come from the zod schema; cross-field selection rules live in the
 * schema's superRefine; forbidden private keys are checked across the whole
 * document. Version/kind errors are reported before structural errors so
 * import UIs can give a clear incompatible-version message.
 */
export function validateShareBooklet(input: unknown): ShareBookletValidationResult {
  const pre = precheck(input);
  if (pre) return { ok: false, issues: pre };

  const parsed = shareBookletSchema.safeParse(input);
  const issues: Record<string, string[]> = {};

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "form";
      addIssue(issues, key, issue.message);
    }
  }

  for (const path of findPrivateFieldPaths(input)) {
    addIssue(issues, path, "Private fields must not be included in a booklet.");
  }

  if (!parsed.success || Object.keys(issues).length > 0) {
    return { ok: false, issues };
  }

  return { ok: true, booklet: parsed.data };
}

/** Parses a booklet or throws a ValidationError with aggregated issues. */
export function parseShareBooklet(input: unknown): ShareBooklet {
  const result = validateShareBooklet(input);
  if (!result.ok) {
    const firstMessage =
      Object.values(result.issues)[0]?.[0] ?? "That booklet isn't valid.";
    throw new ValidationError(firstMessage, result.issues);
  }
  return result.booklet;
}

/**
 * Copies only allowlisted keys from a source record. Use this for flat
 * source rows where no value transformation is needed.
 */
export function pickShareableFields<T extends Record<string, unknown>>(
  source: T,
  fields: readonly string[],
): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(source, field) && source[field] !== undefined) {
      picked[field] = source[field];
    }
  }
  return picked;
}

type LooseRecord = Record<string, unknown>;

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function nullableNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function finiteNumberOrNaN(value: unknown): number {
  return nullableNumber(value) ?? Number.NaN;
}

/**
 * Redacts a property row down to the shareable `manifest.sourceProperty`
 * metadata. Drops record ids, slugs, notes, ownership, and lifecycle fields.
 */
export function redactPropertyMetadata(source: LooseRecord): Record<string, unknown> {
  return {
    name: asString(source.name, ""),
    kind: asString(source.kind, "other"),
    addressLine1: nullableString(source.addressLine1),
    addressLine2: nullableString(source.addressLine2),
    city: nullableString(source.city),
    region: nullableString(source.region),
    postalCode: nullableString(source.postalCode),
    country: nullableString(source.country),
    timezone: nullableString(source.timezone),
    currency: asString(source.currency, "USD").trim().toUpperCase(),
  };
}

function redactRoomChanges(changes: readonly LooseRecord[]): Record<string, unknown>[] {
  return changes.map((change) => ({
    title: asString(change.title, ""),
    description: nullableString(change.description),
    status: asString(change.status, "dreaming"),
  }));
}

/**
 * Builds a booklet room, including only the selected room-design fields.
 * Returns a plain object suitable for zod validation.
 */
export function redactRoomForBooklet(
  ref: string,
  room: LooseRecord,
  changes: readonly LooseRecord[],
  selectedDesignFields: readonly ShareBookletDesignField[],
): Record<string, unknown> {
  const selected = new Set(selectedDesignFields);
  const design: LooseRecord = {};

  const copyNullable = (field: ShareBookletDesignField): void => {
    const value = nullableString(room[field]);
    if (value !== null) design[field] = value;
  };

  if (selected.has("notes")) copyNullable("notes");
  if (selected.has("paintColor")) copyNullable("paintColor");
  if (selected.has("paintColorHex")) copyNullable("paintColorHex");
  if (selected.has("paintBrand")) copyNullable("paintBrand");
  if (selected.has("paintFinish")) copyNullable("paintFinish");
  if (selected.has("paintCode")) copyNullable("paintCode");
  if (selected.has("changes") && changes.length > 0) {
    design.changes = redactRoomChanges(changes);
  }

  const redacted: LooseRecord = {
    ref,
    name: asString(room.name, ""),
    roomType: asString(room.roomType, "other"),
  };
  if (Object.keys(design).length > 0) redacted.design = design;
  return redacted;
}

/**
 * Redacts a metric row and its readings. Numeric fields accept either numbers
 * or Drizzle's numeric strings (`"900.0000"`).
 */
export function redactMetricForBooklet(
  ref: string,
  metric: LooseRecord,
  readings: readonly LooseRecord[],
): Record<string, unknown> {
  return {
    ref,
    name: asString(metric.name, ""),
    description: nullableString(metric.description),
    kind: asString(metric.kind, ""),
    unit: asString(metric.unit, ""),
    category: nullableString(metric.category),
    aggregation: asString(metric.aggregation, ""),
    targetValue: nullableNumber(metric.targetValue),
    readings: readings.map((reading) => ({
      recordedOn: asString(reading.recordedOn, ""),
      value: finiteNumberOrNaN(reading.value),
      notes: nullableString(reading.notes),
    })),
  };
}

/** Builds the owner-notes block from explicitly selected, owner-authored text. */
export function redactOwnerNotesForBooklet(source: LooseRecord): Record<string, unknown> | undefined {
  const notes: LooseRecord = {};
  const intro = nullableString(source.intro);
  if (intro && intro.trim() !== "") notes.intro = intro;

  if (Array.isArray(source.entries)) {
    const entries = source.entries
      .filter((entry): entry is LooseRecord => Boolean(entry) && typeof entry === "object")
      .map((entry) => ({
        title: asString(entry.title, ""),
        body: asString(entry.body, ""),
      }))
      .filter((entry) => entry.title.trim() !== "" || entry.body.trim() !== "");
    if (entries.length > 0) notes.entries = entries;
  }

  return Object.keys(notes).length > 0 ? notes : undefined;
}
