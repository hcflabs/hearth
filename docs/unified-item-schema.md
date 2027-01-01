# Unified inventory item schema

Status: implemented schema for the canonical inventory item model.
Date: 2026-12-31
Migration: `drizzle/0005_unified_item_schema.sql` (rollback: `drizzle/rollbacks/0005_unified_item_schema.down.sql`)
Schema source: `src/server/db/schema/inventory.ts`
Service validation: `src/server/services/inventory/items.ts`
API validation: `src/server/validation/items.ts`

## Canonical Item entity

Every inventory item — regardless of type or template — is a row in the single
`items` table. A type-specific item does not get its own table or identifier
namespace; it uses the same `items.id` and `items.item_code` as every other
item. Templates describe an item's type-specific field set and default
maintenance rules; they extend this entity and must not redefine the common
fields or `item_code`.

## Common field set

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

## Migration and rollback

`drizzle/0005_unified_item_schema.sql` creates `item_code_seq`, adds
`item_code` (backfilled for existing rows from the sequence), `type`, and
`metadata` to `items`, adds the global unique index and non-blank check, and
leaves existing `asset_tag` behavior (per-property label sequence) unchanged.
`drizzle/rollbacks/0005_unified_item_schema.down.sql` drops the constraint,
index, columns, and sequence. `tests/integration/item-schema.test.ts` covers the
schema objects, generated defaults, duplicate-insert failure (`23505` /
`items_item_code_unique`), cross-type/cross-property service validation,
update validation, malformed type/metadata rejection, and migration
apply/rollback/re-apply.
