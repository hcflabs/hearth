import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/server/db";
import { petFiles, petHealthRecords } from "@/server/db/schema/pets";
import type { HealthProcedureType } from "@/server/db/schema/pets";
import type { Actor } from "@/server/auth/types";
import { NotFoundError } from "@/server/http/errors";
import { removeStoredFile } from "@/server/storage/files";
import { requirePetAccess, requirePetAdmin } from "./authorization";
import {
  assertUuidParam,
  changedFieldNames,
  ensureChildWritable,
  ensurePetWritable,
  getPetRow,
  writePetAudit,
} from "./common";
import {
  serializeHealthRecord,
  serializePetFile,
  type HealthRecordDto,
  type PetFileDto,
} from "./serializers";

async function getFileCountForRecord(petId: string, recordId: string): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(petFiles)
    .where(and(eq(petFiles.petId, petId), eq(petFiles.healthRecordId, recordId)));
  return rows[0]?.n ?? 0;
}

type HealthRecordRow = typeof petHealthRecords.$inferSelect;

export interface ListHealthRecordsInput {
  from?: string | null;
  to?: string | null;
  procedureType?: HealthProcedureType | null;
  includeArchived?: boolean;
  page: number;
  limit: number;
}

export interface CreateHealthRecordInput {
  procedureType: HealthProcedureType;
  procedureName?: string | null;
  performedOn: string;
  vetName?: string | null;
  clinicName?: string | null;
  notes?: string | null;
}

export type UpdateHealthRecordInput = Partial<CreateHealthRecordInput>;

async function getHealthRecordRow(
  petId: string,
  recordId: string,
): Promise<HealthRecordRow> {
  assertUuidParam(recordId, "We couldn't find that health record.");
  const rows = await db
    .select()
    .from(petHealthRecords)
    .where(
      and(eq(petHealthRecords.id, recordId), eq(petHealthRecords.petId, petId)),
    )
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find that health record.");
  return row;
}

async function fileCountsForRecords(recordIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (recordIds.length === 0) return map;
  const rows = await db
    .select({ healthRecordId: petFiles.healthRecordId, n: sql<number>`count(*)::int` })
    .from(petFiles)
    .where(inArray(petFiles.healthRecordId, recordIds))
    .groupBy(petFiles.healthRecordId);
  for (const row of rows) {
    if (row.healthRecordId) map.set(row.healthRecordId, row.n);
  }
  return map;
}

export async function listHealthRecords(
  actor: Actor,
  petId: string,
  input: ListHealthRecordsInput,
): Promise<{
  healthRecords: HealthRecordDto[];
  total: number;
  page: number;
  limit: number;
}> {
  requirePetAccess(actor, "read", "pet_health");
  await getPetRow(petId);

  const conditions: SQL[] = [eq(petHealthRecords.petId, petId)];
  if (!input.includeArchived) conditions.push(isNull(petHealthRecords.archivedAt));
  if (input.from) conditions.push(gte(petHealthRecords.performedOn, input.from));
  if (input.to) conditions.push(lte(petHealthRecords.performedOn, input.to));
  if (input.procedureType) {
    conditions.push(eq(petHealthRecords.procedureType, input.procedureType));
  }
  const where = and(...conditions);

  const rows = await db
    .select()
    .from(petHealthRecords)
    .where(where)
    .orderBy(
      desc(petHealthRecords.performedOn),
      desc(petHealthRecords.createdAt),
      desc(petHealthRecords.id),
    )
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  const countRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(petHealthRecords)
    .where(where);
  const total = countRows[0]?.n ?? 0;
  const counts = await fileCountsForRecords(rows.map((row) => row.id));

  return {
    healthRecords: rows.map((row) => serializeHealthRecord(row, counts.get(row.id) ?? 0)),
    total,
    page: input.page,
    limit: input.limit,
  };
}

export async function getHealthRecord(
  actor: Actor,
  petId: string,
  recordId: string,
): Promise<{ healthRecord: HealthRecordDto; files: PetFileDto[] }> {
  requirePetAccess(actor, "read", "pet_health");
  await getPetRow(petId);
  const row = await getHealthRecordRow(petId, recordId);

  const files = await db
    .select()
    .from(petFiles)
    .where(
      and(eq(petFiles.petId, petId), eq(petFiles.healthRecordId, recordId)),
    )
    .orderBy(
      desc(petFiles.isPrimary),
      desc(petFiles.createdAt),
      desc(petFiles.id),
    );

  const fileCount = await getFileCountForRecord(petId, recordId);
  return {
    healthRecord: serializeHealthRecord(row, fileCount),
    files: files.map(serializePetFile),
  };
}

export async function createHealthRecord(
  actor: Actor,
  petId: string,
  input: CreateHealthRecordInput,
): Promise<HealthRecordDto> {
  const checked = requirePetAccess(actor, "write", "pet_health");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);

  const rows = await db
    .insert(petHealthRecords)
    .values({
      petId,
      procedureType: input.procedureType,
      procedureName: input.procedureName ?? null,
      performedOn: input.performedOn,
      vetName: input.vetName ?? null,
      clinicName: input.clinicName ?? null,
      notes: input.notes ?? null,
      createdBy: checked.userId,
      updatedBy: checked.userId,
    })
    .returning();
  const inserted = rows[0]!;

  await writePetAudit(checked, {
    action: "pet_health_record.create",
    entityType: "pet_health_record",
    entityId: inserted.id,
    fields: Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key),
  });
  return serializeHealthRecord(inserted, 0);
}

export async function updateHealthRecord(
  actor: Actor,
  petId: string,
  recordId: string,
  input: UpdateHealthRecordInput,
): Promise<HealthRecordDto> {
  const checked = requirePetAccess(actor, "write", "pet_health");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);
  const row = await getHealthRecordRow(petId, recordId);
  ensureChildWritable(row.archivedAt);

  const comparison: Record<string, unknown> = {
    procedureType: row.procedureType,
    procedureName: row.procedureName,
    performedOn: row.performedOn,
    vetName: row.vetName,
    clinicName: row.clinicName,
    notes: row.notes,
  };
  const changed = changedFieldNames(input as Record<string, unknown>, comparison);
  const patch: Partial<typeof petHealthRecords.$inferInsert> = {};
  if (input.procedureType !== undefined) patch.procedureType = input.procedureType;
  if (input.procedureName !== undefined) patch.procedureName = input.procedureName;
  if (input.performedOn !== undefined) patch.performedOn = input.performedOn;
  if (input.vetName !== undefined) patch.vetName = input.vetName;
  if (input.clinicName !== undefined) patch.clinicName = input.clinicName;
  if (input.notes !== undefined) patch.notes = input.notes;

  let updated = row;
  if (changed.length > 0) {
    const rows = await db
      .update(petHealthRecords)
      .set({ ...patch, updatedBy: checked.userId, updatedAt: new Date() })
      .where(
        and(eq(petHealthRecords.id, recordId), eq(petHealthRecords.petId, petId)),
      )
      .returning();
    updated = rows[0] ?? row;
  }

  await writePetAudit(checked, {
    action: "pet_health_record.update",
    entityType: "pet_health_record",
    entityId: recordId,
    fields: changed,
  });
  const fileCount = await getFileCountForRecord(petId, recordId);
  return serializeHealthRecord(updated, fileCount);
}

export async function deleteHealthRecord(
  actor: Actor,
  petId: string,
  recordId: string,
  purge = false,
): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet_health");
  const pet = await getPetRow(petId);
  const row = await getHealthRecordRow(petId, recordId);

  if (purge) {
    requirePetAdmin(checked);
    const files = await db
      .select({ storageKey: petFiles.storageKey, thumbnailStorageKey: petFiles.thumbnailStorageKey })
      .from(petFiles)
      .where(
        and(eq(petFiles.petId, petId), eq(petFiles.healthRecordId, recordId)),
      );
    await db
      .delete(petHealthRecords)
      .where(
        and(eq(petHealthRecords.id, recordId), eq(petHealthRecords.petId, petId)),
      );
    for (const file of files) {
      await removeStoredFile(file.storageKey).catch(() => undefined);
      if (file.thumbnailStorageKey) {
        await removeStoredFile(file.thumbnailStorageKey).catch(() => undefined);
      }
    }
    await writePetAudit(checked, {
      action: "pet_health_record.purge",
      entityType: "pet_health_record",
      entityId: recordId,
      fields: [],
    });
    return;
  }

  ensurePetWritable(pet);
  if (row.archivedAt) return;

  await db
    .update(petHealthRecords)
    .set({ archivedAt: new Date(), updatedBy: checked.userId, updatedAt: new Date() })
    .where(
      and(eq(petHealthRecords.id, recordId), eq(petHealthRecords.petId, petId)),
    );
  await writePetAudit(checked, {
    action: "pet_health_record.archive",
    entityType: "pet_health_record",
    entityId: recordId,
    fields: ["archivedAt"],
  });
}
