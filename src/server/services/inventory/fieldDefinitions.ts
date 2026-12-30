import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { itemFieldDefinitions, type ItemFieldType } from "@/server/db/schema/inventory";
import type { Actor } from "@/server/auth/types";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";
import { writeAudit } from "../audit";
import { requirePropertyAccess } from "../authorization";

export type ItemFieldDefinition = typeof itemFieldDefinitions.$inferSelect;

export const FIELD_TYPES: readonly ItemFieldType[] = [
  "text",
  "number",
  "date",
  "boolean",
  "select",
];

export interface CreateFieldDefinitionInput {
  key: string;
  label: string;
  type: ItemFieldType | string;
  options?: string[] | null;
  required?: boolean;
}

export type UpdateFieldDefinitionInput = Partial<CreateFieldDefinitionInput>;

function parseFieldType(value: unknown): ItemFieldType {
  if (typeof value === "string" && (FIELD_TYPES as readonly string[]).includes(value)) {
    return value as ItemFieldType;
  }
  throw new ValidationError("Choose a field type.", {
    type: ["Choose one of the supported field types."],
  });
}

function normalizeKey(value: unknown): string {
  const key = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!key) {
    throw new ValidationError("Give this field a key.", { key: ["A field key is required."] });
  }
  if (!/^[a-z][a-z0-9_]*$/.test(key) || key.length > 64) {
    throw new ValidationError(
      "Use lowercase letters, numbers, and underscores, starting with a letter.",
      { key: ["Keys look like voltage or purchase_reason."] },
    );
  }
  return key;
}

function normalizeLabel(value: unknown): string {
  const label = typeof value === "string" ? value.trim() : "";
  if (!label) {
    throw new ValidationError("Give this field a label.", { label: ["A label is required."] });
  }
  if (label.length > 120) {
    throw new ValidationError("That label is a little too long.", {
      label: ["Keep the label under 120 characters."],
    });
  }
  return label;
}

function normalizeOptions(
  type: ItemFieldType,
  options: string[] | null | undefined,
): string[] | null {
  if (type !== "select") return null;
  const cleaned: string[] = [];
  for (const option of options ?? []) {
    if (typeof option !== "string") continue;
    const trimmed = option.trim();
    if (trimmed && !cleaned.includes(trimmed)) cleaned.push(trimmed);
  }
  if (cleaned.length === 0) {
    throw new ValidationError("Add at least one choice for a choice field.", {
      options: ["Choice fields need one or more options."],
    });
  }
  return cleaned;
}

async function getDefinition(definitionId: string): Promise<ItemFieldDefinition> {
  if (!definitionId || typeof definitionId !== "string") {
    throw new NotFoundError("We couldn't find that field.");
  }
  const rows = await db
    .select()
    .from(itemFieldDefinitions)
    .where(eq(itemFieldDefinitions.id, definitionId))
    .limit(1);
  const definition = rows[0];
  if (!definition) throw new NotFoundError("We couldn't find that field.");
  return definition;
}

async function assertKeyAvailable(
  propertyId: string,
  key: string,
  excludeId?: string,
): Promise<void> {
  const conditions = [
    eq(itemFieldDefinitions.propertyId, propertyId),
    sql`lower(${itemFieldDefinitions.key}) = ${key.toLowerCase()}`,
  ];
  if (excludeId) conditions.push(ne(itemFieldDefinitions.id, excludeId));
  const rows = await db
    .select({ id: itemFieldDefinitions.id })
    .from(itemFieldDefinitions)
    .where(and(...conditions))
    .limit(1);
  if (rows[0]) {
    throw new ConflictError("There's already a field with that key.");
  }
}

export async function listFieldDefinitions(
  actor: Actor,
  propertyId: string,
): Promise<ItemFieldDefinition[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  return db
    .select()
    .from(itemFieldDefinitions)
    .where(eq(itemFieldDefinitions.propertyId, propertyId))
    .orderBy(asc(itemFieldDefinitions.sortOrder), asc(itemFieldDefinitions.label));
}

export async function createFieldDefinition(
  actor: Actor,
  propertyId: string,
  input: CreateFieldDefinitionInput,
): Promise<ItemFieldDefinition> {
  await requirePropertyAccess(actor, propertyId, "editor", "write");
  const key = normalizeKey(input.key);
  const label = normalizeLabel(input.label);
  const type = parseFieldType(input.type);
  const options = normalizeOptions(type, input.options);
  await assertKeyAvailable(propertyId, key);

  const inserted = await db
    .insert(itemFieldDefinitions)
    .values({
      propertyId,
      key,
      label,
      type,
      options,
      required: Boolean(input.required),
    })
    .returning();
  const definition = inserted[0];
  if (!definition) throw new Error("Field definition insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "field_definition.create",
    entityType: "item_field_definition",
    entityId: definition.id,
    diff: { key: definition.key, label: definition.label, type: definition.type },
  });

  return definition;
}

export async function updateFieldDefinition(
  actor: Actor,
  definitionId: string,
  input: UpdateFieldDefinitionInput,
): Promise<ItemFieldDefinition> {
  const existing = await getDefinition(definitionId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const updates: Partial<typeof itemFieldDefinitions.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  const nextType = input.type !== undefined ? parseFieldType(input.type) : existing.type;

  if (input.key !== undefined) {
    const key = normalizeKey(input.key);
    if (key.toLowerCase() !== existing.key.toLowerCase()) {
      await assertKeyAvailable(existing.propertyId, key, definitionId);
    }
    if (key !== existing.key) {
      updates.key = key;
      diff.key = { from: existing.key, to: key };
    }
  }
  if (input.label !== undefined) {
    const label = normalizeLabel(input.label);
    if (label !== existing.label) {
      updates.label = label;
      diff.label = { from: existing.label, to: label };
    }
  }
  if (nextType !== existing.type) {
    updates.type = nextType;
    diff.type = { from: existing.type, to: nextType };
  }
  if (input.type !== undefined || input.options !== undefined) {
    const rawOptions = input.options !== undefined ? input.options : existing.options;
    const options = normalizeOptions(nextType, rawOptions);
    if (JSON.stringify(options) !== JSON.stringify(existing.options)) {
      updates.options = options;
      diff.options = { from: existing.options, to: options };
    }
  }
  if (input.required !== undefined) {
    const required = Boolean(input.required);
    if (required !== existing.required) {
      updates.required = required;
      diff.required = { from: existing.required, to: required };
    }
  }

  if (Object.keys(updates).length === 0) return existing;

  updates.updatedAt = new Date();

  const updatedRows = await db
    .update(itemFieldDefinitions)
    .set(updates)
    .where(eq(itemFieldDefinitions.id, definitionId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that field.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "field_definition.update",
    entityType: "item_field_definition",
    entityId: definitionId,
    diff,
  });

  return updated;
}

export async function archiveFieldDefinition(actor: Actor, definitionId: string): Promise<void> {
  const existing = await getDefinition(definitionId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  await db.delete(itemFieldDefinitions).where(eq(itemFieldDefinitions.id, definitionId));

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "field_definition.archive",
    entityType: "item_field_definition",
    entityId: definitionId,
    diff: { key: existing.key, label: existing.label, archived: true },
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseDateValue(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10) === value ? value : null;
}

function validateValue(
  definition: ItemFieldDefinition,
  value: unknown,
): unknown {
  switch (definition.type) {
    case "text":
      if (typeof value !== "string") {
        throw new ValidationError(`${definition.label} should be text.`, {
          [definition.key]: ["Enter text."],
        });
      }
      return value;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new ValidationError(`${definition.label} should be a number.`, {
          [definition.key]: ["Enter a number."],
        });
      }
      return value;
    case "date": {
      const parsed = parseDateValue(value);
      if (!parsed) {
        throw new ValidationError(`${definition.label} should be a date like 2026-01-31.`, {
          [definition.key]: ["Enter a date as YYYY-MM-DD."],
        });
      }
      return parsed;
    }
    case "boolean":
      if (typeof value !== "boolean") {
        throw new ValidationError(`${definition.label} should be yes or no.`, {
          [definition.key]: ["Choose yes or no."],
        });
      }
      return value;
    case "select": {
      const options = definition.options ?? [];
      if (typeof value !== "string" || !options.includes(value)) {
        throw new ValidationError(`${definition.label} must be one of the listed choices.`, {
          [definition.key]: [`Choose one of: ${options.join(", ")}.`],
        });
      }
      return value;
    }
    default:
      throw new ValidationError(`Unknown field type for ${definition.label}.`);
  }
}

/**
 * Validates a custom_fields payload against the property's field definitions.
 * Rejects unknown keys, missing required fields, and type mismatches.
 */
export async function validateCustomFields(
  propertyId: string,
  values: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (!isPlainObject(values)) {
    throw new ValidationError("Custom fields must be an object.");
  }

  const definitions = await db
    .select()
    .from(itemFieldDefinitions)
    .where(eq(itemFieldDefinitions.propertyId, propertyId));

  const byKey = new Map(definitions.map((definition) => [definition.key.toLowerCase(), definition]));
  const normalizedValues = new Map(
    Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]),
  );

  const unknownKeys = [...normalizedValues.keys()].filter((key) => !byKey.has(key));
  if (unknownKeys.length > 0) {
    const issues: Record<string, string[]> = {};
    for (const key of unknownKeys) issues[key] = ["This field isn't defined for this property."];
    throw new ValidationError(`Unknown custom field: ${unknownKeys[0]}.`, issues);
  }

  const validated: Record<string, unknown> = {};
  for (const definition of definitions) {
    const raw = normalizedValues.get(definition.key.toLowerCase());
    const missing =
      raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");
    if (missing) {
      if (definition.required) {
        throw new ValidationError(`${definition.label} is required.`, {
          [definition.key]: ["This field is required."],
        });
      }
      continue;
    }
    validated[definition.key] = validateValue(definition, raw);
  }

  return validated;
}
