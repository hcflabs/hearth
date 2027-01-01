import type { ItemFieldType, ItemFieldValidationRules } from "@/server/db/schema/inventory";
import { listTemplates, type TemplateFieldDefinition } from "./templates";

/**
 * Built-in common item field keys. Custom field definitions and templates
 * may not redefine these: the unified `items` row owns them (most importantly
 * `item_code`, which is globally unique across every item type).
 */
export const RESERVED_COMMON_FIELD_KEYS: readonly string[] = [
  "id",
  "item_code",
  "name",
  "type",
  "status",
  "location",
  "acquisition_date",
  "notes",
  "property_id",
  "metadata",
  "custom_fields",
  "created_at",
  "updated_at",
  "archived_at",
  // camelCase spellings used by the JSON API.
  "itemCode",
  "item_code_id",
  "customFields",
  "createdAt",
  "updatedAt",
  "archivedAt",
];

const RESERVED_KEY_SET = new Set(RESERVED_COMMON_FIELD_KEYS.map((key) => key.toLowerCase()));

export function isReservedCommonFieldKey(key: string): boolean {
  return RESERVED_KEY_SET.has(key.toLowerCase());
}

export interface BuiltInFieldDefinition {
  key: string;
  label: string;
  dataType: ItemFieldType;
  required: boolean;
  options: string[] | null;
  defaultValue: unknown;
  validationRules: ItemFieldValidationRules | null;
}

function toValidationRules(
  validation: TemplateFieldDefinition["validation"],
): ItemFieldValidationRules | null {
  if (!validation) return null;
  const { options: _options, ...rules } = validation;
  void _options;
  return Object.keys(rules).length > 0 ? rules : null;
}

function toBuiltInField(field: TemplateFieldDefinition): BuiltInFieldDefinition {
  return {
    key: field.key,
    label: field.label,
    dataType: field.dataType,
    required: field.required,
    options: field.validation?.options ?? null,
    defaultValue: field.defaultValue ?? null,
    validationRules: toValidationRules(field.validation),
  };
}

/**
 * Resolves built-in field definitions for a template from the in-memory
 * template registry. Custom field definitions live in `item_field_definitions`
 * and are merged with these at runtime by `getEffectiveFieldSet`.
 */
export function builtInFieldsForTemplate(templateKey: string): BuiltInFieldDefinition[] {
  const key = templateKey.trim().toLowerCase();
  const template = listTemplates().find(
    (candidate) => candidate.id === key || candidate.typeKey === key,
  );
  if (!template) return [];
  return template.fields.map(toBuiltInField);
}

export interface BuiltInCollision {
  templateKey: string;
  field: BuiltInFieldDefinition;
}

/** Finds a built-in template field using `key`, optionally within one template. */
export function findBuiltInFieldCollision(
  key: string,
  templateKey: string | null,
): BuiltInCollision | null {
  const normalized = key.toLowerCase();
  const scope = templateKey?.trim().toLowerCase() ?? null;
  for (const template of listTemplates()) {
    if (scope && template.id !== scope && template.typeKey !== scope) continue;
    const field = template.fields.find((candidate) => candidate.key === normalized);
    if (field) {
      return { templateKey: template.typeKey, field: toBuiltInField(field) };
    }
  }
  return null;
}
