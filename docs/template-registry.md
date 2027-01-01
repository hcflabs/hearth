# Item template registry

Status: implemented.
Date: 2026-12-31
Service: `src/server/services/inventory/templates.ts`
API validation: `src/server/validation/templates.ts`
Tests: `tests/unit/templates.test.ts`, `tests/integration/templates.test.ts`

The template registry defines item types and their type-specific metadata field
sets. It builds on the unified item schema (`docs/unified-item-schema.md`):
every item created from a template is still an ordinary row in `items` with the
same `items.id` and globally unique `items.item_code`.

## Template entity

A `Template` (TypeScript `ItemTemplate`) carries:

| Property | Meaning |
| --- | --- |
| `id` | Stable registry id (`car`, `computer`, `appliance`, …). Lowercase snake slug. |
| `name` | Household-facing name (`Car`, `Computer`, `Appliance`). |
| `typeKey` | Value written to `items.type` when an item is instantiated from the template. |
| `description` | Plain-language explanation of what the template is for. |
| `fields` | Declarative list of metadata field definitions (see below). |

Each field definition includes:

- `key` — lowercase snake slug stored in `items.metadata`.
- `label` — household-facing label.
- `dataType` — `text` | `number` | `date` | `boolean` | `select`.
- `required` — whether a value (or a default) must be present.
- `defaultValue` — optional value used when metadata omits the field.
- `validation` — optional rules: `min`/`max`/`integer` for numbers,
  `minLength`/`maxLength`/`pattern` for text, `options` for selects.

## Inherited common fields and reserved keys

Templates inherit the common item fields from the unified item schema
(`COMMON_ITEM_FIELD_KEYS`: `id`, `item_code`, `name`, `type`, `status`,
`location`, `acquisition_date`, `notes`, `property_id`, `metadata`,
`custom_fields`, timestamps). Templates describe only type-specific metadata;
they must not redefine common fields, and in particular must not define
`item_code` or its camelCase spelling `itemCode`.

`RESERVED_TEMPLATE_FIELD_KEYS` lists the protected keys. `validateTemplateDefinition`
rejects any template field using one of them, so a bad built-in or user template
fails fast before it can enter the registry.

## Built-in templates

Built-in templates load eagerly when the service module is imported and again,
idempotently, from server startup in `src/instrumentation.ts`
(`loadBuiltInTemplates()`). Registered built-ins:

### Car (`car`)
`make` (text, required), `model` (text, required), `year` (number, required,
1886–2100), `vin` (text, optional, 17 chars no I/O/Q), `license_plate` (text,
optional), `mileage` (number, optional, whole number ≥ 0), `fuel_type` (select,
required: gasoline, diesel, electric, hybrid, plug_in_hybrid, hydrogen, other).

### Computer (`computer`)
`cpu` (text, required), `ram_gb` (number, required, whole GB), `storage_gb`
(number, required, whole GB), `os` (text, required), `serial_number` (text,
optional).

### Appliance (`appliance`)
`appliance_category` (select, required: kitchen, laundry, hvac, water_heater,
cleaning, outdoor, other), `model_number` (text, required), `warranty_expiry`
(date, optional, `YYYY-MM-DD`).

## Services and API

Service (`src/server/services/inventory/templates.ts`):

- `listTemplates()` — all registered templates.
- `getTemplate(idOrTypeKey)` — lookup by id or type key; 404 if unknown.
- `registerTemplate(template)` — validate and add a template definition.
- `validateTemplateMetadata(template, metadata)` — pure metadata validation
  against the template fields.
- `instantiateItemFromTemplate(actor, propertyId, input)` — validates metadata
  and creates the item through `createItem`, setting `items.type` to the
  template's `typeKey` and storing normalized metadata in `items.metadata`.

HTTP routes:

- `GET /api/v1/templates` → `{ templates }` (authenticated).
- `GET /api/v1/templates/:templateId` → `{ template, commonFields }`.
- `POST /api/v1/properties/:propertyId/items/from-template` → `{ item }` (201;
  requires editor access). Body is the normal item create payload plus
  `templateId`.

## Validation behavior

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

## Downstream hooks

- Custom entry fields extend a template's effective field set alongside these
  built-in definitions (see the custom-fields card) and must reject reserved
  keys the same way.
- Default maintenance rules attach to templates and are materialized per item
  when `instantiateItemFromTemplate` creates it, without mutating template
  defaults.
