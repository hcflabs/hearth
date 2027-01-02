import {
  and,
  desc,
  eq,
  isNotNull,
  isNull,
  lte,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/server/db";
import { petVaccinations } from "@/server/db/schema/pets";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import { utcTodayDateOnly } from "@/lib/pets/age";
import { addDaysDateOnly } from "@/lib/pets/vaccinations";
import { requirePetAccess, requirePetAdmin } from "./authorization";
import {
  assertUuidParam,
  changedFieldNames,
  ensureChildWritable,
  ensurePetWritable,
  getPetRow,
  writePetAudit,
} from "./common";
import { serializeVaccination, type VaccinationDto } from "./serializers";

type VaccinationRow = typeof petVaccinations.$inferSelect;

export interface ListVaccinationsInput {
  status?: "all" | "upcoming" | "overdue";
  withinDays?: number;
  includeArchived?: boolean;
  page: number;
  limit: number;
}

export interface CreateVaccinationInput {
  vaccineName: string;
  administeredOn?: string | null;
  dueOn?: string | null;
  administeredBy?: string | null;
  notes?: string | null;
}

export type UpdateVaccinationInput = Partial<CreateVaccinationInput>;

function validateVaccinationDates(
  administeredOn: string | null | undefined,
  dueOn: string | null | undefined,
): void {
  if (!administeredOn && !dueOn) {
    throw new ValidationError("Add an administered date, a due date, or both.", {
      dueOn: ["Add an administered date, a due date, or both."],
    });
  }
  if (administeredOn && administeredOn > utcTodayDateOnly()) {
    throw new ValidationError("Administered date can't be in the future.", {
      administeredOn: ["Administered date can't be in the future."],
    });
  }
  if (administeredOn && dueOn && dueOn < administeredOn) {
    throw new ValidationError(
      "Due date must be on or after the administered date.",
      { dueOn: ["Due date must be on or after the administered date."] },
    );
  }
}

async function getVaccinationRow(
  petId: string,
  vaccinationId: string,
): Promise<VaccinationRow> {
  assertUuidParam(vaccinationId, "We couldn't find that vaccination.");
  const rows = await db
    .select()
    .from(petVaccinations)
    .where(
      and(
        eq(petVaccinations.id, vaccinationId),
        eq(petVaccinations.petId, petId),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find that vaccination.");
  return row;
}

export async function listVaccinations(
  actor: Actor,
  petId: string,
  input: ListVaccinationsInput,
): Promise<{
  vaccinations: VaccinationDto[];
  total: number;
  page: number;
  limit: number;
}> {
  requirePetAccess(actor, "read", "pet_vaccination");
  await getPetRow(petId);

  const alertDays = input.withinDays ?? config.VACCINATION_ALERT_DAYS;
  const today = utcTodayDateOnly();
  const limitDate = addDaysDateOnly(today, alertDays);
  const status = input.status ?? "all";

  const conditions: SQL[] = [eq(petVaccinations.petId, petId)];
  if (!input.includeArchived) conditions.push(isNull(petVaccinations.archivedAt));
  if (status === "overdue") {
    conditions.push(isNotNull(petVaccinations.dueOn));
    conditions.push(sql`${petVaccinations.dueOn} < ${today}`);
  } else if (status === "upcoming") {
    conditions.push(isNotNull(petVaccinations.dueOn));
    conditions.push(sql`${petVaccinations.dueOn} >= ${today}`);
    conditions.push(lte(petVaccinations.dueOn, limitDate));
  }
  const where = and(...conditions);

  const rows = await db
    .select()
    .from(petVaccinations)
    .where(where)
    .orderBy(
      sql`${petVaccinations.dueOn} ASC NULLS LAST`,
      sql`${petVaccinations.administeredOn} DESC NULLS LAST`,
      desc(petVaccinations.createdAt),
      desc(petVaccinations.id),
    )
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  const countRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(petVaccinations)
    .where(where);
  const total = countRows[0]?.n ?? 0;

  return {
    vaccinations: rows.map((row) => serializeVaccination(row, alertDays)),
    total,
    page: input.page,
    limit: input.limit,
  };
}

export async function getVaccination(
  actor: Actor,
  petId: string,
  vaccinationId: string,
): Promise<VaccinationDto> {
  requirePetAccess(actor, "read", "pet_vaccination");
  await getPetRow(petId);
  const row = await getVaccinationRow(petId, vaccinationId);
  return serializeVaccination(row);
}

export async function createVaccination(
  actor: Actor,
  petId: string,
  input: CreateVaccinationInput,
): Promise<VaccinationDto> {
  const checked = requirePetAccess(actor, "write", "pet_vaccination");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);
  validateVaccinationDates(input.administeredOn, input.dueOn);

  const rows = await db
    .insert(petVaccinations)
    .values({
      petId,
      vaccineName: input.vaccineName,
      administeredOn: input.administeredOn ?? null,
      dueOn: input.dueOn ?? null,
      administeredBy: input.administeredBy ?? null,
      notes: input.notes ?? null,
      createdBy: checked.userId,
      updatedBy: checked.userId,
    })
    .returning();
  const inserted = rows[0]!;

  await writePetAudit(checked, {
    action: "pet_vaccination.create",
    entityType: "pet_vaccination",
    entityId: inserted.id,
    fields: Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key),
  });
  return serializeVaccination(inserted);
}

export async function updateVaccination(
  actor: Actor,
  petId: string,
  vaccinationId: string,
  input: UpdateVaccinationInput,
): Promise<VaccinationDto> {
  const checked = requirePetAccess(actor, "write", "pet_vaccination");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);
  const row = await getVaccinationRow(petId, vaccinationId);
  ensureChildWritable(row.archivedAt);

  const nextAdministered =
    input.administeredOn !== undefined ? input.administeredOn : row.administeredOn;
  const nextDue = input.dueOn !== undefined ? input.dueOn : row.dueOn;
  validateVaccinationDates(nextAdministered, nextDue);

  const comparison: Record<string, unknown> = {
    vaccineName: row.vaccineName,
    administeredOn: row.administeredOn,
    dueOn: row.dueOn,
    administeredBy: row.administeredBy,
    notes: row.notes,
  };
  const changed = changedFieldNames(input as Record<string, unknown>, comparison);
  const patch: Partial<typeof petVaccinations.$inferInsert> = {};
  if (input.vaccineName !== undefined) patch.vaccineName = input.vaccineName;
  if (input.administeredOn !== undefined) patch.administeredOn = input.administeredOn;
  if (input.dueOn !== undefined) patch.dueOn = input.dueOn;
  if (input.administeredBy !== undefined) patch.administeredBy = input.administeredBy;
  if (input.notes !== undefined) patch.notes = input.notes;

  let updated = row;
  if (changed.length > 0) {
    const rows = await db
      .update(petVaccinations)
      .set({ ...patch, updatedBy: checked.userId, updatedAt: new Date() })
      .where(
        and(
          eq(petVaccinations.id, vaccinationId),
          eq(petVaccinations.petId, petId),
        ),
      )
      .returning();
    updated = rows[0] ?? row;
  }

  await writePetAudit(checked, {
    action: "pet_vaccination.update",
    entityType: "pet_vaccination",
    entityId: vaccinationId,
    fields: changed,
  });
  return serializeVaccination(updated);
}

export async function deleteVaccination(
  actor: Actor,
  petId: string,
  vaccinationId: string,
  purge = false,
): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet_vaccination");
  const pet = await getPetRow(petId);
  const row = await getVaccinationRow(petId, vaccinationId);

  if (purge) {
    requirePetAdmin(checked);
    await db
      .delete(petVaccinations)
      .where(
        and(
          eq(petVaccinations.id, vaccinationId),
          eq(petVaccinations.petId, petId),
        ),
      );
    await writePetAudit(checked, {
      action: "pet_vaccination.purge",
      entityType: "pet_vaccination",
      entityId: vaccinationId,
      fields: [],
    });
    return;
  }

  ensurePetWritable(pet);
  if (row.archivedAt) return;

  await db
    .update(petVaccinations)
    .set({ archivedAt: new Date(), updatedBy: checked.userId, updatedAt: new Date() })
    .where(
      and(
        eq(petVaccinations.id, vaccinationId),
        eq(petVaccinations.petId, petId),
      ),
    );
  await writePetAudit(checked, {
    action: "pet_vaccination.archive",
    entityType: "pet_vaccination",
    entityId: vaccinationId,
    fields: ["archivedAt"],
  });
}

