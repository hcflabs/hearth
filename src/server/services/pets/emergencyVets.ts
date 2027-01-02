import { and, asc, desc, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { petEmergencyVets } from "@/server/db/schema/pets";
import type { Actor } from "@/server/auth/types";
import { NotFoundError } from "@/server/http/errors";
import { requirePetAccess, requirePetAdmin } from "./authorization";
import {
  assertUuidParam,
  ensureChildWritable,
  ensurePetWritable,
  getPetRow,
  writePetAudit,
} from "./common";
import { serializeEmergencyVet, type EmergencyVetDto } from "./serializers";

type VetRow = typeof petEmergencyVets.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface ListEmergencyVetsInput {
  includeArchived?: boolean;
  page: number;
  limit: number;
}

export interface CreateEmergencyVetInput {
  clinicName: string;
  phone: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  hours?: string | null;
  directions?: string | null;
  isPrimary?: boolean;
}

export type UpdateEmergencyVetInput = Partial<CreateEmergencyVetInput>;

async function getVetRow(petId: string, vetId: string): Promise<VetRow> {
  assertUuidParam(vetId, "We couldn't find that emergency vet.");
  const rows = await db
    .select()
    .from(petEmergencyVets)
    .where(and(eq(petEmergencyVets.id, vetId), eq(petEmergencyVets.petId, petId)))
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find that emergency vet.");
  return row;
}

async function clearOtherPrimaries(tx: Tx, petId: string, exceptId?: string) {
  const conditions: SQL[] = [
    eq(petEmergencyVets.petId, petId),
    eq(petEmergencyVets.isPrimary, true),
    isNull(petEmergencyVets.archivedAt),
  ];
  if (exceptId) conditions.push(ne(petEmergencyVets.id, exceptId));
  await tx.update(petEmergencyVets).set({ isPrimary: false }).where(and(...conditions));
}

async function promoteOldestOtherActive(
  tx: Tx,
  petId: string,
  exceptId?: string,
): Promise<string | null> {
  const conditions: SQL[] = [
    eq(petEmergencyVets.petId, petId),
    isNull(petEmergencyVets.archivedAt),
  ];
  if (exceptId) conditions.push(ne(petEmergencyVets.id, exceptId));
  const rows = await tx
    .select({ id: petEmergencyVets.id })
    .from(petEmergencyVets)
    .where(and(...conditions))
    .orderBy(asc(petEmergencyVets.createdAt), asc(petEmergencyVets.id))
    .limit(1);
  const candidate = rows[0];
  if (!candidate) return null;
  await tx
    .update(petEmergencyVets)
    .set({ isPrimary: true })
    .where(eq(petEmergencyVets.id, candidate.id));
  return candidate.id;
}

export async function listEmergencyVets(
  actor: Actor,
  petId: string,
  input: ListEmergencyVetsInput,
): Promise<{
  emergencyVets: EmergencyVetDto[];
  total: number;
  page: number;
  limit: number;
}> {
  requirePetAccess(actor, "read", "pet_emergency_vet");
  await getPetRow(petId);

  const conditions: SQL[] = [eq(petEmergencyVets.petId, petId)];
  if (!input.includeArchived) conditions.push(isNull(petEmergencyVets.archivedAt));
  const where = and(...conditions);

  const rows = await db
    .select()
    .from(petEmergencyVets)
    .where(where)
    .orderBy(
      desc(petEmergencyVets.isPrimary),
      asc(petEmergencyVets.clinicName),
      asc(petEmergencyVets.createdAt),
      asc(petEmergencyVets.id),
    )
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  const countRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(petEmergencyVets)
    .where(where);
  return {
    emergencyVets: rows.map(serializeEmergencyVet),
    total: countRows[0]?.n ?? 0,
    page: input.page,
    limit: input.limit,
  };
}

export async function getEmergencyVet(
  actor: Actor,
  petId: string,
  vetId: string,
): Promise<EmergencyVetDto> {
  requirePetAccess(actor, "read", "pet_emergency_vet");
  await getPetRow(petId);
  const row = await getVetRow(petId, vetId);
  return serializeEmergencyVet(row);
}

export async function createEmergencyVet(
  actor: Actor,
  petId: string,
  input: CreateEmergencyVetInput,
): Promise<EmergencyVetDto> {
  const checked = requirePetAccess(actor, "write", "pet_emergency_vet");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);

  const inserted = await db.transaction(async (tx) => {
    const active = await tx
      .select({ id: petEmergencyVets.id })
      .from(petEmergencyVets)
      .where(
        and(eq(petEmergencyVets.petId, petId), isNull(petEmergencyVets.archivedAt)),
      )
      .limit(1);

    let isPrimary: boolean;
    if (active.length === 0) {
      isPrimary = true;
    } else if (input.isPrimary === true) {
      await clearOtherPrimaries(tx, petId);
      isPrimary = true;
    } else {
      isPrimary = false;
    }

    const rows = await tx
      .insert(petEmergencyVets)
      .values({
        petId,
        clinicName: input.clinicName,
        phone: input.phone,
        addressLine1: input.addressLine1 ?? null,
        addressLine2: input.addressLine2 ?? null,
        city: input.city ?? null,
        region: input.region ?? null,
        postalCode: input.postalCode ?? null,
        country: input.country ?? null,
        hours: input.hours ?? null,
        directions: input.directions ?? null,
        isPrimary,
        createdBy: checked.userId,
        updatedBy: checked.userId,
      })
      .returning();
    return rows[0]!;
  });

  await writePetAudit(checked, {
    action: "pet_emergency_vet.create",
    entityType: "pet_emergency_vet",
    entityId: inserted.id,
    fields: Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key),
  });
  return serializeEmergencyVet(inserted);
}

export async function updateEmergencyVet(
  actor: Actor,
  petId: string,
  vetId: string,
  input: UpdateEmergencyVetInput,
): Promise<EmergencyVetDto> {
  const checked = requirePetAccess(actor, "write", "pet_emergency_vet");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);
  const row = await getVetRow(petId, vetId);
  ensureChildWritable(row.archivedAt);

  const updated = await db.transaction(async (tx) => {
    let nextPrimary: boolean | undefined;
    if (input.isPrimary === true) {
      await clearOtherPrimaries(tx, petId, vetId);
      nextPrimary = true;
    } else if (input.isPrimary === false) {
      if (row.isPrimary) {
        await tx
          .update(petEmergencyVets)
          .set({ isPrimary: false })
          .where(eq(petEmergencyVets.id, vetId));
        const promoted = await promoteOldestOtherActive(tx, petId, vetId);
        nextPrimary = promoted ? false : true;
      } else {
        nextPrimary = false;
      }
    }

    const patch: Partial<typeof petEmergencyVets.$inferInsert> = {};
    const fields: Array<keyof UpdateEmergencyVetInput> = [
      "clinicName",
      "phone",
      "addressLine1",
      "addressLine2",
      "city",
      "region",
      "postalCode",
      "country",
      "hours",
      "directions",
    ];
    for (const field of fields) {
      if (input[field] !== undefined) {
        (patch as Record<string, unknown>)[field] = input[field];
      }
    }
    if (nextPrimary !== undefined) patch.isPrimary = nextPrimary;

    const rows = await tx
      .update(petEmergencyVets)
      .set({ ...patch, updatedBy: checked.userId, updatedAt: new Date() })
      .where(and(eq(petEmergencyVets.id, vetId), eq(petEmergencyVets.petId, petId)))
      .returning();
    return rows[0]!;
  });

  const changed: string[] = [];
  const compareFields: Array<keyof UpdateEmergencyVetInput> = [
    "clinicName",
    "phone",
    "addressLine1",
    "addressLine2",
    "city",
    "region",
    "postalCode",
    "country",
    "hours",
    "directions",
  ];
  for (const field of compareFields) {
    const next = input[field];
    if (next === undefined) continue;
    if ((next ?? null) !== ((row[field] as string | null) ?? null)) changed.push(field);
  }
  if (updated.isPrimary !== row.isPrimary) changed.push("isPrimary");

  await writePetAudit(checked, {
    action: "pet_emergency_vet.update",
    entityType: "pet_emergency_vet",
    entityId: vetId,
    fields: changed,
  });
  return serializeEmergencyVet(updated);
}

export async function deleteEmergencyVet(
  actor: Actor,
  petId: string,
  vetId: string,
  purge = false,
): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet_emergency_vet");
  const pet = await getPetRow(petId);
  const row = await getVetRow(petId, vetId);

  if (purge) {
    requirePetAdmin(checked);
    await db.transaction(async (tx) => {
      await tx
        .delete(petEmergencyVets)
        .where(and(eq(petEmergencyVets.id, vetId), eq(petEmergencyVets.petId, petId)));
      if (row.isPrimary && !row.archivedAt) {
        await promoteOldestOtherActive(tx, petId, vetId);
      }
    });
    await writePetAudit(checked, {
      action: "pet_emergency_vet.purge",
      entityType: "pet_emergency_vet",
      entityId: vetId,
      fields: [],
    });
    return;
  }

  ensurePetWritable(pet);
  if (row.archivedAt) return;

  await db.transaction(async (tx) => {
    await tx
      .update(petEmergencyVets)
      .set({ archivedAt: new Date(), updatedBy: checked.userId, updatedAt: new Date() })
      .where(and(eq(petEmergencyVets.id, vetId), eq(petEmergencyVets.petId, petId)));
    if (row.isPrimary) {
      await promoteOldestOtherActive(tx, petId, vetId);
    }
  });

  await writePetAudit(checked, {
    action: "pet_emergency_vet.archive",
    entityType: "pet_emergency_vet",
    entityId: vetId,
    fields: ["archivedAt"],
  });
}
