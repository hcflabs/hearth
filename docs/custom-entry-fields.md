# Custom entry fields

Status: implemented scoped custom field definitions, validation, and effective
field-set merging.
Date: 2026-12-31
Migration: `drizzle/0006_custom_field_definitions.sql` (rollback:
`drizzle/rollbacks/0006_custom_field_definitions.down.sql`)
Schema source: `src/server/db/schema/inventory.ts`
Service: `src/server/services/inventory/fieldDefinitions.ts`
Built-in template fields: `src/server/services/inventory/builtinFieldDefinitions.ts`
API validation: `src/server/validation/inventory.ts`

## Model

Custom field definitions live in `item_field_definitions` alongside the
built-in template field definitions, which live in the template registry
(`src/server/services/inventory/templates.ts`).

Each custom definition has:

- `key` — lowercase identifier (`^[a-z][a-z0-9_]*$`, up to 64 chars).
- `label` — household-readable label.
- `type` — `text`, `number`, `date`, `boolean`, or `select`.
- `options` — choices for `select` fields.
- `scope` — `null` means global (applies to every item type at the property);
  a template/type key such as `car` scopes the definition to items whose
  `items.type` matches it.
- `defaultValue` — optional default applied when an item omits/clears the
  field. Defaults are validated against the field type, options, and rules at
  definition-save time.
- `validationRules` — type-specific rules: `min`/`max`/`integer` for numbers;
  `minLength`/`maxLength`/`pattern`/`patternMessage` for text.
- `required` — whether items in scope must supply a value (or inherit the
  default).

## Effective field set

`getEffectiveFieldSet(actor, propertyId, templateKey)` returns the merged field
list for a template/type:

1. Built-in template field definitions from the template registry (for example
   `car`: `make`, `model`, `year`, `vin`, `license_plate`, `mileage`,
   `fuel_type`; `computer`: `cpu`, `ram_gb`, `storage_gb`, `os`,
   `serial_number`; `appliance`: `appliance_category`, `model_number`,
   `warranty_expiry`).
2. Global custom definitions for the property (`scope is null`).
3. Custom definitions scoped to the requested template.

Every effective field reports `source: "builtin" | "custom"`, its `scope`, and
`definitionId` for custom rows. Unknown template keys return their custom
global fields (and no built-ins).

## Uniqueness and reserved keys

- Keys are normalized to lowercase.
- A property may have at most one global custom field per key, and at most one
  custom field per key per template. The same key may be reused on different
  templates (for example `engine_code` on `car` and `computer`), but a global
  field cannot share a key with any scoped custom field because their scopes
  overlap.
- Custom keys may not collide with built-in fields in scope (for example `vin`
  scoped to `car`, or a global `make` that would collide on `car`).
- Reserved common item keys are rejected with a clear validation error:
  `id`, `item_code`, `name`, `type`, `status`, `location`, `acquisition_date`,
  `notes`, `property_id`, `metadata`, `custom_fields`, `created_at`,
  `updated_at`, `archived_at`, `item_code_id`, plus API camelCase spellings
  (`itemCode`, `customFields`, `createdAt`, `updatedAt`, `archivedAt`).
- Database backstops: `item_field_definitions_property_key_global_unique`
  (`property_id, key` where `scope is null`) and
  `item_field_definitions_property_scope_key_unique`
  (`property_id, scope, key` where `scope is not null`).

## Item validation

`createItem` and `updateItem` in `src/server/services/inventory/items.ts` call
`validateCustomFields(propertyId, values, itemType)`. Validation resolves the
global plus matching template-scoped custom definitions, rejects unknown keys,
enforces required fields and defaults, checks data types, and applies the
configured validation rules. Changing an item's `type` re-validates its stored
custom fields against the new effective field set.

Built-in template metadata (`items.metadata`) continues to be validated by the
template registry's `instantiateItemFromTemplate`/`validateTemplateMetadata`
path; `item_code` remains globally unique across every type and template.

## API

All endpoints require an authenticated actor with property access (`viewer`
for reads, `editor` for writes) and are audited.

- `GET /api/v1/properties/:propertyId/field-definitions` — list all custom
  definitions for the property.
- `POST /api/v1/properties/:propertyId/field-definitions` — create a definition.
  Body: `{ key, label, type, options?, required?, scope?, defaultValue?,
  validationRules? }`.
- `PATCH /api/v1/properties/:propertyId/field-definitions/:definitionId` —
  update any subset of the same fields.
- `DELETE /api/v1/properties/:propertyId/field-definitions/:definitionId` —
  remove a custom definition (audited as `field_definition.archive`).
- `GET /api/v1/properties/:propertyId/field-definitions/effective?template=car`
  (`type=` is accepted as an alias) — return the merged effective field set
  `{ templateKey, fields }` for a template; omit the parameter or use `general`
  for global fields only.

Only the new scope/default/rule columns are added by migration `0006`; existing
rows keep `scope = null` and therefore become global definitions. Bundle
imports preserve `scope`, `defaultValue`, and `validationRules`.
