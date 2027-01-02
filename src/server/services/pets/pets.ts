import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/server/db";
import {
  petFiles,
  pets,
  petVaccinations,
  petWeightEntries,
} from "@/server/db/schema/pets";
import type { PetSex } from "@/server/db/schema/pets";
import type { Actor } from "@/server/auth/types";
import { ConflictError, ValidationError } from "@/server/http/errors";
import { removeStoredFile } from "@/server/storage/files";
import { addDaysDateOnly, daysUntilDue } from "@/lib/pets/vaccinations";
import { utcTodayDateOnly } from "@/lib/pets/age";
import { requirePetAccess, requirePetAdmin } from "./authorization";
import {
  ensurePetWritable,
  getPetRow,
  writePetAudit,
} from "./common";
import {
  serializePet,
  serializePetSummary,
  serializeWeight,
  type PetDto,
  type PetSummaryDto,
  type VaccinationReminderDto,
} from "./serializers";

export interface ListPetsInput {
  q?: string;
  species?: string;
  includeArchived?: boolean;
  page: number;
  limit: number;
  sort?: "name" | "-name" | "createdAt" | "-createdAt" | "updatedAt" | "-updatedAt";
}

export interface CreatePetInput {
  name: string;
  species: string;
  breed?: string | null;
  sex?: PetSex;
  birthDate?: string | null;
  birthDateIsEstimated?: boolean;
  microchipNumber?: string | null;
  colorMarkings?: string | null;
}

export type UpdatePetInput = Partial<CreatePetInput>;

const PET_SORTS: Record<NonNullable<ListPetsInput["sort"]>, SQL> = {
  name: asc(pets.name),
  "-name": desc(pets.name),
  createdAt: asc(pets.createdAt),
  "-createdAt": desc(pets.createdAt),
  updatedAt: asc(pets.updatedAt),
  "-updatedAt": desc(pets.updatedAt),
};

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function isUniqueViolation(error: unknown): boolean {
  const candidate = error as { code?: string; cause?: { code?: string } };
  return candidate?.code === "23505" || candidate?.cause?.code === "23505";
}

function handleMicrochipConflict(error: unknown): never {
  if (isUniqueViolation(error)) {
    throw new ConflictError("That microchip number is already in use.");
  }
  throw error;
}

async function loadPrimaryPhotos(petIds: string[]) {
  const map = new Map<string, typeof petFiles.$inferSelect>();
  if (petIds.length === 0) return map;
  const rows = await db
    .select()
    .from(petFiles)
    .where(
      and(
        inArray(petFiles.petId, petIds),
        isNull(petFiles.healthRecordId),
        eq(petFiles.kind, "photo"),
        eq(petFiles.isPrimary, true),
      ),
    );
  for (const row of rows) map.set(row.petId, row);
  return map;
}

async function countRows(
  tableName: string,
  petId: string,
  activeOnly: boolean,
): Promise<number> {
  const result = activeOnly
    ? await db.execute(
        sql`select count(*)::int as n from ${sql.identifier(tableName)}
            where pet_id = ${petId}::uuid and archived_at is null`,
      )
    : await db.execute(
        sql`select count(*)::int as n from ${sql.identifier(tableName)}
            where pet_id = ${petId}::uuid`,
      );
  const rows = result.rows as { n: number }[];
  return rows[0]?.n ?? 0;
}

export async function listPets(actor: Actor, input: ListPetsInput): Promise<{
  pets: PetSummaryDto[];
  total: number;
  page: number;
  limit: number;
}> {
  requirePetAccess(actor, "read", "pet");

  const conditions: SQL[] = [];
  if (!input.includeArchived) conditions.push(isNull(pets.archivedAt));

  const q = input.q?.trim();
  if (q) {
    if (q.length > 200) {
      throw new ValidationError("That search is a little too long.", {
        q: ["Keep searches under 200 characters."],
      });
    }
    const pattern = `%${escapeLike(q)}%`;
    conditions.push(
      or(
        ilike(pets.name, pattern),
        ilike(pets.breed, pattern),
        ilike(pets.species, pattern),
        ilike(pets.microchipNumber, pattern),
      )!,
    );
  }

  const species = input.species?.trim();
  if (species) {
    conditions.push(sql`lower(${pets.species}) = lower(${species})`);
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const sort = input.sort ?? "name";
  const order = PET_SORTS[sort];
  if (!order) {
    throw new ValidationError("Choose a valid sort.", {
      sort: ["Choose name, createdAt, or updatedAt (optionally prefixed with -)."],
    });
  }

  const rows = await db
    .select()
    .from(pets)
    .where(where)
    .orderBy(order, asc(pets.id))
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  const countRowsResult = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(pets)
    .where(where);
  const total = countRowsResult[0]?.n ?? 0;

  const photos = await loadPrimaryPhotos(rows.map((row) => row.id));
  return {
    pets: rows.map((row) => serializePetSummary(row, photos.get(row.id) ?? null)),
    total,
    page: input.page,
    limit: input.limit,
  };
}

export async function getPet(actor: Actor, petId: string): Promise<PetDto> {
  requirePetAccess(actor, "read", "pet");
  const row = await getPetRow(petId);

  const [
    currentWeightRows,
    primaryPhotoRows,
    weightEntries,
    healthRecords,
    vaccinations,
    insurancePolicies,
    emergencyVets,
    files,
  ] = await Promise.all([
    db
      .select()
      .from(petWeightEntries)
      .where(and(eq(petWeightEntries.petId, petId), isNull(petWeightEntries.archivedAt)))
      .orderBy(
        desc(petWeightEntries.measuredOn),
        desc(petWeightEntries.createdAt),
        desc(petWeightEntries.id),
      )
      .limit(1),
    db
      .select()
      .from(petFiles)
      .where(
        and(
          eq(petFiles.petId, petId),
          isNull(petFiles.healthRecordId),
          eq(petFiles.kind, "photo"),
          eq(petFiles.isPrimary, true),
        ),
      )
      .limit(1),
    countRows("pet_weight_entries", petId, true),
    countRows("pet_health_records", petId, true),
    countRows("pet_vaccinations", petId, true),
    countRows("pet_insurance_policies", petId, true),
    countRows("pet_emergency_vets", petId, true),
    countRows("pet_files", petId, false),
  ]);

  const currentWeightRow = currentWeightRows[0] ?? null;
  return serializePet(row, {
    currentWeight: currentWeightRow ? serializeWeight(currentWeightRow) : null,
    primaryPhoto: primaryPhotoRows[0] ?? null,
    counts: {
      weightEntries,
      healthRecords,
      vaccinations,
      insurancePolicies,
      emergencyVets,
      files,
    },
  });
}

export async function createPet(actor: Actor, input: CreatePetInput): Promise<PetDto> {
  const checked = requirePetAccess(actor, "write", "pet");

  let inserted: typeof pets.$inferSelect;
  try {
    const rows = await db
      .insert(pets)
      .values({
        name: input.name,
        species: input.species,
        breed: input.breed ?? null,
        sex: input.sex ?? "unknown",
        birthDate: input.birthDate ?? null,
        birthDateIsEstimated: input.birthDateIsEstimated ?? false,
        microchipNumber: input.microchipNumber ?? null,
        colorMarkings: input.colorMarkings ?? null,
        createdBy: checked.userId,
        updatedBy: checked.userId,
      })
      .returning();
    inserted = rows[0]!;
  } catch (error) {
    handleMicrochipConflict(error);
  }

  const fields = Object.entries(input)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
  await writePetAudit(checked, {
    action: "pet.create",
    entityType: "pet",
    entityId: inserted.id,
    fields,
  });

  return serializePet(inserted, {
    currentWeight: null,
    primaryPhoto: null,
    counts: {
      weightEntries: 0,
      healthRecords: 0,
      vaccinations: 0,
      insurancePolicies: 0,
      emergencyVets: 0,
      files: 0,
    },
  });
}

export async function updatePet(
  actor: Actor,
  petId: string,
  input: UpdatePetInput,
): Promise<PetDto> {
  const checked = requirePetAccess(actor, "write", "pet");
  const row = await getPetRow(petId);
  ensurePetWritable(row);

  const patch: Partial<typeof pets.$inferInsert> = {};
  const changed: string[] = [];
  const fieldMap: Array<keyof UpdatePetInput> = [
    "name",
    "species",
    "breed",
    "sex",
    "birthDate",
    "birthDateIsEstimated",
    "microchipNumber",
    "colorMarkings",
  ];

  for (const field of fieldMap) {
    const next = input[field];
    if (next === undefined) continue;
    if ((row[field] ?? null) !== (next ?? null)) {
      changed.push(field);
      (patch as Record<string, unknown>)[field] = next;
    }
  }

  if (changed.length === 0) {
    return getPet(checked, petId);
  }

  try {
    await db
      .update(pets)
      .set({
        ...patch,
        updatedBy: checked.userId,
        updatedAt: new Date(),
      })
      .where(eq(pets.id, petId));
  } catch (error) {
    handleMicrochipConflict(error);
  }

  await writePetAudit(checked, {
    action: "pet.update",
    entityType: "pet",
    entityId: petId,
    fields: changed,
  });

  return getPet(checked, petId);
}

export async function archivePet(actor: Actor, petId: string): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet");
  const row = await getPetRow(petId);
  if (row.archivedAt) return;

  await db
    .update(pets)
    .set({ archivedAt: new Date(), updatedBy: checked.userId, updatedAt: new Date() })
    .where(eq(pets.id, petId));

  await writePetAudit(checked, {
    action: "pet.archive",
    entityType: "pet",
    entityId: petId,
    fields: ["archivedAt"],
  });
}

export async function purgePet(actor: Actor, petId: string): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet");
  requirePetAdmin(checked);
  await getPetRow(petId);

  const files = await db
    .select({ storageKey: petFiles.storageKey, thumbnailStorageKey: petFiles.thumbnailStorageKey })
    .from(petFiles)
    .where(eq(petFiles.petId, petId));

  await db.delete(pets).where(eq(pets.id, petId));

  for (const file of files) {
    await removeStoredFile(file.storageKey).catch(() => undefined);
    if (file.thumbnailStorageKey) {
      await removeStoredFile(file.thumbnailStorageKey).catch(() => undefined);
    }
  }

  await writePetAudit(checked, {
    action: "pet.purge",
    entityType: "pet",
    entityId: petId,
    fields: [],
  });
}

export async function listVaccinationReminders(
  actor: Actor,
  withinDays: number,
): Promise<VaccinationReminderDto[]> {
  requirePetAccess(actor, "read", "pet_vaccination");
  const today = utcTodayDateOnly();
  const limit = addDaysDateOnly(today, withinDays);

  const rows = await db
    .select({
      petId: pets.id,
      petName: pets.name,
      vaccinationId: petVaccinations.id,
      vaccineName: petVaccinations.vaccineName,
      dueOn: petVaccinations.dueOn,
    })
    .from(petVaccinations)
    .innerJoin(pets, eq(petVaccinations.petId, pets.id))
    .where(
      and(
        isNull(petVaccinations.archivedAt),
        isNull(pets.archivedAt),
        isNotNull(petVaccinations.dueOn),
        lte(petVaccinations.dueOn, limit),
      ),
    )
    .orderBy(asc(petVaccinations.dueOn), asc(pets.name), asc(petVaccinations.id));

  const reminders: VaccinationReminderDto[] = [];
  for (const row of rows) {
    const dueOn = row.dueOn;
    if (!dueOn) continue;
    const days = daysUntilDue(dueOn, today);
    if (days === null) continue;
    reminders.push({
      petId: row.petId,
      petName: row.petName,
      vaccinationId: row.vaccinationId,
      vaccineName: row.vaccineName,
      dueOn,
      daysUntilDue: days,
      status: dueOn < today ? "overdue" : "due_soon",
    });
  }
  return reminders;
}

