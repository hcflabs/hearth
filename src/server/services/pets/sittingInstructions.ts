import { and, asc, eq, exists, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import {
  petEmergencyVets,
  petHandlingInstructions,
  petSittingInstructionOverrides,
  pets,
  sittingInstructionPets,
  sittingInstructions,
  type SittingInstructionKind,
  type SittingInstructionScope,
} from "@/server/db/schema/pets";
import type { Actor } from "@/server/auth/types";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import {
  buildSittingInstructionsDocument,
  resolveApplicablePets,
  sittingInstructionsPdfFileName,
} from "@/lib/sitting-instructions-document";
import { renderSittingInstructionsPdf } from "@/lib/sitting-instructions-pdf";
import { requirePetAccess, requirePetAdmin } from "./authorization";
import {
  assertUuidParam,
  ensureChildWritable,
  ensurePetWritable,
  getPetRow,
  writePetAudit,
} from "./common";
import {
  serializePetSittingInstructionOverride,
  serializeSittingInstruction,
  type PetSittingInstructionOverrideDto,
  type SittingInstructionDto,
} from "./serializers";

type InstructionRow = typeof sittingInstructions.$inferSelect;
type OverrideRow = typeof petSittingInstructionOverrides.$inferSelect;

export interface ListSittingInstructionsInput {
  kind?: SittingInstructionKind | null;
  scope?: SittingInstructionScope | null;
  petId?: string | null;
  includeArchived?: boolean;
  page: number;
  limit: number;
}

export interface CreateSittingInstructionInput {
  kind: SittingInstructionKind;
  title: string;
  content: string;
  scope?: SittingInstructionScope;
  petIds?: string[];
}

export interface UpdateSittingInstructionInput {
  kind?: SittingInstructionKind;
  title?: string;
  content?: string;
  scope?: SittingInstructionScope;
  petIds?: string[];
}

export interface PetSittingInstructionsDto {
  sittingInstructions: SittingInstructionDto[];
  override: PetSittingInstructionOverrideDto | null;
}

async function loadPetIdsForInstructions(instructionIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (instructionIds.length === 0) return map;
  const rows = await db
    .select({
      instructionId: sittingInstructionPets.instructionId,
      petId: sittingInstructionPets.petId,
    })
    .from(sittingInstructionPets)
    .where(inArray(sittingInstructionPets.instructionId, instructionIds))
    .orderBy(asc(sittingInstructionPets.petId));
  for (const row of rows) {
    const current = map.get(row.instructionId) ?? [];
    current.push(row.petId);
    map.set(row.instructionId, current);
  }
  return map;
}

async function validatePetIds(input: string[]): Promise<string[]> {
  const unique = [...new Set(input)];
  if (unique.length === 0) {
    throw new ValidationError("Choose at least one pet.", {
      petIds: ["Choose at least one pet."],
    });
  }
  if (unique.length > 200) {
    throw new ValidationError("Choose 200 pets or fewer.", {
      petIds: ["Choose 200 pets or fewer."],
    });
  }
  const rows = await db
    .select({ id: pets.id })
    .from(pets)
    .where(and(inArray(pets.id, unique), isNull(pets.archivedAt)));
  const found = new Set(rows.map((row) => row.id));
  const missing = unique.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new ValidationError("Choose pets that are in your household.", {
      petIds: ["Choose pets that exist and aren't archived."],
    });
  }
  return unique;
}

async function getInstructionRow(instructionId: string): Promise<InstructionRow> {
  assertUuidParam(instructionId, "We couldn't find those sitting instructions.");
  const rows = await db
    .select()
    .from(sittingInstructions)
    .where(eq(sittingInstructions.id, instructionId))
    .limit(1);
  const row = rows[0];
  if (!row) throw new NotFoundError("We couldn't find those sitting instructions.");
  return row;
}

async function getActiveOverrideRow(petId: string): Promise<OverrideRow | null> {
  const rows = await db
    .select()
    .from(petSittingInstructionOverrides)
    .where(
      and(
        eq(petSittingInstructionOverrides.petId, petId),
        isNull(petSittingInstructionOverrides.archivedAt),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

function applicableToPetCondition(petId: string): SQL {
  return or(
    eq(sittingInstructions.scope, "all_pets"),
    exists(
      db
        .select({ one: sql`1` })
        .from(sittingInstructionPets)
        .where(
          and(
            eq(sittingInstructionPets.instructionId, sittingInstructions.id),
            eq(sittingInstructionPets.petId, petId),
          ),
        ),
    ),
  )!;
}

export async function listSittingInstructions(
  actor: Actor,
  input: ListSittingInstructionsInput,
): Promise<{
  sittingInstructions: SittingInstructionDto[];
  total: number;
  page: number;
  limit: number;
}> {
  requirePetAccess(actor, "read", "pet_handling");

  const conditions: SQL[] = [];
  if (!input.includeArchived) conditions.push(isNull(sittingInstructions.archivedAt));
  if (input.kind) conditions.push(eq(sittingInstructions.kind, input.kind));
  if (input.scope) conditions.push(eq(sittingInstructions.scope, input.scope));
  if (input.petId) {
    await getPetRow(input.petId);
    conditions.push(applicableToPetCondition(input.petId));
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const rows = await db
    .select()
    .from(sittingInstructions)
    .where(where)
    .orderBy(
      asc(sittingInstructions.kind),
      asc(sittingInstructions.createdAt),
      asc(sittingInstructions.id),
    )
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  const count = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(sittingInstructions)
    .where(where);
  const total = count[0]?.n ?? 0;

  const petIdsByInstruction = await loadPetIdsForInstructions(rows.map((row) => row.id));
  return {
    sittingInstructions: rows.map((row) =>
      serializeSittingInstruction(row, petIdsByInstruction.get(row.id) ?? []),
    ),
    total,
    page: input.page,
    limit: input.limit,
  };
}

export async function getSittingInstruction(
  actor: Actor,
  instructionId: string,
): Promise<SittingInstructionDto> {
  requirePetAccess(actor, "read", "pet_handling");
  const row = await getInstructionRow(instructionId);
  const petIds = await loadPetIdsForInstructions([row.id]);
  return serializeSittingInstruction(row, petIds.get(row.id) ?? []);
}

export async function createSittingInstruction(
  actor: Actor,
  input: CreateSittingInstructionInput,
): Promise<SittingInstructionDto> {
  const checked = requirePetAccess(actor, "write", "pet_handling");
  const scope = input.scope ?? "all_pets";
  const petIds =
    scope === "selected_pets" ? await validatePetIds(input.petIds ?? []) : [];

  const inserted = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(sittingInstructions)
      .values({
        kind: input.kind,
        title: input.title,
        content: input.content,
        scope,
        createdBy: checked.userId,
        updatedBy: checked.userId,
      })
      .returning();
    const created = rows[0]!;
    if (petIds.length > 0) {
      await tx
        .insert(sittingInstructionPets)
        .values(petIds.map((petId) => ({ instructionId: created.id, petId })));
    }
    return created;
  });

  await writePetAudit(checked, {
    action: "sitting_instruction.create",
    entityType: "sitting_instruction",
    entityId: inserted.id,
    fields: [
      "kind",
      "title",
      "content",
      "scope",
      ...(petIds.length > 0 ? ["petIds"] : []),
    ],
  });

  return serializeSittingInstruction(inserted, petIds);
}

export async function updateSittingInstruction(
  actor: Actor,
  instructionId: string,
  input: UpdateSittingInstructionInput,
): Promise<SittingInstructionDto> {
  const checked = requirePetAccess(actor, "write", "pet_handling");
  const existing = await getInstructionRow(instructionId);
  ensureChildWritable(existing.archivedAt);

  const nextScope = input.scope ?? existing.scope;
  let nextPetIds: string[];
  if (nextScope === "all_pets") {
    nextPetIds = [];
  } else if (input.petIds !== undefined) {
    nextPetIds = await validatePetIds(input.petIds);
  } else if (existing.scope === "selected_pets") {
    const current = await loadPetIdsForInstructions([existing.id]);
    nextPetIds = await validatePetIds(current.get(existing.id) ?? []);
  } else {
    throw new ValidationError("Choose at least one pet.", {
      petIds: ["Choose at least one pet."],
    });
  }

  const currentPetIds = (await loadPetIdsForInstructions([existing.id])).get(existing.id) ?? [];
  const sortedCurrentPetIds = [...currentPetIds].sort();
  const sortedNextPetIds = [...nextPetIds].sort();
  const petIdsChanged =
    existing.scope !== nextScope ||
    sortedCurrentPetIds.length !== sortedNextPetIds.length ||
    sortedCurrentPetIds.some((id, index) => id !== sortedNextPetIds[index]);

  const changed: string[] = [];
  const patch: Partial<typeof sittingInstructions.$inferInsert> = {};
  if (input.kind !== undefined && input.kind !== existing.kind) {
    patch.kind = input.kind;
    changed.push("kind");
  }
  if (input.title !== undefined && input.title !== existing.title) {
    patch.title = input.title;
    changed.push("title");
  }
  if (input.content !== undefined && input.content !== existing.content) {
    patch.content = input.content;
    changed.push("content");
  }
  if (input.scope !== undefined && input.scope !== existing.scope) {
    patch.scope = input.scope;
    changed.push("scope");
  }
  if (petIdsChanged) changed.push("petIds");

  const updated = await db.transaction(async (tx) => {
    const rows = await tx
      .update(sittingInstructions)
      .set({
        ...patch,
        ...(input.scope !== undefined ? { scope: nextScope } : {}),
        updatedBy: checked.userId,
        updatedAt: new Date(),
      })
      .where(eq(sittingInstructions.id, existing.id))
      .returning();
    const row = rows[0] ?? existing;
    if (petIdsChanged) {
      await tx
        .delete(sittingInstructionPets)
        .where(eq(sittingInstructionPets.instructionId, existing.id));
      if (nextScope === "selected_pets" && nextPetIds.length > 0) {
        await tx
          .insert(sittingInstructionPets)
          .values(nextPetIds.map((petId) => ({ instructionId: existing.id, petId })));
      }
    }
    return row;
  });

  await writePetAudit(checked, {
    action: "sitting_instruction.update",
    entityType: "sitting_instruction",
    entityId: updated.id,
    fields: changed,
  });

  return serializeSittingInstruction(
    updated,
    updated.scope === "selected_pets" ? nextPetIds : [],
  );
}

export async function deleteSittingInstruction(
  actor: Actor,
  instructionId: string,
  purge = false,
): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet_handling");
  const existing = await getInstructionRow(instructionId);

  if (purge) {
    requirePetAdmin(checked);
    await db.delete(sittingInstructions).where(eq(sittingInstructions.id, existing.id));
    await writePetAudit(checked, {
      action: "sitting_instruction.purge",
      entityType: "sitting_instruction",
      entityId: existing.id,
      fields: [],
    });
    return;
  }

  if (existing.archivedAt) return;
  await db
    .update(sittingInstructions)
    .set({
      archivedAt: new Date(),
      updatedBy: checked.userId,
      updatedAt: new Date(),
    })
    .where(eq(sittingInstructions.id, existing.id));
  await writePetAudit(checked, {
    action: "sitting_instruction.archive",
    entityType: "sitting_instruction",
    entityId: existing.id,
    fields: ["archivedAt"],
  });
}

export async function getPetSittingInstructions(
  actor: Actor,
  petId: string,
  kind?: SittingInstructionKind | null,
): Promise<PetSittingInstructionsDto> {
  requirePetAccess(actor, "read", "pet_handling");
  await getPetRow(petId);

  const conditions: SQL[] = [
    isNull(sittingInstructions.archivedAt),
    applicableToPetCondition(petId),
  ];
  if (kind) conditions.push(eq(sittingInstructions.kind, kind));

  const rows = await db
    .select()
    .from(sittingInstructions)
    .where(and(...conditions))
    .orderBy(
      asc(sittingInstructions.kind),
      asc(sittingInstructions.createdAt),
      asc(sittingInstructions.id),
    );
  const petIdsByInstruction = await loadPetIdsForInstructions(rows.map((row) => row.id));
  const override = await getActiveOverrideRow(petId);

  return {
    sittingInstructions: rows.map((row) =>
      serializeSittingInstruction(row, petIdsByInstruction.get(row.id) ?? []),
    ),
    override: override ? serializePetSittingInstructionOverride(override) : null,
  };
}

export async function getPetSittingInstructionOverride(
  actor: Actor,
  petId: string,
): Promise<PetSittingInstructionOverrideDto | null> {
  requirePetAccess(actor, "read", "pet_handling");
  await getPetRow(petId);
  const row = await getActiveOverrideRow(petId);
  return row ? serializePetSittingInstructionOverride(row) : null;
}

export async function putPetSittingInstructionOverride(
  actor: Actor,
  petId: string,
  input: { content: string },
): Promise<PetSittingInstructionOverrideDto> {
  const checked = requirePetAccess(actor, "write", "pet_handling");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);

  const existing = await getActiveOverrideRow(petId);
  const now = new Date();
  if (existing) {
    const rows = await db
      .update(petSittingInstructionOverrides)
      .set({
        content: input.content,
        needsReview: false,
        reviewedAt: now,
        updatedBy: checked.userId,
        updatedAt: now,
      })
      .where(eq(petSittingInstructionOverrides.id, existing.id))
      .returning();
    const updated = rows[0] ?? existing;
    const wasReview = existing.needsReview;
    await writePetAudit(checked, {
      action: wasReview
        ? "pet_sitting_instruction_override.review"
        : "pet_sitting_instruction_override.update",
      entityType: "pet_sitting_instruction_override",
      entityId: updated.id,
      fields: ["content", "needsReview"],
    });
    return serializePetSittingInstructionOverride(updated);
  }

  const rows = await db
    .insert(petSittingInstructionOverrides)
    .values({
      petId,
      content: input.content,
      needsReview: false,
      reviewedAt: now,
      createdBy: checked.userId,
      updatedBy: checked.userId,
    })
    .returning();
  const inserted = rows[0]!;
  await writePetAudit(checked, {
    action: "pet_sitting_instruction_override.create",
    entityType: "pet_sitting_instruction_override",
    entityId: inserted.id,
    fields: ["content"],
  });
  return serializePetSittingInstructionOverride(inserted);
}

export interface SittingInstructionsPdfExport {
  pdf: Buffer;
  filename: string;
  instructionCount: number;
  petCount: number;
}

const EMPTY_SITTING_INSTRUCTIONS_MESSAGE =
  "There are no sitting instructions to export yet. Add house-sitting or pet-sitting instructions first.";

/**
 * Renders the active household sitting instructions (both kinds) plus the
 * covered pets and any emergency contacts into a print-safe PDF. Read access
 * is enough: the document contains only sitter-facing handoff content.
 */
export async function exportSittingInstructionsPdf(
  actor: Actor,
): Promise<SittingInstructionsPdfExport> {
  const checked = requirePetAccess(actor, "read", "pet_handling");
  const rows = await db
    .select()
    .from(sittingInstructions)
    .where(isNull(sittingInstructions.archivedAt))
    .orderBy(
      asc(sittingInstructions.kind),
      asc(sittingInstructions.createdAt),
      asc(sittingInstructions.id),
    );
  if (rows.length === 0) {
    throw new NotFoundError(EMPTY_SITTING_INSTRUCTIONS_MESSAGE);
  }

  const petIdsByInstruction = await loadPetIdsForInstructions(rows.map((row) => row.id));
  const instructions = rows.map((row) => ({
    kind: row.kind,
    title: row.title,
    content: row.content,
    scope: row.scope,
    petIds: petIdsByInstruction.get(row.id) ?? [],
  }));

  const petRows = await db
    .select({
      id: pets.id,
      name: pets.name,
      species: pets.species,
      breed: pets.breed,
      archivedAt: pets.archivedAt,
    })
    .from(pets)
    .where(isNull(pets.archivedAt))
    .orderBy(asc(pets.name));
  const applicablePetIds = resolveApplicablePets(instructions, petRows).map((pet) => pet.id);

  const handling =
    applicablePetIds.length > 0
      ? await db
          .select({
            petId: petHandlingInstructions.petId,
            ownerContactName: petHandlingInstructions.ownerContactName,
            ownerContactPhone: petHandlingInstructions.ownerContactPhone,
            ownerContactEmail: petHandlingInstructions.ownerContactEmail,
            backupContactName: petHandlingInstructions.backupContactName,
            backupContactPhone: petHandlingInstructions.backupContactPhone,
          })
          .from(petHandlingInstructions)
          .where(
            and(
              inArray(petHandlingInstructions.petId, applicablePetIds),
              isNull(petHandlingInstructions.archivedAt),
            ),
          )
      : [];
  const emergencyVets =
    applicablePetIds.length > 0
      ? await db
          .select({
            petId: petEmergencyVets.petId,
            clinicName: petEmergencyVets.clinicName,
            phone: petEmergencyVets.phone,
            addressLine1: petEmergencyVets.addressLine1,
            addressLine2: petEmergencyVets.addressLine2,
            city: petEmergencyVets.city,
            region: petEmergencyVets.region,
            postalCode: petEmergencyVets.postalCode,
            country: petEmergencyVets.country,
            hours: petEmergencyVets.hours,
          })
          .from(petEmergencyVets)
          .where(
            and(
              inArray(petEmergencyVets.petId, applicablePetIds),
              isNull(petEmergencyVets.archivedAt),
            ),
          )
      : [];

  const document = buildSittingInstructionsDocument({
    instructions,
    pets: petRows,
    handling,
    emergencyVets,
    generatedAt: new Date(),
  });
  if (!document) {
    throw new NotFoundError(EMPTY_SITTING_INSTRUCTIONS_MESSAGE);
  }

  const pdf = await renderSittingInstructionsPdf(document);

  await writePetAudit(checked, {
    action: "sitting_instruction.export",
    entityType: "sitting_instruction",
    entityId: "household",
    fields: ["pdf"],
  });

  return {
    pdf,
    filename: sittingInstructionsPdfFileName(document.generatedAt),
    instructionCount: rows.length,
    petCount: document.pets.length,
  };
}

export async function deletePetSittingInstructionOverride(
  actor: Actor,
  petId: string,
  purge = false,
): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet_handling");
  const pet = await getPetRow(petId);

  if (purge) {
    requirePetAdmin(checked);
    await db
      .delete(petSittingInstructionOverrides)
      .where(eq(petSittingInstructionOverrides.petId, petId));
    await writePetAudit(checked, {
      action: "pet_sitting_instruction_override.purge",
      entityType: "pet_sitting_instruction_override",
      entityId: petId,
      fields: [],
    });
    return;
  }

  ensurePetWritable(pet);
  const existing = await getActiveOverrideRow(petId);
  if (!existing) return;
  await db
    .update(petSittingInstructionOverrides)
    .set({
      archivedAt: new Date(),
      updatedBy: checked.userId,
      updatedAt: new Date(),
    })
    .where(eq(petSittingInstructionOverrides.id, existing.id));
  await writePetAudit(checked, {
    action: "pet_sitting_instruction_override.archive",
    entityType: "pet_sitting_instruction_override",
    entityId: existing.id,
    fields: ["archivedAt"],
  });
}
