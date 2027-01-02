import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { petHandlingInstructions } from "@/server/db/schema/pets";
import type { Actor } from "@/server/auth/types";
import { requirePetAccess, requirePetAdmin } from "./authorization";
import { ensurePetWritable, getPetRow, writePetAudit } from "./common";
import {
  serializeHandlingInstructions,
  type HandlingInstructionsDto,
} from "./serializers";

type HandlingRow = typeof petHandlingInstructions.$inferSelect;

export interface PutHandlingInstructionsInput {
  careNotes?: string | null;
  feedingInstructions?: string | null;
  medicationInstructions?: string | null;
  behaviorWarnings?: string | null;
  sitterContactRules?: string | null;
  ownerContactName?: string | null;
  ownerContactPhone?: string | null;
  ownerContactEmail?: string | null;
  backupContactName?: string | null;
  backupContactPhone?: string | null;
}

const CONTENT_FIELDS = [
  "careNotes",
  "feedingInstructions",
  "medicationInstructions",
  "behaviorWarnings",
  "sitterContactRules",
  "ownerContactName",
  "ownerContactPhone",
  "ownerContactEmail",
  "backupContactName",
  "backupContactPhone",
] as const;

async function getActiveRow(petId: string): Promise<HandlingRow | null> {
  const rows = await db
    .select()
    .from(petHandlingInstructions)
    .where(
      and(
        eq(petHandlingInstructions.petId, petId),
        isNull(petHandlingInstructions.archivedAt),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function getHandlingInstructions(
  actor: Actor,
  petId: string,
): Promise<HandlingInstructionsDto | null> {
  requirePetAccess(actor, "read", "pet_handling");
  await getPetRow(petId);
  const row = await getActiveRow(petId);
  return row ? serializeHandlingInstructions(row) : null;
}

export async function putHandlingInstructions(
  actor: Actor,
  petId: string,
  input: PutHandlingInstructionsInput,
): Promise<HandlingInstructionsDto> {
  const checked = requirePetAccess(actor, "write", "pet_handling");
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);

  const values: Record<string, string | null> = {};
  for (const field of CONTENT_FIELDS) {
    values[field] = input[field] ?? null;
  }

  const existing = await getActiveRow(petId);
  if (existing) {
    const changed = CONTENT_FIELDS.filter(
      (field) => (existing[field] ?? null) !== values[field],
    );
    const rows = await db
      .update(petHandlingInstructions)
      .set({
        ...values,
        updatedBy: checked.userId,
        updatedAt: new Date(),
      })
      .where(eq(petHandlingInstructions.id, existing.id))
      .returning();
    const updated = rows[0] ?? existing;
    await writePetAudit(checked, {
      action: "pet_handling_instructions.update",
      entityType: "pet_handling_instructions",
      entityId: updated.id,
      fields: changed,
    });
    return serializeHandlingInstructions(updated);
  }

  const rows = await db
    .insert(petHandlingInstructions)
    .values({
      petId,
      ...values,
      createdBy: checked.userId,
      updatedBy: checked.userId,
    })
    .returning();
  const inserted = rows[0]!;
  await writePetAudit(checked, {
    action: "pet_handling_instructions.create",
    entityType: "pet_handling_instructions",
    entityId: inserted.id,
    fields: CONTENT_FIELDS.filter((field) => values[field] !== null),
  });
  return serializeHandlingInstructions(inserted);
}

export async function deleteHandlingInstructions(
  actor: Actor,
  petId: string,
  purge = false,
): Promise<void> {
  const checked = requirePetAccess(actor, "write", "pet_handling");
  const pet = await getPetRow(petId);

  if (purge) {
    requirePetAdmin(checked);
    await db
      .delete(petHandlingInstructions)
      .where(eq(petHandlingInstructions.petId, petId));
    await writePetAudit(checked, {
      action: "pet_handling_instructions.purge",
      entityType: "pet_handling_instructions",
      entityId: petId,
      fields: [],
    });
    return;
  }

  ensurePetWritable(pet);
  const existing = await getActiveRow(petId);
  if (!existing) return;

  await db
    .update(petHandlingInstructions)
    .set({ archivedAt: new Date(), updatedBy: checked.userId, updatedAt: new Date() })
    .where(eq(petHandlingInstructions.id, existing.id));
  await writePetAudit(checked, {
    action: "pet_handling_instructions.archive",
    entityType: "pet_handling_instructions",
    entityId: existing.id,
    fields: ["archivedAt"],
  });
}
