import type { Actor } from "@/server/auth/types";
import { assertScopes, type ApiTokenScope } from "@/server/auth/scopes";
import type {
  MaintenanceIntervalUnit,
  MaintenanceTriggerType,
} from "@/server/db/schema/inventory";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import { logger } from "@/server/logger";
import { createItem, type CreateItemInput, type Item } from "./items";
import { createPlansFromTemplateRules } from "./maintenance";

/**
 * Canonical common item fields inherited by every template. Templates describe
 * only type-specific metadata fields; they never redefine these keys (most
 * importantly `item_code`, which is globally unique across the unified
 * inventory namespace).
 */
export const COMMON_ITEM_FIELD_KEYS = [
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
] as const;

/** Keys a template field list may not claim because the unified item schema owns them. */
export const RESERVED_TEMPLATE_FIELD_KEYS: readonly string[] = [
  ...COMMON_ITEM_FIELD_KEYS,
  // API/camelCase spellings of the same common fields.
  "itemCode",
  "item_code_id",
  "customFields",
  "createdAt",
  "updatedAt",
  "archivedAt",
];

const RESERVED_KEYS = new Set<string>(RESERVED_TEMPLATE_FIELD_KEYS);

export type TemplateFieldDataType = "text" | "number" | "date" | "boolean" | "select";

export const TEMPLATE_FIELD_DATA_TYPES: readonly TemplateFieldDataType[] = [
  "text",
  "number",
  "date",
  "boolean",
  "select",
];

export interface TemplateFieldValidation {
  /** Numeric bounds (inclusive) for `number` fields. */
  min?: number;
  max?: number;
  /** Require whole numbers for `number` fields. */
  integer?: boolean;
  /** Text length bounds for `text` fields. */
  minLength?: number;
  maxLength?: number;
  /** Regular expression (source) a `text` value must match. */
  pattern?: string;
  /** Household-readable message shown when the pattern does not match. */
  patternMessage?: string;
  /** Allowed values for `select` fields. */
  options?: string[];
}

export interface TemplateFieldDefinition {
  key: string;
  label: string;
  dataType: TemplateFieldDataType;
  required: boolean;
  defaultValue?: string | number | boolean;
  validation?: TemplateFieldValidation;
}

/**
 * A default maintenance alert rule shipped by a template. When an item is
 * instantiated from the template, each rule is copied into its own
 * `maintenance_plans` row linked to that item. Later per-item edits only touch
 * that row, never the template definition.
 */
export interface TemplateMaintenanceRule {
  /** Stable slug identifying the rule within the template. */
  key: string;
  name: string;
  description: string;
  /** Calendar interval (`time`), distance interval (`mileage`), or `manual`. */
  triggerType: MaintenanceTriggerType;
  /** Number of `intervalUnit`s; null for manual rules. */
  intervalValue: number | null;
  /** Time unit for `time` rules, distance unit for `mileage` rules; null for manual. */
  intervalUnit: MaintenanceIntervalUnit | null;
}

export interface ItemTemplate {
  id: string;
  name: string;
  /** Value stored in `items.type` when an item is instantiated from this template. */
  typeKey: string;
  description: string;
  /** Declarative type-specific metadata fields. Common item fields are inherited, not listed. */
  fields: TemplateFieldDefinition[];
  /** Default maintenance alerts materialized on each item instantiated from the template. */
  maintenanceRules: TemplateMaintenanceRule[];
}

const TEMPLATE_KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_INTERVAL_UNITS: readonly MaintenanceIntervalUnit[] = ["days", "weeks", "months", "years"];
const MILEAGE_INTERVAL_UNITS: readonly MaintenanceIntervalUnit[] = ["miles", "kilometers"];
const TRIGGER_TYPES: readonly MaintenanceTriggerType[] = ["time", "mileage", "manual"];

const BUILT_IN_TEMPLATES: readonly ItemTemplate[] = [
  {
    id: "car",
    name: "Car",
    typeKey: "car",
    description:
      "A car, truck, or other road vehicle. Tracks make, model, year, VIN, plate, mileage, and fuel type.",
    fields: [
      {
        key: "make",
        label: "Make",
        dataType: "text",
        required: true,
        validation: { minLength: 1, maxLength: 100 },
      },
      {
        key: "model",
        label: "Model",
        dataType: "text",
        required: true,
        validation: { minLength: 1, maxLength: 100 },
      },
      {
        key: "year",
        label: "Year",
        dataType: "number",
        required: true,
        validation: { integer: true, min: 1886, max: 2100 },
      },
      {
        key: "vin",
        label: "VIN",
        dataType: "text",
        required: false,
        validation: {
          minLength: 17,
          maxLength: 17,
          pattern: "^[A-HJ-NPR-Z0-9]{17}$",
          patternMessage: "A VIN is 17 letters and digits (no I, O, or Q).",
        },
      },
      {
        key: "license_plate",
        label: "License plate",
        dataType: "text",
        required: false,
        validation: { minLength: 1, maxLength: 16 },
      },
      {
        key: "mileage",
        label: "Mileage",
        dataType: "number",
        required: false,
        validation: { integer: true, min: 0, max: 10_000_000 },
      },
      {
        key: "fuel_type",
        label: "Fuel type",
        dataType: "select",
        required: true,
        validation: {
          options: ["gasoline", "diesel", "electric", "hybrid", "plug_in_hybrid", "hydrogen", "other"],
        },
      },
    ],
    maintenanceRules: [
      {
        key: "change_tires",
        name: "Change tires",
        description: "Replace or rotate tires once they wear down or age out.",
        triggerType: "mileage",
        intervalValue: 50000,
        intervalUnit: "miles",
      },
      {
        key: "change_oil",
        name: "Change oil",
        description: "Change the engine oil and filter on schedule to protect the engine.",
        triggerType: "mileage",
        intervalValue: 5000,
        intervalUnit: "miles",
      },
      {
        key: "windshield_wiper_replacement",
        name: "Windshield wiper replacement",
        description: "Replace worn wiper blades so the windshield clears properly.",
        triggerType: "time",
        intervalValue: 12,
        intervalUnit: "months",
      },
    ],
  },
  {
    id: "computer",
    name: "Computer",
    typeKey: "computer",
    description:
      "A laptop, desktop, or server. Tracks CPU, memory, storage, operating system, and serial number.",
    fields: [
      {
        key: "cpu",
        label: "CPU",
        dataType: "text",
        required: true,
        validation: { minLength: 1, maxLength: 120 },
      },
      {
        key: "ram_gb",
        label: "RAM (GB)",
        dataType: "number",
        required: true,
        validation: { integer: true, min: 1, max: 4096 },
      },
      {
        key: "storage_gb",
        label: "Storage (GB)",
        dataType: "number",
        required: true,
        validation: { integer: true, min: 1, max: 1_000_000 },
      },
      {
        key: "os",
        label: "Operating system",
        dataType: "text",
        required: true,
        validation: { minLength: 1, maxLength: 120 },
      },
      {
        key: "serial_number",
        label: "Serial number",
        dataType: "text",
        required: false,
        validation: { minLength: 1, maxLength: 120 },
      },
    ],
    maintenanceRules: [],
  },
  {
    id: "appliance",
    name: "Appliance",
    typeKey: "appliance",
    description:
      "A household appliance. Tracks the appliance category, model number, and warranty expiry date.",
    fields: [
      {
        key: "appliance_category",
        label: "Appliance category",
        dataType: "select",
        required: true,
        validation: {
          options: ["kitchen", "laundry", "hvac", "water_heater", "cleaning", "outdoor", "other"],
        },
      },
      {
        key: "model_number",
        label: "Model number",
        dataType: "text",
        required: true,
        validation: { minLength: 1, maxLength: 120 },
      },
      {
        key: "warranty_expiry",
        label: "Warranty expiry",
        dataType: "date",
        required: false,
      },
    ],
    maintenanceRules: [
      {
        key: "change_filter",
        name: "Change filter",
        description: "Replace the appliance filter so it runs cleanly and efficiently.",
        triggerType: "time",
        intervalValue: 6,
        intervalUnit: "months",
      },
    ],
  },
];

function assertPlainObject(value: unknown, message: string): asserts value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ValidationError(message);
  }
}

function isMissing(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "");
}

export function isValidIsoDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function fieldIssue(field: TemplateFieldDefinition, message: string): never {
  throw new ValidationError(`${field.label}: ${message}`, {
    [field.key]: [message],
  });
}

/** Validates one metadata value against a single template field definition. */
export function validateFieldValue(
  field: TemplateFieldDefinition,
  value: unknown,
): string | number | boolean {
  const rules = field.validation ?? {};

  switch (field.dataType) {
    case "text": {
      if (typeof value !== "string") return fieldIssue(field, `${field.label} should be text.`);
      const trimmed = value.trim();
      if (rules.minLength !== undefined && trimmed.length < rules.minLength) {
        return fieldIssue(field, `${field.label} is too short.`);
      }
      if (rules.maxLength !== undefined && trimmed.length > rules.maxLength) {
        return fieldIssue(field, `${field.label} is a little too long.`);
      }
      if (rules.pattern) {
        const pattern = new RegExp(rules.pattern);
        if (!pattern.test(trimmed)) {
          return fieldIssue(field, rules.patternMessage ?? `${field.label} doesn't look right.`);
        }
      }
      return trimmed;
    }
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return fieldIssue(field, `${field.label} should be a number.`);
      }
      if (rules.integer && !Number.isInteger(value)) {
        return fieldIssue(field, `${field.label} should be a whole number.`);
      }
      if (rules.min !== undefined && value < rules.min) {
        return fieldIssue(field, `${field.label} can't be less than ${rules.min}.`);
      }
      if (rules.max !== undefined && value > rules.max) {
        return fieldIssue(field, `${field.label} can't be more than ${rules.max}.`);
      }
      return value;
    }
    case "date": {
      if (typeof value !== "string" || !isValidIsoDate(value.trim())) {
        return fieldIssue(field, `${field.label} should be a date like 2026-01-31.`);
      }
      return value.trim();
    }
    case "boolean": {
      if (typeof value !== "boolean") return fieldIssue(field, `${field.label} should be yes or no.`);
      return value;
    }
    case "select": {
      const options = rules.options ?? [];
      if (typeof value !== "string" || !options.includes(value.trim())) {
        return fieldIssue(field, `${field.label} must be one of: ${options.join(", ")}.`);
      }
      return value.trim();
    }
    default:
      return fieldIssue(field, `Unknown field type for ${field.label}.`);
  }
}

/**
 * Validates a template definition before it enters the registry. Rejects
 * malformed ids, duplicate field keys, reserved common-field keys (including
 * `item_code`), invalid data types, bad select options, and defaults that
 * violate their own field rules.
 */
export function validateTemplateDefinition(template: ItemTemplate): void {
  if (!template || typeof template !== "object") {
    throw new ValidationError("A template definition must be an object.");
  }
  if (typeof template.id !== "string" || !TEMPLATE_KEY_PATTERN.test(template.id)) {
    throw new ValidationError(
      "Template ids use lowercase letters, numbers, and underscores, starting with a letter.",
    );
  }
  if (typeof template.typeKey !== "string" || !TEMPLATE_KEY_PATTERN.test(template.typeKey)) {
    throw new ValidationError(
      "Template type keys use lowercase letters, numbers, and underscores, starting with a letter.",
    );
  }
  if (typeof template.name !== "string" || template.name.trim() === "" || template.name.length > 120) {
    throw new ValidationError("Give the template a name under 120 characters.");
  }
  if (
    typeof template.description !== "string" ||
    template.description.trim() === "" ||
    template.description.length > 500
  ) {
    throw new ValidationError("Give the template a description under 500 characters.");
  }
  if (!Array.isArray(template.fields)) {
    throw new ValidationError("Template fields must be a list.");
  }

  const seenKeys = new Set<string>();
  for (const field of template.fields) {
    if (!field || typeof field !== "object") {
      throw new ValidationError("Each template field must be a field definition.");
    }
    if (typeof field.key !== "string" || !FIELD_KEY_PATTERN.test(field.key)) {
      throw new ValidationError(
        "Field keys use lowercase letters, numbers, and underscores, starting with a letter.",
      );
    }
    if (RESERVED_KEYS.has(field.key)) {
      throw new ValidationError(
        `Templates must not redefine the common item field "${field.key}".`,
      );
    }
    if (seenKeys.has(field.key)) {
      throw new ValidationError(`Template field "${field.key}" is defined more than once.`);
    }
    seenKeys.add(field.key);

    if (typeof field.label !== "string" || field.label.trim() === "" || field.label.length > 120) {
      throw new ValidationError(`Field "${field.key}" needs a label under 120 characters.`);
    }
    if (!TEMPLATE_FIELD_DATA_TYPES.includes(field.dataType)) {
      throw new ValidationError(`Field "${field.key}" has an unsupported data type.`);
    }
    if (typeof field.required !== "boolean") {
      throw new ValidationError(`Field "${field.key}" must say whether it is required.`);
    }

    const rules = field.validation ?? {};
    if (rules.options !== undefined && field.dataType !== "select") {
      throw new ValidationError(`Field "${field.key}" can only list options for select fields.`);
    }
    if (field.dataType === "select") {
      const options = rules.options ?? [];
      if (
        options.length === 0 ||
        options.some((option) => typeof option !== "string" || option.trim() === "") ||
        new Set(options).size !== options.length
      ) {
        throw new ValidationError(`Select field "${field.key}" needs a non-empty unique options list.`);
      }
    }
    if (rules.pattern !== undefined) {
      if (field.dataType !== "text") {
        throw new ValidationError(`Field "${field.key}" can only use a pattern on text fields.`);
      }
      try {
        new RegExp(rules.pattern);
      } catch {
        throw new ValidationError(`Field "${field.key}" has an invalid pattern.`);
      }
    }
    if (rules.minLength !== undefined || rules.maxLength !== undefined) {
      if (field.dataType !== "text") {
        throw new ValidationError(`Field "${field.key}" can only use length rules on text fields.`);
      }
      if (
        (rules.minLength !== undefined && rules.minLength < 0) ||
        (rules.maxLength !== undefined && rules.maxLength < 1)
      ) {
        throw new ValidationError(`Field "${field.key}" has an invalid length rule.`);
      }
      if (
        rules.minLength !== undefined &&
        rules.maxLength !== undefined &&
        rules.minLength > rules.maxLength
      ) {
        throw new ValidationError(`Field "${field.key}" has a minimum longer than its maximum.`);
      }
    }
    if (rules.min !== undefined || rules.max !== undefined || rules.integer !== undefined) {
      if (field.dataType !== "number") {
        throw new ValidationError(`Field "${field.key}" can only use numeric rules on number fields.`);
      }
      if (rules.min !== undefined && rules.max !== undefined && rules.min > rules.max) {
        throw new ValidationError(`Field "${field.key}" has a minimum above its maximum.`);
      }
      if (
        (rules.min !== undefined && !Number.isFinite(rules.min)) ||
        (rules.max !== undefined && !Number.isFinite(rules.max))
      ) {
        throw new ValidationError(`Field "${field.key}" has an invalid numeric bound.`);
      }
    }

    if (field.defaultValue !== undefined) {
      validateFieldValue(field, field.defaultValue);
    }
  }

  if (!Array.isArray(template.maintenanceRules)) {
    throw new ValidationError("Template maintenance rules must be a list.");
  }
  const seenRuleKeys = new Set<string>();
  for (const rule of template.maintenanceRules) {
    if (!rule || typeof rule !== "object") {
      throw new ValidationError("Each maintenance rule must be a rule definition.");
    }
    if (typeof rule.key !== "string" || !FIELD_KEY_PATTERN.test(rule.key)) {
      throw new ValidationError(
        "Maintenance rule keys use lowercase letters, numbers, and underscores, starting with a letter.",
      );
    }
    if (seenRuleKeys.has(rule.key)) {
      throw new ValidationError(
        `Maintenance rule "${rule.key}" is defined more than once.`,
      );
    }
    seenRuleKeys.add(rule.key);

    if (typeof rule.name !== "string" || rule.name.trim() === "" || rule.name.length > 200) {
      throw new ValidationError("Give each maintenance rule a name under 200 characters.");
    }
    if (
      typeof rule.description !== "string" ||
      rule.description.trim() === "" ||
      rule.description.length > 500
    ) {
      throw new ValidationError(
        `Maintenance rule "${rule.name}" needs a description under 500 characters.`,
      );
    }
    if (!TRIGGER_TYPES.includes(rule.triggerType)) {
      throw new ValidationError(`Maintenance rule "${rule.name}" has an unsupported trigger type.`);
    }

    if (rule.triggerType === "manual") {
      if (rule.intervalValue !== null || rule.intervalUnit !== null) {
        throw new ValidationError(
          `Maintenance rule "${rule.name}" is manual and should not set an interval.`,
        );
      }
      continue;
    }

    if (
      typeof rule.intervalValue !== "number" ||
      !Number.isInteger(rule.intervalValue) ||
      rule.intervalValue < 1
    ) {
      throw new ValidationError(
        `Maintenance rule "${rule.name}" needs a whole-number interval of at least 1.`,
      );
    }
    const allowedUnits =
      rule.triggerType === "time" ? TIME_INTERVAL_UNITS : MILEAGE_INTERVAL_UNITS;
    const maxInterval = rule.triggerType === "time" ? 100000 : 10_000_000;
    if (rule.intervalValue > maxInterval) {
      throw new ValidationError(`Maintenance rule "${rule.name}" has an interval that is too long.`);
    }
    if (
      typeof rule.intervalUnit !== "string" ||
      !(allowedUnits as readonly string[]).includes(rule.intervalUnit)
    ) {
      throw new ValidationError(
        `Maintenance rule "${rule.name}" uses an unsupported unit for a ${rule.triggerType} trigger.`,
      );
    }
  }
}

/**
 * Validates and normalizes a metadata object against a template's field
 * definitions. Missing required fields, unknown keys, and wrong-typed or
 * out-of-range values all fail with a `ValidationError` carrying per-key issues.
 */
export function validateTemplateMetadata(
  template: ItemTemplate,
  metadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (metadata === undefined || metadata === null) {
    metadata = {};
  }
  assertPlainObject(metadata, "Template metadata must be an object.");

  const fieldsByKey = new Map(template.fields.map((field) => [field.key, field]));
  const issues: Record<string, string[]> = {};
  let firstMessage: string | null = null;

  for (const key of Object.keys(metadata)) {
    if (!fieldsByKey.has(key)) {
      const message = `"${key}" isn't a field on the ${template.name} template.`;
      issues[key] = [message];
      firstMessage ??= message;
    }
  }

  const normalized: Record<string, unknown> = {};
  for (const field of template.fields) {
    const raw = metadata[field.key];
    if (isMissing(raw)) {
      if (field.defaultValue !== undefined) {
        normalized[field.key] = field.defaultValue;
        continue;
      }
      if (field.required) {
        const message = `${field.label} is required.`;
        issues[field.key] = [message];
        firstMessage ??= message;
        continue;
      }
      continue;
    }
    try {
      normalized[field.key] = validateFieldValue(field, raw);
    } catch (error) {
      if (error instanceof ValidationError) {
        const message = error.issues?.[field.key]?.[0] ?? error.message;
        issues[field.key] = [message];
        firstMessage ??= error.message;
      } else {
        throw error;
      }
    }
  }

  if (Object.keys(issues).length > 0) {
    throw new ValidationError(firstMessage ?? "Please check the highlighted fields.", issues);
  }
  return normalized;
}

const templates = new Map<string, ItemTemplate>();
const templatesByTypeKey = new Map<string, ItemTemplate>();
let builtInsLoaded = false;

/** Registers a validated template definition in the in-memory registry. */
export function registerTemplate(template: ItemTemplate): ItemTemplate {
  validateTemplateDefinition(template);
  if (templates.has(template.id)) {
    throw new ValidationError(`Template "${template.id}" is already registered.`);
  }
  const existingType = templatesByTypeKey.get(template.typeKey);
  if (existingType) {
    throw new ValidationError(
      `Template type key "${template.typeKey}" is already used by "${existingType.id}".`,
    );
  }
  const copy = structuredClone(template);
  templates.set(copy.id, copy);
  templatesByTypeKey.set(copy.typeKey, copy);
  return structuredClone(copy);
}

/**
 * Loads the built-in templates into the registry. Idempotent: safe to call
 * from server startup (`instrumentation.register`) and from request paths.
 */
export function loadBuiltInTemplates(): ItemTemplate[] {
  if (builtInsLoaded) return listTemplates();
  for (const template of BUILT_IN_TEMPLATES) {
    registerTemplate(template);
  }
  builtInsLoaded = true;
  logger.info(
    { templates: [...templates.keys()] },
    "loaded built-in item templates",
  );
  return listTemplates();
}

export function listTemplates(): ItemTemplate[] {
  return [...templates.values()].map((template) => structuredClone(template));
}

/** Resolves a template by its registry id or by its type key. */
export function getTemplate(templateIdOrTypeKey: string): ItemTemplate {
  const key = typeof templateIdOrTypeKey === "string" ? templateIdOrTypeKey.trim().toLowerCase() : "";
  const template = templates.get(key) ?? templatesByTypeKey.get(key);
  if (!template) {
    throw new NotFoundError("We couldn't find that item template.");
  }
  return structuredClone(template);
}

/**
 * Updates a registered template definition. The merged result is validated
 * again before entering the registry. Existing items and their maintenance
 * alerts are standalone rows, so they keep their original metadata, custom
 * fields, and alert intervals regardless of later template edits.
 */
export function updateTemplate(
  templateId: string,
  patch: Partial<Omit<ItemTemplate, "id">>,
): ItemTemplate {
  const key = typeof templateId === "string" ? templateId.trim().toLowerCase() : "";
  const existing = templates.get(key) ?? templatesByTypeKey.get(key);
  if (!existing) {
    throw new NotFoundError("We couldn't find that item template.");
  }

  const merged: ItemTemplate = {
    ...structuredClone(existing),
    ...structuredClone(patch),
    id: existing.id,
  };
  merged.fields = patch.fields ?? existing.fields;
  merged.maintenanceRules = patch.maintenanceRules ?? existing.maintenanceRules;
  validateTemplateDefinition(merged);

  if (
    merged.typeKey !== existing.typeKey &&
    templatesByTypeKey.has(merged.typeKey) &&
    templatesByTypeKey.get(merged.typeKey)?.id !== existing.id
  ) {
    throw new ValidationError(
      `Template type key "${merged.typeKey}" is already used by "${templatesByTypeKey.get(merged.typeKey)?.id}".`,
    );
  }

  const previousTypeKey = existing.typeKey;
  templates.set(existing.id, merged);
  if (previousTypeKey !== merged.typeKey) {
    templatesByTypeKey.delete(previousTypeKey);
  }
  templatesByTypeKey.set(merged.typeKey, merged);
  return structuredClone(merged);
}

/**
 * Removes a template definition from the in-memory registry. Items already
 * created from it remain untouched in the unified items table, along with
 * their metadata, custom fields, and materialized maintenance alerts.
 */
export function deleteTemplate(templateId: string): void {
  const key = typeof templateId === "string" ? templateId.trim().toLowerCase() : "";
  const existing = templates.get(key) ?? templatesByTypeKey.get(key);
  if (!existing) {
    throw new NotFoundError("We couldn't find that item template.");
  }
  templates.delete(existing.id);
  templatesByTypeKey.delete(existing.typeKey);
}

export interface InstantiateItemFromTemplateInput
  extends Omit<CreateItemInput, "metadata" | "type"> {
  templateId: string;
  /** Optional; when supplied it must match the template's type key. */
  type?: string | null;
  metadata?: Record<string, unknown> | null;
}

/**
 * Creates an item from a template: the template's type key becomes
 * `items.type`, metadata is validated against the template field definitions,
 * and the shared common item fields (including the globally unique `item_code`)
 * flow through the normal `createItem` path.
 */
export async function instantiateItemFromTemplate(
  actor: Actor,
  propertyId: string,
  input: InstantiateItemFromTemplateInput,
): Promise<Item> {
  assertScopes(actor, ["write:item"]);
  const template = getTemplate(input.templateId);
  const requiredScopes: ApiTokenScope[] =
    template.maintenanceRules.length > 0
      ? ["write:item", "write:maintenance_plan"]
      : ["write:item"];
  assertScopes(actor, requiredScopes);
  if (
    input.type !== undefined &&
    input.type !== null &&
    input.type.trim().toLowerCase() !== template.typeKey
  ) {
    throw new ValidationError(`The ${template.name} template sets the item type to "${template.typeKey}".`, {
      type: [`Use "${template.typeKey}" for the ${template.name} template.`],
    });
  }
  const metadata = validateTemplateMetadata(template, input.metadata);
  const { templateId, type, ...rest } = input;
  void templateId;
  void type;
  const item = await createItem(actor, propertyId, {
    ...rest,
    type: template.typeKey,
    metadata,
  });
  if (template.maintenanceRules.length > 0) {
    await createPlansFromTemplateRules(
      actor,
      propertyId,
      item.id,
      template.maintenanceRules.map((rule) => ({
        name: rule.name,
        description: rule.description,
        triggerType: rule.triggerType,
        intervalValue: rule.intervalValue,
        intervalUnit: rule.intervalUnit,
      })),
    );
  }
  return item;
}

// Built-in templates load eagerly when this module is imported, and again
// (idempotently) from server startup via instrumentation.register.
loadBuiltInTemplates();
