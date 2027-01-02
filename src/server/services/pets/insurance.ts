import { and, asc, desc, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { petInsurancePolicies } from "@/server/db/schema/pets";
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
import { serializeInsurancePolicy, type InsurancePolicyDto } from "./serializers";

type PolicyRow = typeof petInsurancePolicies.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface ListInsuranceInput {
  includeArchived?: boolean;
  page: number;
  limit: number;
}

export interface CreateInsuranceInput {
  provider: string;
  policyNumber: string;
  coverageNotes?: string | null;
  claimContact?: string | null;
  isPrimary?: boolean;
}

export type UpdateInsuranceInput = Partial<CreateInsuranceInput>;

async function getPolicyRow(petId: string, policyId: string): Promise<PolicyRow> {
  assertUuidParam(policyId, "We couldn't find that insurance policy.");
  const rows = await db
    .select()
    .from(petInsurancePolicies)
    .where(
      and(
        eq(petInsurancePolicies.id, policyId),
        eq(petInsurancePolicies.petId, petId),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find that insurance policy.");
  return row;
}

async function clearOtherPrimaries(tx: Tx, petId: string, exceptId?: string) {
  const conditions: SQL[] = [
    eq(petInsurancePolicies.petId, petId),
    eq(petInsurancePolicies.isPrimary, true),
    isNull(petInsurancePolicies.archivedAt),
  ];
  if (exceptId) conditions.push(ne(petInsurancePolicies.id, exceptId));
  await tx.update(petInsurancePolicies).set({ isPrimary: false }).where(and(...conditions));
}

async function promoteOldestOtherActive(
  tx: Tx,
  petId: string,
  exceptId?: string,
): Promise<string | null> {
  const conditions: SQL[] = [
    eq(petInsurancePolicies.petId, petId),
    isNull(petInsurancePolicies.archivedAt),
  ];
  if (exceptId) conditions.push(ne(petInsurancePolicies.id, exceptId));
  const rows = await tx
    .select({ id: petInsurancePolicies.id })
    .from(petInsurancePolicies)
    .where(and(...conditions))
    .orderBy(asc(petInsurancePolicies.createdAt), asc(petInsurancePolicies.id))
    .limit(1);
  const candidate = rows[0];
  if (!candidate) return null;
  await tx
    .update(petInsurancePolicies)
    .set({ isPrimary: true })
    .where(eq(petInsurancePolicies.id, candidate.id));
  return candidate.id;
}

export async function listInsurancePolicies(
  actor: Actor,
  petId: string,
  input: ListInsuranceInput,
): Promise<{
  insurancePolicies: InsurancePolicyDto[];
  total: number;
  page: number;
  limit: number;
}> {
  requirePetAccess(actor, "read", "pet_insurance");
  await getPetRow(petId);

  const conditions: SQL[] = [eq(petInsurancePolicies.petId, petId)];
  if (!input.includeArchived) conditions.push(isNull(petInsurancePolicies.archivedAt));
  const where = and(...conditions);

  const rows = await db
    .select()
    .from(petInsurancePolicies)
    .where(where)
    .orderBy(
      desc(petInsurancePolicies.isPrimary),
      desc(petInsurancePolicies.createdAt),
      desc(petInsurancePolicies.id),
    )
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  const countRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(petInsurancePolicies)
    .where(where);
  return {
    insurancePolicies: rows.map(serializeInsurancePolicy),
    total: countRows[0]?.n ?? 0,
    page: input.page,
    limit: input.limit,
  };
}

export async function getInsurancePolicy(
  actor: Actor,
  petId: string,
  policyId: string,
): Promise<InsurancePolicyDto> {
  requirePetAccess(actor, "read", "pet_insurance");
  await getPetRow(petId);
  const row = await getPolicyRow(petId, policyId);
  return serializeInsurancePolicy(row);
}

export async function createInsurancePolicy(
  actor: Actor,
  petId: string,
  input: CreateInsuranceInput,
): Promise<InsurancePolicyDto> {
  const checked = requirePetAccess(actor, "write", "pet_insurance");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);

  const inserted = await db.transaction(async (tx) => {
    const active = await tx
      .select({ id: petInsurancePolicies.id })
      .from(petInsurancePolicies)
      .where(
        and(
          eq(petInsurancePolicies.petId, petId),
          isNull(petInsurancePolicies.archivedAt),
        ),
      )
      .limit(1);

    const requestedPrimary = input.isPrimary ?? true;
    const isPrimary = active.length === 0 ? true : requestedPrimary;
    if (isPrimary && active.length > 0) {
      await clearOtherPrimaries(tx, petId);
    }

    const rows = await tx
      .insert(petInsurancePolicies)
      .values({
        petId,
        provider: input.provider,
        policyNumber: input.policyNumber,
        coverageNotes: input.coverageNotes ?? null,
        claimContact: input.claimContact ?? null,
        isPrimary,
        createdBy: checked.userId,
        updatedBy: checked.userId,
      })
      .returning();
    return rows[0]!;
  });

  await writePetAudit(checked, {
    action: "pet_insurance_policy.create",
    entityType: "pet_insurance_policy",
    entityId: inserted.id,
    fields: Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key),
  });
  return serializeInsurancePolicy(inserted);
}

export async function updateInsurancePolicy(
  actor: Actor,
  petId: string,
  policyId: string,
  input: UpdateInsuranceInput,
): Promise<InsurancePolicyDto> {
  const checked = requirePetAccess(actor, "write", "pet_insurance");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);
  const row = await getPolicyRow(petId, policyId);
  ensureChildWritable(row.archivedAt);

  const updated = await db.transaction(async (tx) => {
    let nextPrimary: boolean | undefined;
    if (input.isPrimary === true) {
      await clearOtherPrimaries(tx, petId, policyId);
      nextPrimary = true;
    } else if (input.isPrimary === false) {
      if (row.isPrimary) {
        // Clear this primary before promoting the next one so the partial
        // unique index never sees two active primaries.
        await tx
          .update(petInsurancePolicies)
          .set({ isPrimary: false })
          .where(eq(petInsurancePolicies.id, policyId));
        const promoted = await promoteOldestOtherActive(tx, petId, policyId);
        nextPrimary = promoted ? false : true;
      } else {
        nextPrimary = false;
      }
    }

    const patch: Partial<typeof petInsurancePolicies.$inferInsert> = {};
    if (input.provider !== undefined) patch.provider = input.provider;
    if (input.policyNumber !== undefined) patch.policyNumber = input.policyNumber;
    if (input.coverageNotes !== undefined) patch.coverageNotes = input.coverageNotes;
    if (input.claimContact !== undefined) patch.claimContact = input.claimContact;
    if (nextPrimary !== undefined) patch.isPrimary = nextPrimary;

    const rows = await tx
      .update(petInsurancePolicies)
      .set({ ...patch, updatedBy: checked.userId, updatedAt: new Date() })
      .where(
        and(
          eq(petInsurancePolicies.id, policyId),
          eq(petInsurancePolicies.petId, petId),
        ),
      )
      .returning();
    return rows[0]!;
  });

  const changed: string[] = [];
  const pairs: Array<[string, unknown, unknown]> = [
    ["provider", input.provider, row.provider],
    ["policyNumber", input.policyNumber, row.policyNumber],
    ["coverageNotes", input.coverageNotes, row.coverageNotes],
    ["claimContact", input.claimContact, row.claimContact],
  ];
  for (const [field, next, previous] of pairs) {
    if (next !== undefined && (next ?? null) !== (previous ?? null)) changed.push(field);
  }
  if (updated.isPrimary !== row.isPrimary) changed.push("isPrimary");

  await writePetAudit(checked, {
    action: "pet_insurance_policy.update",
    entityType: "pet_insurance_policy",
    entityId: policyId,
    fields: changed,
  });
  return serializeInsurancePolicy(updated);
}

export async function deleteInsurancePolicy(
  actor: Actor,
  petId: string,
  policyId: string,
  purge = false,
): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet_insurance");
  const pet = await getPetRow(petId);
  const row = await getPolicyRow(petId, policyId);

  if (purge) {
    requirePetAdmin(checked);
    await db.transaction(async (tx) => {
      await tx
        .delete(petInsurancePolicies)
        .where(
          and(
            eq(petInsurancePolicies.id, policyId),
            eq(petInsurancePolicies.petId, petId),
          ),
        );
      if (row.isPrimary && !row.archivedAt) {
        await promoteOldestOtherActive(tx, petId, policyId);
      }
    });
    await writePetAudit(checked, {
      action: "pet_insurance_policy.purge",
      entityType: "pet_insurance_policy",
      entityId: policyId,
      fields: [],
    });
    return;
  }

  ensurePetWritable(pet);
  if (row.archivedAt) return;

  await db.transaction(async (tx) => {
    await tx
      .update(petInsurancePolicies)
      .set({ archivedAt: new Date(), updatedBy: checked.userId, updatedAt: new Date() })
      .where(
        and(
          eq(petInsurancePolicies.id, policyId),
          eq(petInsurancePolicies.petId, petId),
        ),
      );
    if (row.isPrimary) {
      await promoteOldestOtherActive(tx, petId, policyId);
    }
  });

  await writePetAudit(checked, {
    action: "pet_insurance_policy.archive",
    entityType: "pet_insurance_policy",
    entityId: policyId,
    fields: ["archivedAt"],
  });
}
