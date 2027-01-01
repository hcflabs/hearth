import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { pets } from "@/server/db/schema/pets";
import type { AuditEntityType } from "@/server/db/schema/audit";
import type { Actor } from "@/server/auth/types";
import { ConflictError, NotFoundError } from "@/server/http/errors";
import { writeAudit } from "../audit";

export type PetRow = typeof pets.$inferSelect;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function assertUuidParam(value: string, message: string): void {
  if (!isUuid(value)) throw new NotFoundError(message);
}

/** Loads a pet row (archived included) or throws 404. */
export async function getPetRow(petId: string): Promise<PetRow> {
  assertUuidParam(petId, "We couldn't find that pet.");
  const rows = await db.select().from(pets).where(eq(pets.id, petId)).limit(1);
  const pet = rows[0];
  if (!pet) throw new NotFoundError("We couldn't find that pet.");
  return pet;
}

export function ensurePetWritable(pet: PetRow): void {
  if (pet.archivedAt) {
    throw new ConflictError("This pet is archived. It's read-only.");
  }
}

export function ensureChildWritable(archivedAt: Date | null): void {
  if (archivedAt) {
    throw new ConflictError("This record is archived. It's read-only.");
  }
}

export async function getWritablePetRow(petId: string): Promise<PetRow> {
  const pet = await getPetRow(petId);
  ensurePetWritable(pet);
  return pet;
}

/**
 * Writes a pet audit event. Diff contains only changed API field names — never
 * values (no sensitive or sitter-safe data, filenames, addresses, or notes).
 */
export async function writePetAudit(
  actor: Actor,
  input: {
    action: string;
    entityType: AuditEntityType;
    entityId: string;
    fields: string[];
  },
): Promise<void> {
  await writeAudit(actor, {
    propertyId: null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    diff: { fields: input.fields },
  });
}

/** Returns keys from `patch` present (not undefined) whose values differ from `current`. */
export function changedFieldNames(
  patch: Record<string, unknown>,
  current: Record<string, unknown>,
): string[] {
  return Object.keys(patch).filter((key) => {
    const next = patch[key];
    if (next === undefined) return false;
    const previous = current[key];
    if (typeof next === "number" || typeof previous === "string") {
      if (typeof next === "number" && typeof previous === "string") {
        return Number(previous) !== next;
      }
    }
    return previous !== next;
  });
}

export function isoString(value: Date): string {
  return value.toISOString();
}

export function isoStringOrNull(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}
