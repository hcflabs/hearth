import { and, desc, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { petFiles, petHealthRecords } from "@/server/db/schema/pets";
import type { PetFileKind } from "@/server/db/schema/pets";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import { stripExif } from "@/server/storage/images";
import {
  IMAGE_MIME_TYPES,
  normalizeCaption,
  normalizeFilename,
  normalizeMimeType,
  validateUpload,
} from "@/server/storage/upload";
import {
  newScopedStorageKey,
  openStoredFileStream,
  putStoredFile,
  removeStoredFile,
  storedFileExists,
} from "@/server/storage/files";
import { petFileKindSchema } from "@/server/validation/pets";
import { requirePetAccess } from "./authorization";
import {
  assertUuidParam,
  ensurePetWritable,
  getPetRow,
  isUuid,
  writePetAudit,
} from "./common";
import { serializePetFile, type PetFileDto } from "./serializers";

type FileRow = typeof petFiles.$inferSelect;

export interface ListFilesInput {
  healthRecordId?: string | null;
  kind?: PetFileKind | null;
  page: number;
  limit: number;
}

export interface UploadFileInput {
  file: File | null;
  kind: string;
  healthRecordId?: string | null;
  caption?: string | null;
  isPrimary?: boolean;
}

export interface UpdateFileInput {
  caption?: string | null;
  isPrimary?: boolean;
}

export interface ReadFileResult {
  file: FileRow;
  stream: ReadableStream<Uint8Array>;
}

async function getFileRow(petId: string, fileId: string): Promise<FileRow> {
  assertUuidParam(fileId, "We couldn't find that file.");
  const rows = await db
    .select()
    .from(petFiles)
    .where(and(eq(petFiles.id, fileId), eq(petFiles.petId, petId)))
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find that file.");
  return row;
}

function fileExtension(filename: string): string {
  const match = /\.([A-Za-z0-9]{1,10})$/.exec(filename);
  return match ? `.${match[1]!.toLowerCase()}` : "";
}

export async function listFiles(
  actor: Actor,
  petId: string,
  input: ListFilesInput,
): Promise<{ files: PetFileDto[]; total: number; page: number; limit: number }> {
  requirePetAccess(actor, "read", "pet_file");
  await getPetRow(petId);

  const conditions: SQL[] = [eq(petFiles.petId, petId)];
  if (input.healthRecordId) {
    if (!isUuid(input.healthRecordId)) {
      throw new ValidationError("Choose a valid health record.", {
        healthRecordId: ["Choose a valid health record."],
      });
    }
    conditions.push(eq(petFiles.healthRecordId, input.healthRecordId));
  }
  if (input.kind) {
    conditions.push(eq(petFiles.kind, input.kind));
  }
  const where = and(...conditions);

  const rows = await db
    .select()
    .from(petFiles)
    .where(where)
    .orderBy(desc(petFiles.isPrimary), desc(petFiles.createdAt), desc(petFiles.id))
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  const countRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(petFiles)
    .where(where);
  return {
    files: rows.map(serializePetFile),
    total: countRows[0]?.n ?? 0,
    page: input.page,
    limit: input.limit,
  };
}

export async function getFile(
  actor: Actor,
  petId: string,
  fileId: string,
): Promise<PetFileDto> {
  requirePetAccess(actor, "read", "pet_file");
  await getPetRow(petId);
  const row = await getFileRow(petId, fileId);
  return serializePetFile(row);
}

export async function uploadPetFile(
  actor: Actor,
  petId: string,
  input: UploadFileInput,
): Promise<PetFileDto> {
  const checked = requirePetAccess(actor, "write", "pet_file");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);

  const kindResult = petFileKindSchema.safeParse(input.kind);
  if (!kindResult.success) {
    throw new ValidationError("Choose what kind of file this is.", {
      kind: ["Choose photo, document, medical record, insurance, or other."],
    });
  }
  const kind = kindResult.data;

  if (!input.file) {
    throw new ValidationError("Choose a file to upload.", {
      file: ["A file is required."],
    });
  }
  validateUpload({ size: input.file.size, type: input.file.type });

  const mimeType = normalizeMimeType(input.file.type);
  if (kind === "photo" && !IMAGE_MIME_TYPES.has(mimeType)) {
    throw new ValidationError("Photos need to be an image file.", {
      file: ["Choose a JPG, PNG, WebP, or GIF image for photos."],
    });
  }

  const caption = normalizeCaption(input.caption);
  const isPrimary = input.isPrimary === true;

  let healthRecordId: string | null = null;
  if (input.healthRecordId) {
    if (!isUuid(input.healthRecordId)) {
      throw new ValidationError("Choose a valid health record.", {
        healthRecordId: ["Choose a valid health record."],
      });
    }
    const recordRows = await db
      .select({ id: petHealthRecords.id })
      .from(petHealthRecords)
      .where(
        and(
          eq(petHealthRecords.id, input.healthRecordId),
          eq(petHealthRecords.petId, petId),
          isNull(petHealthRecords.archivedAt),
        ),
      )
      .limit(1);
    if (!recordRows[0]) {
      throw new NotFoundError("We couldn't find that health record.");
    }
    healthRecordId = input.healthRecordId;
  }

  if (isPrimary && !(kind === "photo" && healthRecordId === null)) {
    throw new ValidationError(
      "Only a profile photo can be marked as the primary photo.",
      { isPrimary: ["Pick a photo that isn't attached to a health record."] },
    );
  }

  const filename = normalizeFilename(input.file.name);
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

  const storageKey = newScopedStorageKey("pets", petId, fileExtension(filename));
  const thumbnailStorageKeyCandidate = `${storageKey}.thumb`;
  let thumbnailStorageKey: string | null = null;
  let storedMimeType = mimeType;
  let storedSize = original.length;
  let wroteMain = false;

  try {
    if (IMAGE_MIME_TYPES.has(mimeType)) {
      const processed = await stripExif(original);
      if (processed.buffer.length > maxBytes) {
        throw new ValidationError(
          `That file is too large. Keep it under ${config.MAX_UPLOAD_MB} MB, or choose a smaller one.`,
          { file: [`Maximum size is ${config.MAX_UPLOAD_MB} MB.`] },
        );
      }
      storedMimeType = processed.mimeType;
      storedSize = processed.buffer.length;
      await putStoredFile(storageKey, processed.buffer);
      wroteMain = true;
      await putStoredFile(thumbnailStorageKeyCandidate, processed.thumbnail);
      thumbnailStorageKey = thumbnailStorageKeyCandidate;
    } else {
      await putStoredFile(storageKey, original);
      wroteMain = true;
    }

    const inserted = await db.transaction(async (tx) => {
      if (isPrimary) {
        await tx
          .update(petFiles)
          .set({ isPrimary: false, updatedAt: new Date() })
          .where(
            and(
              eq(petFiles.petId, petId),
              isNull(petFiles.healthRecordId),
              eq(petFiles.kind, "photo"),
              eq(petFiles.isPrimary, true),
            ),
          );
      }
      const rows = await tx
        .insert(petFiles)
        .values({
          petId,
          healthRecordId,
          kind,
          filename,
          caption,
          mimeType: storedMimeType,
          sizeBytes: storedSize,
          storageKey,
          thumbnailStorageKey,
          isPrimary,
          uploadedBy: checked.userId,
        })
        .returning();
      return rows[0]!;
    });

    await writePetAudit(checked, {
      action: "pet_file.create",
      entityType: "pet_file",
      entityId: inserted.id,
      fields: [
        "kind",
        "filename",
        "caption",
        "mimeType",
        "sizeBytes",
        "isPrimary",
        ...(healthRecordId ? ["healthRecordId"] : []),
      ],
    });
    return serializePetFile(inserted);
  } catch (error) {
    if (wroteMain) await removeStoredFile(storageKey).catch(() => undefined);
    if (thumbnailStorageKey) {
      await removeStoredFile(thumbnailStorageKey).catch(() => undefined);
    }
    throw error;
  }
}

export async function readPetFileContent(
  actor: Actor,
  petId: string,
  fileId: string,
): Promise<ReadFileResult> {
  requirePetAccess(actor, "read", "pet_file");
  await getPetRow(petId);
  const file = await getFileRow(petId, fileId);
  const exists = await storedFileExists(file.storageKey).catch(() => false);
  if (!exists) throw new NotFoundError("That file isn't available anymore.");
  const stream = await openStoredFileStream(file.storageKey).catch(() => {
    throw new NotFoundError("That file isn't available anymore.");
  });
  return { file, stream };
}

export async function readPetFileThumbnail(
  actor: Actor,
  petId: string,
  fileId: string,
): Promise<ReadFileResult> {
  requirePetAccess(actor, "read", "pet_file");
  await getPetRow(petId);
  const file = await getFileRow(petId, fileId);
  if (!file.thumbnailStorageKey) {
    throw new NotFoundError("There's no preview for this file.");
  }
  const exists = await storedFileExists(file.thumbnailStorageKey).catch(() => false);
  if (!exists) throw new NotFoundError("There's no preview for this file.");
  const stream = await openStoredFileStream(file.thumbnailStorageKey).catch(() => {
    throw new NotFoundError("There's no preview for this file.");
  });
  return { file, stream };
}

export async function updatePetFile(
  actor: Actor,
  petId: string,
  fileId: string,
  input: UpdateFileInput,
): Promise<PetFileDto> {
  const checked = requirePetAccess(actor, "write", "pet_file");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);
  const row = await getFileRow(petId, fileId);

  if (input.caption === undefined && input.isPrimary === undefined) {
    throw new ValidationError("Nothing to update.");
  }

  const changed: string[] = [];
  const patch: Partial<typeof petFiles.$inferInsert> = {};

  if (input.caption !== undefined) {
    const caption = normalizeCaption(input.caption);
    if (caption !== row.caption) {
      changed.push("caption");
      patch.caption = caption;
    }
  }

  const eligibleForPrimary = row.kind === "photo" && row.healthRecordId === null;
  if (input.isPrimary !== undefined) {
    if (input.isPrimary && !eligibleForPrimary) {
      throw new ValidationError(
        "Only a profile photo can be marked as the primary photo.",
        { isPrimary: ["Pick a photo that isn't attached to a health record."] },
      );
    }
    if (input.isPrimary !== row.isPrimary) {
      changed.push("isPrimary");
    }
    if (input.isPrimary) {
      patch.isPrimary = true;
    } else if (row.isPrimary) {
      patch.isPrimary = false;
    }
  }

  if (changed.length === 0) {
    return serializePetFile(row);
  }

  const updated = await db.transaction(async (tx) => {
    if (input.isPrimary === true) {
      await tx
        .update(petFiles)
        .set({ isPrimary: false, updatedAt: new Date() })
        .where(
          and(
            eq(petFiles.petId, petId),
            isNull(petFiles.healthRecordId),
            eq(petFiles.kind, "photo"),
            eq(petFiles.isPrimary, true),
            ne(petFiles.id, fileId),
          ),
        );
    }
    const rows = await tx
      .update(petFiles)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(petFiles.id, fileId), eq(petFiles.petId, petId)))
      .returning();
    return rows[0]!;
  });

  await writePetAudit(checked, {
    action: "pet_file.update",
    entityType: "pet_file",
    entityId: fileId,
    fields: changed,
  });
  return serializePetFile(updated);
}

export async function deletePetFile(
  actor: Actor,
  petId: string,
  fileId: string,
): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet_file");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);
  const row = await getFileRow(petId, fileId);

  await db.delete(petFiles).where(and(eq(petFiles.id, fileId), eq(petFiles.petId, petId)));
  await removeStoredFile(row.storageKey).catch(() => undefined);
  if (row.thumbnailStorageKey) {
    await removeStoredFile(row.thumbnailStorageKey).catch(() => undefined);
  }

  await writePetAudit(checked, {
    action: "pet_file.delete",
    entityType: "pet_file",
    entityId: fileId,
    fields: [],
  });
}
