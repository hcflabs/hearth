import { and, asc, desc, eq, gte, isNull, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { petWeightEntries } from "@/server/db/schema/pets";
import type { WeightUnit } from "@/server/db/schema/pets";
import type { Actor } from "@/server/auth/types";
import { NotFoundError } from "@/server/http/errors";
import { requirePetAccess, requirePetAdmin } from "./authorization";
import {
  assertUuidParam,
  changedFieldNames,
  ensureChildWritable,
  ensurePetWritable,
  getPetRow,
  writePetAudit,
} from "./common";
import { serializeWeight, type WeightEntryDto } from "./serializers";

type WeightRow = typeof petWeightEntries.$inferSelect;

export interface ListWeightsInput {
  from?: string | null;
  to?: string | null;
  order?: "asc" | "desc";
  includeArchived?: boolean;
  page: number;
  limit: number;
}

export interface CreateWeightInput {
  measuredOn: string;
  value: number;
  unit: WeightUnit;
  notes?: string | null;
}

export type UpdateWeightInput = Partial<CreateWeightInput>;

async function getWeightRow(petId: string, weightId: string): Promise<WeightRow> {
  assertUuidParam(weightId, "We couldn't find that weight entry.");
  const rows = await db
    .select()
    .from(petWeightEntries)
    .where(and(eq(petWeightEntries.id, weightId), eq(petWeightEntries.petId, petId)))
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find that weight entry.");
  return row;
}

async function latestWeight(petId: string): Promise<WeightRow | null> {
  const rows = await db
    .select()
    .from(petWeightEntries)
    .where(and(eq(petWeightEntries.petId, petId), isNull(petWeightEntries.archivedAt)))
    .orderBy(
      desc(petWeightEntries.measuredOn),
      desc(petWeightEntries.createdAt),
      desc(petWeightEntries.id),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function listWeights(
  actor: Actor,
  petId: string,
  input: ListWeightsInput,
): Promise<{
  weights: WeightEntryDto[];
  total: number;
  page: number;
  limit: number;
  currentWeight: WeightEntryDto | null;
}> {
  requirePetAccess(actor, "read", "pet_weight");
  await getPetRow(petId);

  const conditions: SQL[] = [eq(petWeightEntries.petId, petId)];
  if (!input.includeArchived) conditions.push(isNull(petWeightEntries.archivedAt));
  if (input.from) conditions.push(gte(petWeightEntries.measuredOn, input.from));
  if (input.to) conditions.push(lte(petWeightEntries.measuredOn, input.to));
  const where = and(...conditions);

  const ascending = input.order === "asc";
  const rows = await db
    .select()
    .from(petWeightEntries)
    .where(where)
    .orderBy(
      ascending ? asc(petWeightEntries.measuredOn) : desc(petWeightEntries.measuredOn),
      ascending ? asc(petWeightEntries.createdAt) : desc(petWeightEntries.createdAt),
      ascending ? asc(petWeightEntries.id) : desc(petWeightEntries.id),
    )
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  const countRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(petWeightEntries)
    .where(where);
  const total = countRows[0]?.n ?? 0;

  const current = await latestWeight(petId);
  return {
    weights: rows.map(serializeWeight),
    total,
    page: input.page,
    limit: input.limit,
    currentWeight: current ? serializeWeight(current) : null,
  };
}

export async function createWeight(
  actor: Actor,
  petId: string,
  input: CreateWeightInput,
): Promise<WeightEntryDto> {
  const checked = requirePetAccess(actor, "write", "pet_weight");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);

  const rows = await db
    .insert(petWeightEntries)
    .values({
      petId,
      measuredOn: input.measuredOn,
      value: String(input.value),
      unit: input.unit,
      notes: input.notes ?? null,
      createdBy: checked.userId,
      updatedBy: checked.userId,
    })
    .returning();
  const inserted = rows[0]!;

  await writePetAudit(checked, {
    action: "pet_weight.create",
    entityType: "pet_weight_entry",
    entityId: inserted.id,
    fields: Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key),
  });
  return serializeWeight(inserted);
}

export async function getWeight(
  actor: Actor,
  petId: string,
  weightId: string,
): Promise<WeightEntryDto> {
  requirePetAccess(actor, "read", "pet_weight");
  await getPetRow(petId);
  const row = await getWeightRow(petId, weightId);
  return serializeWeight(row);
}

export async function updateWeight(
  actor: Actor,
  petId: string,
  weightId: string,
  input: UpdateWeightInput,
): Promise<WeightEntryDto> {
  const checked = requirePetAccess(actor, "write", "pet_weight");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);
  const row = await getWeightRow(petId, weightId);
  ensureChildWritable(row.archivedAt);

  const patch: Partial<typeof petWeightEntries.$inferInsert> = {};
  const comparison: Record<string, unknown> = {
    measuredOn: row.measuredOn,
    value: Number(row.value),
    unit: row.unit,
    notes: row.notes,
  };
  const changed = changedFieldNames(input as Record<string, unknown>, comparison);

  if (input.measuredOn !== undefined) patch.measuredOn = input.measuredOn;
  if (input.value !== undefined) patch.value = String(input.value);
  if (input.unit !== undefined) patch.unit = input.unit;
  if (input.notes !== undefined) patch.notes = input.notes;

  let updated = row;
  if (changed.length > 0) {
    const rows = await db
      .update(petWeightEntries)
      .set({ ...patch, updatedBy: checked.userId, updatedAt: new Date() })
      .where(and(eq(petWeightEntries.id, weightId), eq(petWeightEntries.petId, petId)))
      .returning();
    updated = rows[0] ?? row;
  }

  await writePetAudit(checked, {
    action: "pet_weight.update",
    entityType: "pet_weight_entry",
    entityId: weightId,
    fields: changed,
  });
  return serializeWeight(updated);
}

export async function deleteWeight(
  actor: Actor,
  petId: string,
  weightId: string,
  purge = false,
): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet_weight");
  const pet = await getPetRow(petId);
  const row = await getWeightRow(petId, weightId);

  if (purge) {
    requirePetAdmin(checked);
    await db
      .delete(petWeightEntries)
      .where(and(eq(petWeightEntries.id, weightId), eq(petWeightEntries.petId, petId)));
    await writePetAudit(checked, {
      action: "pet_weight.purge",
      entityType: "pet_weight_entry",
      entityId: weightId,
      fields: [],
    });
    return;
  }

  ensurePetWritable(pet);
  if (row.archivedAt) return;

  await db
    .update(petWeightEntries)
    .set({ archivedAt: new Date(), updatedBy: checked.userId, updatedAt: new Date() })
    .where(and(eq(petWeightEntries.id, weightId), eq(petWeightEntries.petId, petId)));
  await writePetAudit(checked, {
    action: "pet_weight.archive",
    entityType: "pet_weight_entry",
    entityId: weightId,
    fields: ["archivedAt"],
  });
}
