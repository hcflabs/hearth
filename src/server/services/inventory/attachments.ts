import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { attachments } from "@/server/db/schema/attachments";
import type { AttachmentEntityType, AttachmentKind } from "@/server/db/schema/attachments";
import { datasetRows } from "@/server/db/schema/datasets";
import { items, itemLoans, maintenanceLogs } from "@/server/db/schema/inventory";
import { metrics } from "@/server/db/schema/metrics";
import { projects, projectExpenses, tasks } from "@/server/db/schema/projects";
import { roomChanges, rooms } from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import {
  newStorageKey,
  openStoredFileStream,
  putStoredFile,
  removeStoredFile,
  storedFileExists,
} from "@/server/storage/files";
import { stripExif } from "@/server/storage/images";
import { writeAudit } from "../audit";
import { requirePropertyAccess } from "../authorization";

export type Attachment = typeof attachments.$inferSelect;

export interface SaveUploadInput {
  propertyId: string;
  entityType: AttachmentEntityType;
  entityId: string;
  kind: AttachmentKind;
  file: File;
  caption?: string | null;
}

export interface ListAttachmentsInput {
  propertyId: string;
  entityType: AttachmentEntityType;
  entityId: string;
}

export interface ReadAttachmentResult {
  attachment: Attachment;
  stream: ReadableStream<Uint8Array>;
}

export interface UpdateAttachmentInput {
  caption?: string | null;
  isPrimary?: boolean;
}

export const ALLOWED_UPLOAD_MIME_TYPES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/json",
];

export const ATTACHMENT_ENTITY_TYPES: readonly AttachmentEntityType[] = [
  "item",
  "maintenance_log",
  "item_loan",
  "project",
  "task",
  "project_expense",
  "metric",
  "dataset_row",
  "room",
  "room_change",
];

export const ATTACHMENT_KINDS: readonly AttachmentKind[] = [
  "photo",
  "inspiration",
  "receipt",
  "manual",
  "warranty",
  "invoice",
  "other",
];

const IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_FILENAME_LENGTH = 180;
const MAX_CAPTION_LENGTH = 500;

function normalizeMimeType(type: string): string {
  return (type || "").split(";")[0]?.trim().toLowerCase() ?? "";
}

/**
 * Enforces the upload allow-list and size cap. Rejects HTML/SVG payloads,
 * unknown types, empty files, and anything over MAX_UPLOAD_MB.
 */
export function validateUpload(file: { size: number; type: string }): void {
  const type = normalizeMimeType(file.type);
  if (!ALLOWED_UPLOAD_MIME_TYPES.includes(type)) {
    throw new ValidationError(
      "That file type isn't supported. Add an image, PDF, text, CSV, or JSON file.",
      { file: ["Choose a JPG, PNG, WebP, GIF, PDF, TXT, CSV, or JSON file."] },
    );
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new ValidationError("That file looks empty. Choose a file with something in it.", {
      file: ["The file is empty."],
    });
  }

  const maxBytes = config.MAX_UPLOAD_MB * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new ValidationError(
      `That file is too large. Keep it under ${config.MAX_UPLOAD_MB} MB, or choose a smaller one.`,
      { file: [`Maximum size is ${config.MAX_UPLOAD_MB} MB.`] },
    );
  }
}

function parseEntityType(value: unknown): AttachmentEntityType {
  if (typeof value === "string" && (ATTACHMENT_ENTITY_TYPES as readonly string[]).includes(value)) {
    return value as AttachmentEntityType;
  }
  throw new ValidationError("That's not a place files can be attached to.", {
    entityType: ["Choose a supported record type."],
  });
}

function parseKind(value: unknown): AttachmentKind {
  if (typeof value === "string" && (ATTACHMENT_KINDS as readonly string[]).includes(value)) {
    return value as AttachmentKind;
  }
  throw new ValidationError("Choose what kind of file this is.", {
    kind: ["Choose photo, receipt, manual, warranty, invoice, or other."],
  });
}

function normalizeFilename(value: string): string {
  const base = (value || "")
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    ?.replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  if (!base) return "file";
  return base.length > MAX_FILENAME_LENGTH ? base.slice(-MAX_FILENAME_LENGTH) : base;
}

function normalizeCaption(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_CAPTION_LENGTH) {
    throw new ValidationError("That caption is a little too long.", {
      caption: [`Keep captions under ${MAX_CAPTION_LENGTH} characters.`],
    });
  }
  return trimmed;
}

async function lookupEntityProperty(
  entityType: AttachmentEntityType,
  entityId: string,
): Promise<string | null> {
  switch (entityType) {
    case "item": {
      const rows = await db
        .select({ propertyId: items.propertyId })
        .from(items)
        .where(eq(items.id, entityId))
        .limit(1);
      return rows[0]?.propertyId ?? null;
    }
    case "maintenance_log": {
      const rows = await db
        .select({ propertyId: maintenanceLogs.propertyId })
        .from(maintenanceLogs)
        .where(eq(maintenanceLogs.id, entityId))
        .limit(1);
      return rows[0]?.propertyId ?? null;
    }
    case "item_loan": {
      const rows = await db
        .select({ propertyId: itemLoans.propertyId })
        .from(itemLoans)
        .where(eq(itemLoans.id, entityId))
        .limit(1);
      return rows[0]?.propertyId ?? null;
    }
    case "project": {
      const rows = await db
        .select({ propertyId: projects.propertyId })
        .from(projects)
        .where(eq(projects.id, entityId))
        .limit(1);
      return rows[0]?.propertyId ?? null;
    }
    case "task": {
      const rows = await db
        .select({ propertyId: tasks.propertyId })
        .from(tasks)
        .where(eq(tasks.id, entityId))
        .limit(1);
      return rows[0]?.propertyId ?? null;
    }
    case "project_expense": {
      const rows = await db
        .select({ propertyId: projectExpenses.propertyId })
        .from(projectExpenses)
        .where(eq(projectExpenses.id, entityId))
        .limit(1);
      return rows[0]?.propertyId ?? null;
    }
    case "metric": {
      const rows = await db
        .select({ propertyId: metrics.propertyId })
        .from(metrics)
        .where(eq(metrics.id, entityId))
        .limit(1);
      return rows[0]?.propertyId ?? null;
    }
    case "dataset_row": {
      const rows = await db
        .select({ propertyId: datasetRows.propertyId })
        .from(datasetRows)
        .where(eq(datasetRows.id, entityId))
        .limit(1);
      return rows[0]?.propertyId ?? null;
    }
    case "room": {
      const rows = await db
        .select({ propertyId: rooms.propertyId })
        .from(rooms)
        .where(eq(rooms.id, entityId))
        .limit(1);
      return rows[0]?.propertyId ?? null;
    }
    case "room_change": {
      const rows = await db
        .select({ propertyId: roomChanges.propertyId })
        .from(roomChanges)
        .where(eq(roomChanges.id, entityId))
        .limit(1);
      return rows[0]?.propertyId ?? null;
    }
    default:
      return null;
  }
}

export async function assertEntityBelongsToProperty(
  entityType: AttachmentEntityType,
  entityId: string,
  propertyId: string,
): Promise<void> {
  if (!entityId || typeof entityId !== "string") {
    throw new ValidationError("Choose what this file belongs to.", {
      entityId: ["A record id is required."],
    });
  }
  const entityPropertyId = await lookupEntityProperty(entityType, entityId);
  if (!entityPropertyId || entityPropertyId !== propertyId) {
    throw new NotFoundError("We couldn't find that record in this home.");
  }
}

async function getAttachmentRow(attachmentId: string): Promise<Attachment> {
  const rows = await db
    .select()
    .from(attachments)
    .where(eq(attachments.id, attachmentId))
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find that file.");
  return row;
}

/**
 * Stores an allowed upload, verifies the owning record belongs to the property,
 * strips EXIF from images, generates a thumbnail, and records an audit event on
 * the owning record.
 */
export async function saveUpload(actor: Actor, input: SaveUploadInput): Promise<Attachment> {
  const propertyId = typeof input.propertyId === "string" ? input.propertyId.trim() : "";
  if (!propertyId) {
    throw new ValidationError("Choose a home for this file.", {
      propertyId: ["A property id is required."],
    });
  }

  const entityType = parseEntityType(input.entityType);
  const kind = parseKind(input.kind);
  const caption = normalizeCaption(input.caption);
  const filename = normalizeFilename(input.file?.name ?? "file");

  validateUpload({ size: input.file?.size ?? 0, type: input.file?.type ?? "" });

  await requirePropertyAccess(actor, propertyId, "editor", "write");
  await assertEntityBelongsToProperty(entityType, input.entityId, propertyId);

  const mimeType = normalizeMimeType(input.file.type);
  const original = Buffer.from(await input.file.arrayBuffer());
  const maxBytes = config.MAX_UPLOAD_MB * 1024 * 1024;
  if (original.length === 0) {
    throw new ValidationError("That file looks empty. Choose a file with something in it.", {
      file: ["The file is empty."],
    });
  }
  if (original.length > maxBytes) {
    throw new ValidationError(
      `That file is too large. Keep it under ${config.MAX_UPLOAD_MB} MB, or choose a smaller one.`,
      { file: [`Maximum size is ${config.MAX_UPLOAD_MB} MB.`] },
    );
  }

  const mainKey = newStorageKey(propertyId);
  const thumbnailKey = `${mainKey}.thumb`;
  let storedMimeType = mimeType;
  let storedSize = original.length;
  let thumbnailStorageKey: string | null = null;
  let wroteMain = false;

  try {
    if (IMAGE_MIME_TYPES.has(mimeType)) {
      const processed = await stripExif(original);
      storedMimeType = processed.mimeType;
      storedSize = processed.buffer.length;
      await putStoredFile(mainKey, processed.buffer);
      wroteMain = true;
      await putStoredFile(thumbnailKey, processed.thumbnail);
      thumbnailStorageKey = thumbnailKey;
    } else {
      await putStoredFile(mainKey, original);
      wroteMain = true;
    }

    const inserted = await db
      .insert(attachments)
      .values({
        propertyId,
        entityType,
        entityId: input.entityId,
        kind,
        filename,
        caption,
        mimeType: storedMimeType,
        sizeBytes: storedSize,
        storageKey: mainKey,
        thumbnailStorageKey,
        uploadedBy: actor.userId,
        isPrimary: false,
        sortOrder: 0,
      })
      .returning();

    const attachment = inserted[0];
    if (!attachment) throw new Error("Attachment insert returned no row");

    await writeAudit(actor, {
      propertyId,
      action: "attachment.create",
      entityType,
      entityId: input.entityId,
      diff: {
        attachmentId: attachment.id,
        kind,
        filename,
        mimeType: storedMimeType,
        sizeBytes: storedSize,
      },
    });

    return attachment;
  } catch (error) {
    if (wroteMain) await removeStoredFile(mainKey).catch(() => undefined);
    if (thumbnailStorageKey) await removeStoredFile(thumbnailStorageKey).catch(() => undefined);
    throw error;
  }
}

export async function getAttachment(actor: Actor, attachmentId: string): Promise<Attachment> {
  const attachment = await getAttachmentRow(attachmentId);
  await requirePropertyAccess(actor, attachment.propertyId, "viewer", "read");
  return attachment;
}

export async function listAttachments(
  actor: Actor,
  input: ListAttachmentsInput,
): Promise<Attachment[]> {
  const propertyId = typeof input.propertyId === "string" ? input.propertyId.trim() : "";
  if (!propertyId) {
    throw new ValidationError("Choose a home to list files for.", {
      propertyId: ["A property id is required."],
    });
  }
  const entityType = parseEntityType(input.entityType);
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  await assertEntityBelongsToProperty(entityType, input.entityId, propertyId);

  return db
    .select()
    .from(attachments)
    .where(
      and(
        eq(attachments.propertyId, propertyId),
        eq(attachments.entityType, entityType),
        eq(attachments.entityId, input.entityId),
      ),
    )
    .orderBy(asc(attachments.sortOrder), desc(attachments.createdAt));
}

export async function readAttachmentFile(
  actor: Actor,
  attachmentId: string,
): Promise<ReadAttachmentResult> {
  const attachment = await getAttachment(actor, attachmentId);
  const exists = await storedFileExists(attachment.storageKey).catch(() => false);
  if (!exists) throw new NotFoundError("That file isn't available anymore.");
  const stream = await openStoredFileStream(attachment.storageKey).catch(() => {
    throw new NotFoundError("That file isn't available anymore.");
  });
  return { attachment, stream };
}

export async function readAttachmentThumbnail(
  actor: Actor,
  attachmentId: string,
): Promise<ReadAttachmentResult> {
  const attachment = await getAttachment(actor, attachmentId);
  if (!attachment.thumbnailStorageKey) {
    throw new NotFoundError("There's no preview for this file.");
  }
  const exists = await storedFileExists(attachment.thumbnailStorageKey).catch(() => false);
  if (!exists) throw new NotFoundError("There's no preview for this file.");
  const stream = await openStoredFileStream(attachment.thumbnailStorageKey).catch(() => {
    throw new NotFoundError("There's no preview for this file.");
  });
  return { attachment, stream };
}

export async function updateAttachmentCaption(
  actor: Actor,
  attachmentId: string,
  captionInput: string | null | undefined,
): Promise<Attachment> {
  const attachment = await getAttachmentRow(attachmentId);
  await requirePropertyAccess(actor, attachment.propertyId, "editor", "write");
  if (captionInput === undefined) return attachment;

  const caption = normalizeCaption(captionInput);
  if (caption === attachment.caption) return attachment;

  const updatedRows = await db
    .update(attachments)
    .set({ caption })
    .where(eq(attachments.id, attachmentId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that file.");

  await writeAudit(actor, {
    propertyId: attachment.propertyId,
    action: "attachment.update",
    entityType: attachment.entityType,
    entityId: attachment.entityId,
    diff: { attachmentId: attachment.id, caption: { from: attachment.caption, to: caption } },
  });

  return updated;
}

export async function updateAttachment(
  actor: Actor,
  attachmentId: string,
  input: UpdateAttachmentInput,
): Promise<Attachment> {
  let attachment = await getAttachmentRow(attachmentId);
  await requirePropertyAccess(actor, attachment.propertyId, "editor", "write");

  if (input.caption !== undefined) {
    attachment = await updateAttachmentCaption(actor, attachmentId, input.caption);
  }

  if (input.isPrimary !== undefined) {
    if (attachment.entityType !== "item" || attachment.kind !== "photo") {
      throw new ValidationError("Only item photos can be marked as the main one.", {
        isPrimary: ["Pick a photo attached to an item."],
      });
    }
    if (input.isPrimary) {
      return setPrimaryPhoto(actor, attachment.entityId, attachment.id);
    }
    if (attachment.isPrimary) {
      const updatedRows = await db
        .update(attachments)
        .set({ isPrimary: false })
        .where(eq(attachments.id, attachment.id))
        .returning();
      const updated = updatedRows[0];
      if (!updated) throw new NotFoundError("We couldn't find that file.");
      await writeAudit(actor, {
        propertyId: attachment.propertyId,
        action: "attachment.update",
        entityType: attachment.entityType,
        entityId: attachment.entityId,
        diff: { attachmentId: attachment.id, isPrimary: false },
      });
      attachment = updated;
    }
  }

  return attachment;
}

export async function deleteAttachment(actor: Actor, attachmentId: string): Promise<Attachment> {
  const attachment = await getAttachmentRow(attachmentId);
  await requirePropertyAccess(actor, attachment.propertyId, "editor", "write");

  await db.delete(attachments).where(eq(attachments.id, attachmentId));
  await removeStoredFile(attachment.storageKey).catch(() => undefined);
  if (attachment.thumbnailStorageKey) {
    await removeStoredFile(attachment.thumbnailStorageKey).catch(() => undefined);
  }

  await writeAudit(actor, {
    propertyId: attachment.propertyId,
    action: "attachment.delete",
    entityType: attachment.entityType,
    entityId: attachment.entityId,
    diff: {
      attachmentId: attachment.id,
      kind: attachment.kind,
      filename: attachment.filename,
    },
  });

  return attachment;
}

/**
 * Marks one photo on an item as the primary image, clearing any previous
 * primary photo for that item in the same transaction.
 */
export async function setPrimaryPhoto(
  actor: Actor,
  itemId: string,
  attachmentId: string,
): Promise<Attachment> {
  const itemPropertyId = await lookupEntityProperty("item", itemId);
  if (!itemPropertyId) throw new NotFoundError("We couldn't find that item.");

  await requirePropertyAccess(actor, itemPropertyId, "editor", "write");

  const attachment = await getAttachmentRow(attachmentId);
  if (
    attachment.entityType !== "item" ||
    attachment.entityId !== itemId ||
    attachment.propertyId !== itemPropertyId
  ) {
    throw new ValidationError("That photo isn't attached to this item.", {
      attachmentId: ["Choose a photo that belongs to the item."],
    });
  }
  if (attachment.kind !== "photo") {
    throw new ValidationError("Only photos can be the item's main photo.", {
      attachmentId: ["Choose a photo."],
    });
  }
  if (attachment.isPrimary) return attachment;

  const result = await db.transaction(async (tx) => {
    await tx
      .update(attachments)
      .set({ isPrimary: false })
      .where(
        and(
          eq(attachments.propertyId, itemPropertyId),
          eq(attachments.entityType, "item"),
          eq(attachments.entityId, itemId),
          eq(attachments.isPrimary, true),
        ),
      );

    const updatedRows = await tx
      .update(attachments)
      .set({ isPrimary: true })
      .where(eq(attachments.id, attachmentId))
      .returning();
    const updated = updatedRows[0];
    if (!updated) throw new NotFoundError("We couldn't find that file.");
    return updated;
  });

  await writeAudit(actor, {
    propertyId: itemPropertyId,
    action: "attachment.update",
    entityType: "item",
    entityId: itemId,
    diff: { attachmentId, isPrimary: true },
  });

  return result;
}
