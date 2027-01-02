# Inventory data model

Status: implemented — canonical inventory item model, item templates, and
custom entry fields.
Date: 2026-12-31
Schema source: `src/server/db/schema/inventory.ts`
Service: `src/server/services/inventory/items.ts`,
`src/server/services/inventory/templates.ts`,
`src/server/services/inventory/fieldDefinitions.ts`
API validation: `src/server/validation/items.ts`,
`src/server/validation/templates.ts`,
`src/server/validation/inventory.ts`
Migrations: `drizzle/0005_unified_item_schema.sql`,
`drizzle/0006_custom_field_definitions.sql`,
`drizzle/0007_template_maintenance_rules.sql`

## Canonical Item entity

Every inventory item — regardless of type or template — is a row in the single
`items` table. A type-specific item does not get its own table or identifier
namespace; it uses the same `items.id` and `items.item_code` as every other
item. Templates describe an item's type-specific field set and default
maintenance rules; they extend this entity and must not redefine the common
fields or `item_code`.

### Common field set

| Canonical field | Column | Notes |
| --- | --- | --- |
| `id` | `items.id` | UUID primary key shared by all item types. |
| `item_code` | `items.item_code` | Globally unique human-readable code. Not nullable, not blank. Auto-assigned as `ITM-000001` (or next value of `item_code_seq`) when omitted; user-supplied values are trimmed and uppercased. |
| `name` | `items.name` | Required display name. |
| `type` | `items.type` | Type discriminator. Defaults to `general`; built-in templates register keys such as `car`, `computer`, and `appliance`. Stored as lowercase slug text so template type keys can grow without a migration. |
| `status` | `items.status` | `owned` \| `loaned` \| `sold` \| `disposed` \| `lost`; defaults to `owned`. |
| `location` | `items.location_id` | Optional FK to `locations.id`, scoped to the item's property. |
| `acquisition_date` | `items.purchase_date` | Date the household acquired the item (existing physical column kept as `purchase_date` for backward compatibility with the inventory API and import/export contract). |
| `notes` | `items.notes` | Optional free-text notes. |
| `property_id` | `items.property_id` | Owning household/property scope; authorization is always checked through it. |
| `metadata` | `items.metadata` | JSONB payload for type-specific fields defined by a template (for example VIN and mileage for a car, CPU/RAM for a computer, filter model for an appliance). Defaults to `{}`; must be a JSON object. |

Items additionally carry existing optional inventory fields (description,
quantity, condition, serial number, SKU, tags, purchase/value data, warranty
dates, `custom_fields`, etc.). `custom_fields` remains the per-property
user-defined field payload validated by `item_field_definitions`; `metadata` is
the template/type-specific payload. Both are JSON objects and neither may
contain reserved common-field keys such as `item_code`.

## Uniqueness invariant: `item_code`

`item_code` is globally unique across **all** item types, templates, and
properties. There is one unified inventory namespace; two items of different
types (for example a `car` and an `appliance`), or the same type in different
properties, cannot share an `item_code`.

The invariant is enforced in two places:

1. **Database backstop** — migration `0005_unified_item_schema.sql` adds
   `items.item_code text NOT NULL DEFAULT 'ITM-' || lpad(nextval('item_code_seq')::text, 6, '0')`,
   creates the global unique index `items_item_code_unique` on
   `items(item_code)`, and adds the `items_item_code_not_blank` check
   constraint. Any duplicate insert or update, including direct SQL or an
   import path that bypasses the service layer, fails with PostgreSQL unique
   violation `23505` on `items_item_code_unique`.
2. **Application validation** — `createItem` and `updateItem` in
   `src/server/services/inventory/items.ts` normalize supplied codes to
   uppercase and call `assertItemCodeAvailable`, which queries across the whole
   `items` table (all properties and types) and throws `ConflictError` when a
   code is already in use. Blank, null-on-update, or malformed codes fail with
   `ValidationError`. The Zod schemas in `src/server/validation/items.ts`
   expose the same `itemCode` / `type` / `metadata` fields to API callers.

Auto-generated codes use the global `item_code_seq` sequence, so concurrent
creates and multiple properties never allocate the same code. Codes are
case-insensitive: `car-001` and `CAR-001` are both stored as `CAR-001` and the
second create is rejected.

## Item templates

The template registry (`src/server/services/inventory/templates.ts`, API
validation `src/server/validation/templates.ts`) defines item types and their
type-specific metadata field sets. Every item created from a template is still
an ordinary row in `items` with the same `items.id` and globally unique
`items.item_code`.

### Template entity

A `Template` (TypeScript `ItemTemplate`) carries:

| Property | Meaning |
| --- | --- |
| `id` | Stable registry id (`car`, `computer`, `appliance`, …). Lowercase snake slug. |
| `name` | Household-facing name (`Car`, `Computer`, `Appliance`). |
| `typeKey` | Value written to `items.type` when an item is instantiated from the template. |
| `description` | Plain-language explanation of what the template is for. |
| `fields` | Declarative list of metadata field definitions. |
| `maintenanceRules` | Default maintenance alert rules materialized on each item instantiated from the template. |

Each field definition includes:

- `key` — lowercase snake slug stored in `items.metadata`.
- `label` — household-facing label.
- `dataType` — `text` | `number` | `date` | `boolean` | `select`.
- `required` — whether a value (or a default) must be present.
- `defaultValue` — optional value used when metadata omits the field.
- `validation` — optional rules: `min`/`max`/`integer` for numbers,
  `minLength`/`maxLength`/`pattern` for text, `options` for selects.

Each maintenance rule definition includes:

- `key` — stable lowercase slug identifying the rule within the template.
- `name` — household-facing alert name (`Change oil`).
- `description` — plain-language explanation stored as the alert's instructions.
- `triggerType` — `time` (calendar interval), `mileage` (distance interval), or
  `manual` (no automatic due date).
- `intervalValue` / `intervalUnit` — whole-number interval and unit for `time`
  (`days` | `weeks` | `months` | `years`) or `mileage` (`miles` | `kilometers`);
  both `null` for `manual` rules.

### Inherited common fields and reserved keys

Templates inherit the common item fields (`COMMON_ITEM_FIELD_KEYS`: `id`,
`item_code`, `name`, `type`, `status`, `location`, `acquisition_date`,
`notes`, `property_id`, `metadata`, `custom_fields`, timestamps). Templates
describe only type-specific metadata; they must not redefine common fields,
and in particular must not define `item_code` or its camelCase spelling
`itemCode`.

`RESERVED_TEMPLATE_FIELD_KEYS` lists the protected keys.
`validateTemplateDefinition` rejects any template field using one of them, so a
bad built-in or user template fails fast before it can enter the registry.

### Built-in templates

Built-in templates load eagerly when the service module is imported and again,
idempotently, from server startup in `src/instrumentation.ts`
(`loadBuiltInTemplates()`). Registered built-ins:

- **Car (`car`)** — `make` (text, required), `model` (text, required), `year`
  (number, required, 1886–2100), `vin` (text, optional, 17 chars no I/O/Q),
  `license_plate` (text, optional), `mileage` (number, optional, whole number
  ≥ 0), `fuel_type` (select, required: gasoline, diesel, electric, hybrid,
  plug_in_hybrid, hydrogen, other). Default maintenance rules: `Change tires`
  (mileage, every 50,000 miles), `Change oil` (mileage, every 5,000 miles),
  `Windshield wiper replacement` (time, every 12 months).
- **Computer (`computer`)** — `cpu` (text, required), `ram_gb` (number,
  required, whole GB), `storage_gb` (number, required, whole GB), `os` (text,
  required), `serial_number` (text, optional). No default maintenance rules.
- **Appliance (`appliance`)** — `appliance_category` (select, required:
  kitchen, laundry, hvac, water_heater, cleaning, outdoor, other),
  `model_number` (text, required), `warranty_expiry` (date, optional,
  `YYYY-MM-DD`). Default maintenance rules: `Change filter` (time, every 6
  months).

### Template services, routes, and validation

Service functions:

- `listTemplates()` — all registered templates.
- `getTemplate(idOrTypeKey)` — lookup by id or type key; 404 if unknown.
- `registerTemplate(template)` — validate and add a template definition.
- `updateTemplate(idOrTypeKey, patch)` — validate and replace a registered
  template definition without modifying existing items or alerts.
- `deleteTemplate(idOrTypeKey)` — remove a template from the in-memory registry;
  existing items and their alerts remain intact.
- `validateTemplateMetadata(template, metadata)` — pure metadata validation
  against the template fields.
- `instantiateItemFromTemplate(actor, propertyId, input)` — validates metadata
  and creates the item through `createItem`, setting `items.type` to the
  template's `typeKey` and storing normalized metadata in `items.metadata`.
  Each `maintenanceRules` entry is then copied into its own `maintenance_plans`
  row linked to the new item.
- `createPlansFromTemplateRules(actor, propertyId, itemId, rules)` — materializes
  template rules as per-item alerts
  (`src/server/services/inventory/maintenance.ts`).
- `listItemMaintenanceAlerts(actor, itemId)` — lists alerts linked to one item,
  scoped and authorized against the item's property.

`maintenance_plans` stores `trigger_type` (`time | mileage | manual`, default
`time`; migration `0007_template_maintenance_rules`). Mileage alerts keep their
distance interval in `interval_value`/`interval_unit` (`miles` or `kilometers`)
and have no calendar due date; manual alerts have no interval. Per-item
`PATCH`/`DELETE` on an alert edits, disables, or archives only that item's row
and never mutates the template defaults.

HTTP routes:

- `GET /api/v1/templates` → `{ templates }` (authenticated).
- `GET /api/v1/templates/:templateId` → `{ template, commonFields }`.
- `POST /api/v1/properties/:propertyId/items/from-template` → `{ item }` (201;
  requires editor access). Body is the normal item create payload plus
  `templateId`.
- `GET /api/v1/items/:itemId/maintenance-alerts` → `{ alerts }` (authenticated;
  property-scoped).

Validation behaviour:

- Required fields missing (and without a default) fail with a 400
  `validation_error` whose `error.issues` names each field key.
- Unknown metadata keys are rejected (`"<key>" isn't a field on the <Template>
  template.`).
- Wrong types, non-integer numbers, out-of-range values, malformed dates,
  invalid select options, bad VINs, and text length violations are rejected.
- Metadata can never smuggle `item_code`: it is a reserved template key, and
  `item_code` continues to flow through the unified item service, so codes stay
  globally unique across all templates and properties.
- `type` supplied by a caller must match the template's `typeKey`.

Tests: `tests/unit/templates.test.ts`, `tests/integration/templates.test.ts`,
and `tests/integration/template-integration.test.ts`.

## Custom entry fields

Custom field definitions live in `item_field_definitions` alongside the
built-in template field definitions in the template registry. Service:
`src/server/services/inventory/fieldDefinitions.ts`; built-in field helpers:
`src/server/services/inventory/builtinFieldDefinitions.ts`.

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

### Effective field set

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

### Uniqueness and reserved keys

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

### Item validation and custom-field API

`createItem` and `updateItem` call
`validateCustomFields(propertyId, values, itemType)`. Validation resolves the
global plus matching template-scoped custom definitions, rejects unknown keys,
enforces required fields and defaults, checks data types, and applies the
configured validation rules. Changing an item's `type` re-validates its stored
custom fields against the new effective field set. Built-in template metadata
(`items.metadata`) is validated through `validateTemplateMetadata` /
`instantiateItemFromTemplate`; `item_code` remains globally unique.

All endpoints require an authenticated actor with property access (`viewer`
for reads, `editor` for writes) and are audited:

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

## End-to-end item flow and lifecycle

1. **Template definition** — built-in templates register on import and from
   `src/instrumentation.ts`.
2. **Custom fields** — a household adds fields via `createFieldDefinition` /
   `POST .../field-definitions` with `scope` set to a template key or `null`.
3. **Instantiation** — `instantiateItemFromTemplate` validates `metadata`
   against the template and `customFields` against the effective field set,
   then delegates to `createItem`, writing one normal `items` row with `type`,
   `metadata`, and `custom_fields`.
4. **Unified identity** — every template-produced item shares the single
   `items` table and the global `item_code_seq` / `items_item_code_unique`
   namespace.
5. **Maintenance alerts** — each template `maintenanceRules` entry becomes an
   independent `maintenance_plans` row linked to the item with its
   `trigger_type` and interval.
6. **Lifecycle** — editing or deleting a template, or editing/deleting a
   template-scoped custom field definition, never rewrites existing items:
   they keep their `item_code`, `type`, `metadata`, `custom_fields`, and
   materialized alerts. The change only affects validation of future writes.
   Per-item alert edits affect only that item's rows.

## Migrations and rollbacks

Apply with `npm run db:migrate`:

1. `drizzle/0005_unified_item_schema.sql` — creates `item_code_seq`, adds
   `item_code` (backfilled and defaulted from the sequence), `type`, and
   `metadata` to `items`, adds the global unique index and non-blank check,
   and leaves existing `asset_tag` behavior (per-property label sequence)
   unchanged. Rollback:
   `drizzle/rollbacks/0005_unified_item_schema.down.sql`.
2. `drizzle/0006_custom_field_definitions.sql` — adds `scope`,
   `default_value`, and `validation_rules` to `item_field_definitions` with
   partial unique indexes for global and scoped keys. Existing rows keep
   `scope = null` and become global fields; bundle imports preserve `scope`,
   `defaultValue`, and `validationRules`. Rollback:
   `drizzle/rollbacks/0006_custom_field_definitions.down.sql`.
3. `drizzle/0007_template_maintenance_rules.sql` — adds
   `maintenance_plans.trigger_type` (`time` default, `mileage`, `manual`) with a
   check constraint and widens `interval_unit` handling for mileage units.
   Rollback: `drizzle/rollbacks/0007_template_maintenance_rules.down.sql`.

Templates are in-memory definitions with no template table, so no data
migration is needed for template edits or deletions. Existing items need no
rewrite because `item_code`, `type`, `metadata`, and `custom_fields` are
already in `items`; maintenance alerts are copied per item as standalone
`maintenance_plans` rows.

Tests: `tests/integration/item-schema.test.ts` covers the schema objects,
generated defaults, duplicate-insert failure (`23505` /
`items_item_code_unique`), cross-type/cross-property service validation,
update validation, malformed type/metadata rejection, and migration
apply/rollback/re-apply.
