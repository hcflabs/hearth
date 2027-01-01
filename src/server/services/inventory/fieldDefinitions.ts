import { and, asc, eq, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/server/db";
import {
  itemFieldDefinitions,
  type ItemFieldType,
  type ItemFieldValidationRules,
} from "@/server/db/schema/inventory";
import type { Actor } from "@/server/auth/types";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";
import { writeAudit } from "../audit";
import { requirePropertyAccess } from "../authorization";
import {
  builtInFieldsForTemplate,
  findBuiltInFieldCollision,
  isReservedCommonFieldKey,
} from "./builtinFieldDefinitions";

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
  /** Null or "global" scopes the field to every item type; otherwise a template/type key. */
  scope?: string | null;
  /** Optional default applied when an item omits this field. */
  defaultValue?: unknown;
  /** Type-specific validation rules (bounds, length, pattern). */
  validationRules?: ItemFieldValidationRules | null;
}

export type UpdateFieldDefinitionInput = Partial<CreateFieldDefinitionInput>;

interface ValidatableDefinition {
  key: string;
  label: string;
  type: ItemFieldType;
  options: string[] | null;
  validationRules: ItemFieldValidationRules | null;
}

function parseFieldType(value: unknown): ItemFieldType {
  if (typeof value === "string" && (FIELD_TYPES as readonly string[]).includes(value)) {
    return value as ItemFieldType;
  }
  throw new ValidationError("Choose a field type.", {
    type: ["Choose one of the supported field types."],
  });
}

function normalizeScope(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new ValidationError("Choose a template for this field.", {
      scope: ["Use a template key like car, or leave it global."],
    });
  }
  const scope = value.trim().toLowerCase();
  if (!scope || scope === "global") return null;
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(scope)) {
    throw new ValidationError(
      "Template keys use lowercase letters, numbers, and underscores, starting with a letter.",
      { scope: ["Use a template key like car, or leave it global."] },
    );
  }
  return scope;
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

const RULE_KEYS_BY_TYPE: Record<ItemFieldType, readonly string[]> = {
  text: ["minLength", "maxLength", "pattern", "patternMessage"],
  number: ["min", "max", "integer"],
  date: [],
  boolean: [],
  select: [],
};

function normalizeValidationRules(
  type: ItemFieldType,
  raw: unknown,
): ItemFieldValidationRules | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new ValidationError("Validation rules must be an object.", {
      validationRules: ["Provide validation rules as an object."],
    });
  }
  const input = raw as Record<string, unknown>;
  const allowed = RULE_KEYS_BY_TYPE[type];
  const unknownKeys = Object.keys(input).filter((key) => !allowed.includes(key));
  if (unknownKeys.length > 0) {
    throw new ValidationError(
      `Validation rule \"${unknownKeys[0]}\" doesn't apply to ${type} fields.`,
      { validationRules: [`Allowed rules for ${type}: ${allowed.join(", ") || "none"}.`] },
    );
  }

  const rules: ItemFieldValidationRules = {};
  if (type === "text") {
    for (const key of ["minLength", "maxLength"] as const) {
      const value = input[key];
      if (value === undefined) continue;
      if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
        throw new ValidationError("Length rules must be whole numbers zero or more.", {
          validationRules: [`${key} must be a whole number zero or more.`],
        });
      }
      if (key === "maxLength" && value < 1) {
        throw new ValidationError("Maximum length must be at least one.", {
          validationRules: ["maxLength must be at least 1."],
        });
      }
      rules[key] = value;
    }
    if (
      rules.minLength !== undefined &&
      rules.maxLength !== undefined &&
      rules.minLength > rules.maxLength
    ) {
      throw new ValidationError("The minimum length can't be longer than the maximum.", {
        validationRules: ["minLength must not exceed maxLength."],
      });
    }
    if (input.pattern !== undefined) {
      if (typeof input.pattern !== "string" || input.pattern.length === 0 || input.pattern.length > 512) {
        throw new ValidationError("Pattern rules must be a short regular expression.", {
          validationRules: ["pattern must be a non-empty string under 512 characters."],
        });
      }
      try {
        new RegExp(input.pattern);
      } catch {
        throw new ValidationError("That pattern isn't a valid regular expression.", {
          validationRules: ["pattern must compile as a regular expression."],
        });
      }
      rules.pattern = input.pattern;
    }
    if (input.patternMessage !== undefined) {
      if (typeof input.patternMessage !== "string" || input.patternMessage.length > 200) {
        throw new ValidationError("Pattern messages must be text under 200 characters.", {
          validationRules: ["patternMessage must be text under 200 characters."],
        });
      }
      rules.patternMessage = input.patternMessage;
    }
  }

  if (type === "number") {
    for (const key of ["min", "max"] as const) {
      const value = input[key];
      if (value === undefined) continue;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new ValidationError("Numeric rules must be finite numbers.", {
          validationRules: [`${key} must be a finite number.`],
        });
      }
      rules[key] = value;
    }
    if (rules.min !== undefined && rules.max !== undefined && rules.min > rules.max) {
      throw new ValidationError("The minimum can't be above the maximum.", {
        validationRules: ["min must not exceed max."],
      });
    }
    if (input.integer !== undefined) {
      if (typeof input.integer !== "boolean") {
        throw new ValidationError("The integer rule must be true or false.", {
          validationRules: ["integer must be a boolean."],
        });
      }
      rules.integer = input.integer;
    }
  }

  return Object.keys(rules).length > 0 ? rules : null;
}

function normalizeDefaultValue(
  type: ItemFieldType,
  raw: unknown,
  options: string[] | null,
  validationRules: ItemFieldValidationRules | null,
): unknown {
  if (raw === undefined || raw === null) return null;
  return validateValue(
    {
      key: "default_value",
      label: "Default value",
      type,
      options,
      validationRules,
    },
    raw,
  );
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
  scope: string | null,
  excludeId?: string,
): Promise<void> {
  if (isReservedCommonFieldKey(key)) {
    throw new ValidationError(`The key \"${key}\" is reserved for a common item field.`, {
      key: ["This key collides with a reserved common field. Choose another key."],
    });
  }

  const builtInCollision = findBuiltInFieldCollision(key, scope);
  if (builtInCollision) {
    throw new ConflictError(
      `The key \"${key}\" is already used by the built-in ${builtInCollision.templateKey} template.`,
    );
  }

  const conditions = [
    eq(itemFieldDefinitions.propertyId, propertyId),
    sql`lower(${itemFieldDefinitions.key}) = ${key.toLowerCase()}`,
  ];
  if (excludeId) conditions.push(ne(itemFieldDefinitions.id, excludeId));
  const rows = await db
    .select({ id: itemFieldDefinitions.id, scope: itemFieldDefinitions.scope })
    .from(itemFieldDefinitions)
    .where(and(...conditions));

  const conflict = rows.some(
    (row) =>
      row.scope === null ||
      scope === null ||
      row.scope.toLowerCase() === scope.toLowerCase(),
  );
  if (conflict) {
    throw new ConflictError(
      scope
        ? `There's already a field with that key for the ${scope} template.`
        : "There's already a field with that key.",
    );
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
  const scope = normalizeScope(input.scope);
  const options = normalizeOptions(type, input.options);
  const validationRules = normalizeValidationRules(type, input.validationRules);
  const defaultValue = normalizeDefaultValue(type, input.defaultValue, options, validationRules);
  await assertKeyAvailable(propertyId, key, scope);

  const inserted = await db
    .insert(itemFieldDefinitions)
    .values({
      propertyId,
      key,
      label,
      type,
      options,
      scope,
      defaultValue,
      validationRules,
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
    diff: {
      key: definition.key,
      label: definition.label,
      type: definition.type,
      scope: definition.scope,
    },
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
  const nextScope = input.scope !== undefined ? normalizeScope(input.scope) : existing.scope;
  const nextKey = input.key !== undefined ? normalizeKey(input.key) : existing.key;

  if (nextKey !== existing.key || nextScope !== existing.scope) {
    await assertKeyAvailable(existing.propertyId, nextKey, nextScope, definitionId);
  }
  if (nextKey !== existing.key) {
    updates.key = nextKey;
    diff.key = { from: existing.key, to: nextKey };
  }
  if (nextScope !== existing.scope) {
    updates.scope = nextScope;
    diff.scope = { from: existing.scope, to: nextScope };
  }

  if (input.label !== undefined) {
    const label = normalizeLabel(input.label);
    if (label !== existing.label) {
      updates.label = label;
      diff.label = { from: existing.label, to: label };
    }
  }

  let nextOptions = existing.options;
  if (input.type !== undefined || input.options !== undefined) {
    nextOptions = normalizeOptions(
      nextType,
      input.options !== undefined ? input.options : existing.options,
    );
  }
  if (nextType !== existing.type) {
    updates.type = nextType;
    diff.type = { from: existing.type, to: nextType };
  }
  if (JSON.stringify(nextOptions) !== JSON.stringify(existing.options)) {
    updates.options = nextOptions;
    diff.options = { from: existing.options, to: nextOptions };
  }

  let nextRules = existing.validationRules;
  if (input.validationRules !== undefined || input.type !== undefined) {
    nextRules = normalizeValidationRules(
      nextType,
      input.validationRules !== undefined ? input.validationRules : existing.validationRules,
    );
  }
  if (JSON.stringify(nextRules ?? null) !== JSON.stringify(existing.validationRules ?? null)) {
    updates.validationRules = nextRules;
    diff.validationRules = { from: existing.validationRules, to: nextRules };
  }

  let nextDefault: unknown = existing.defaultValue ?? null;
  if (input.defaultValue !== undefined) {
    nextDefault = input.defaultValue;
  }
  if (
    input.defaultValue !== undefined ||
    input.type !== undefined ||
    input.options !== undefined ||
    input.validationRules !== undefined
  ) {
    nextDefault = normalizeDefaultValue(nextType, nextDefault, nextOptions, nextRules);
  }
  if (JSON.stringify(nextDefault ?? null) !== JSON.stringify(existing.defaultValue ?? null)) {
    updates.defaultValue = nextDefault as typeof updates.defaultValue;
    diff.defaultValue = { from: existing.defaultValue, to: nextDefault };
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

function validateValue(definition: ValidatableDefinition, value: unknown): unknown {
  const rules = definition.validationRules ?? {};
  switch (definition.type) {
    case "text": {
      if (typeof value !== "string") {
        throw new ValidationError(`${definition.label} should be text.`, {
          [definition.key]: ["Enter text."],
        });
      }
      const trimmed = value.trim();
      if (rules.minLength !== undefined && trimmed.length < rules.minLength) {
        throw new ValidationError(`${definition.label} is too short.`, {
          [definition.key]: [`Use at least ${rules.minLength} characters.`],
        });
      }
      if (rules.maxLength !== undefined && trimmed.length > rules.maxLength) {
        throw new ValidationError(`${definition.label} is a little too long.`, {
          [definition.key]: [`Keep it under ${rules.maxLength} characters.`],
        });
      }
      if (rules.pattern) {
        let expression: RegExp;
        try {
          expression = new RegExp(rules.pattern);
        } catch {
          throw new ValidationError(`${definition.label} has an invalid pattern rule.`, {
            [definition.key]: ["The field's pattern rule isn't valid."],
          });
        }
        if (!expression.test(trimmed)) {
          throw new ValidationError(
            rules.patternMessage ?? `${definition.label} doesn't look right.`,
            { [definition.key]: [rules.patternMessage ?? "That value doesn't match the required format."] },
          );
        }
      }
      return trimmed;
    }
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new ValidationError(`${definition.label} should be a number.`, {
          [definition.key]: ["Enter a number."],
        });
      }
      if (rules.integer && !Number.isInteger(value)) {
        throw new ValidationError(`${definition.label} should be a whole number.`, {
          [definition.key]: ["Enter a whole number."],
        });
      }
      if (rules.min !== undefined && value < rules.min) {
        throw new ValidationError(`${definition.label} can't be less than ${rules.min}.`, {
          [definition.key]: [`Enter ${rules.min} or more.`],
        });
      }
      if (rules.max !== undefined && value > rules.max) {
        throw new ValidationError(`${definition.label} can't be more than ${rules.max}.`, {
          [definition.key]: [`Enter ${rules.max} or less.`],
        });
      }
      return value;
    }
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
      if (typeof value !== "string" || !options.includes(value.trim())) {
        throw new ValidationError(`${definition.label} must be one of the listed choices.`, {
          [definition.key]: [`Choose one of: ${options.join(", ")}.`],
        });
      }
      return value.trim();
    }
    default:
      throw new ValidationError(`Unknown field type for ${definition.label}.`);
  }
}

/**
 * Validates a custom_fields payload against the definitions that apply to an
 * item, rejecting unknown keys, missing required fields, and type/rule
 * mismatches. Omit `itemType` (or pass `general`) to validate only global
 * definitions; passing a template/type key also applies definitions scoped to
 * that template. Missing values with a default receive the definition default.
 */
export async function validateCustomFields(
  propertyId: string,
  values: Record<string, unknown>,
  itemType?: string | null,
): Promise<Record<string, unknown>> {
  if (!isPlainObject(values)) {
    throw new ValidationError("Custom fields must be an object.");
  }

  const scope = itemType ? itemType.trim().toLowerCase() : null;
  const scopeCondition = scope
    ? or(isNull(itemFieldDefinitions.scope), eq(itemFieldDefinitions.scope, scope))
    : isNull(itemFieldDefinitions.scope);

  const definitions = await db
    .select()
    .from(itemFieldDefinitions)
    .where(and(eq(itemFieldDefinitions.propertyId, propertyId), scopeCondition))
    .orderBy(asc(itemFieldDefinitions.sortOrder), asc(itemFieldDefinitions.label));

  const byKey = new Map(
    definitions.map((definition) => [definition.key.toLowerCase(), definition]),
  );
  const normalizedValues = new Map(
    Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]),
  );

  const unknownKeys = [...normalizedValues.keys()].filter((key) => !byKey.has(key));
  if (unknownKeys.length > 0) {
    const issues: Record<string, string[]> = {};
    for (const key of unknownKeys) issues[key] = ["This field isn't defined for this item type."];
    throw new ValidationError(`Unknown custom field: ${unknownKeys[0]}.`, issues);
  }

  const validated: Record<string, unknown> = {};
  for (const definition of definitions) {
    const raw = normalizedValues.get(definition.key.toLowerCase());
    const missing =
      raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");
    if (missing) {
      if (definition.defaultValue !== null && definition.defaultValue !== undefined) {
        validated[definition.key] = validateValue(definition, definition.defaultValue);
        continue;
      }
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

export interface EffectiveFieldDefinition {
  key: string;
  label: string;
  dataType: ItemFieldType;
  required: boolean;
  options: string[] | null;
  defaultValue: unknown;
  validationRules: ItemFieldValidationRules | null;
  source: "builtin" | "custom";
  scope: string | null;
  definitionId: string | null;
}

export interface EffectiveFieldSet {
  templateKey: string;
  fields: EffectiveFieldDefinition[];
}

/**
 * Builds the effective merged field set for a template: built-in template
 * field definitions plus the property's global custom fields and custom fields
 * scoped to that template. Built-in definitions live in code; custom
 * definitions live in `item_field_definitions` and are merged at runtime.
 */
export async function getEffectiveFieldSet(
  actor: Actor,
  propertyId: string,
  templateKey: string,
): Promise<EffectiveFieldSet> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const normalizedTemplate =
    typeof templateKey === "string" && templateKey.trim()
      ? templateKey.trim().toLowerCase()
      : "general";
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(normalizedTemplate)) {
    throw new ValidationError("Choose a template to list fields for.", {
      template: ["Use a template key like car, or general."],
    });
  }

  const merged = new Map<string, EffectiveFieldDefinition>();
  for (const field of builtInFieldsForTemplate(normalizedTemplate)) {
    merged.set(field.key, {
      key: field.key,
      label: field.label,
      dataType: field.dataType,
      required: field.required,
      options: field.options ?? null,
      defaultValue: field.defaultValue ?? null,
      validationRules: field.validationRules ?? null,
      source: "builtin",
      scope: normalizedTemplate,
      definitionId: null,
    });
  }

  const definitions = await db
    .select()
    .from(itemFieldDefinitions)
    .where(
      and(
        eq(itemFieldDefinitions.propertyId, propertyId),
        or(
          isNull(itemFieldDefinitions.scope),
          eq(itemFieldDefinitions.scope, normalizedTemplate),
        ),
      ),
    )
    .orderBy(asc(itemFieldDefinitions.sortOrder), asc(itemFieldDefinitions.label));

  const orderedCustom = [
    ...definitions.filter((definition) => definition.scope === null),
    ...definitions.filter((definition) => definition.scope !== null),
  ];
  for (const definition of orderedCustom) {
    merged.set(definition.key, {
      key: definition.key,
      label: definition.label,
      dataType: definition.type,
      required: definition.required,
      options: definition.options,
      defaultValue: definition.defaultValue ?? null,
      validationRules: definition.validationRules ?? null,
      source: "custom",
      scope: definition.scope,
      definitionId: definition.id,
    });
  }

  return { templateKey: normalizedTemplate, fields: [...merged.values()] };
}
