# End-to-end item template flow

Status: implemented and covered by `tests/integration/template-integration.test.ts`.
Date: 2026-12-31

This document ties together the unified item schema, the item template registry,
scoped custom entry fields, and inherited maintenance alerts.

## Flow

1. **Template definition** — Built-in templates (`car`, `computer`, `appliance`)
   are registered from `src/server/services/inventory/templates.ts` on import and
   idempotently from `src/instrumentation.ts`. Each `ItemTemplate` carries an
   `id`, `name`, `typeKey`, `description`, type-specific `fields`, and default
   `maintenanceRules`. Templates inherit the common item fields and may not
   redefine reserved keys such as `item_code`.
2. **Custom fields for a template** — A household adds user-defined fields via
   `createFieldDefinition` / `POST /api/v1/properties/:propertyId/field-definitions`
   with `scope` set to the template key (for example `scope: "car"`) or `null`
   for a global field. `getEffectiveFieldSet` merges built-in template fields,
   global custom fields, and template-scoped custom fields. Reserved common-field
   keys and duplicates within the same scope are rejected.
3. **Instantiation** — `instantiateItemFromTemplate` (called by
   `POST /api/v1/properties/:propertyId/items/from-template`) validates
   `metadata` against the template's built-in field definitions and validates
   `customFields` against the effective field set. It then delegates to
   `createItem`, which writes a normal row into `items`, sets `items.type` to
   the template's `typeKey`, stores the validated metadata in `items.metadata`,
   and stores custom-field values in `items.custom_fields`.
4. **Unified identity** — Every template-produced item shares the single `items`
   table and the global `item_code_seq`/`items_item_code_unique` namespace.
   Supplying the same `itemCode` for items created from different templates (or
   different properties) fails with a conflict; auto-generated codes never
   collide.
5. **Maintenance alerts** — After the item row is created, each of the
   template's `maintenanceRules` is materialized as an independent
   `maintenance_plans` row linked to that item with its `trigger_type`
   (`time`, `mileage`, or `manual`) and interval. Car items inherit
   `Change tires`, `Change oil`, and `Windshield wiper replacement`; Appliance
   items inherit `Change filter`. Per-item edits, disables, archives, and
   template edits/deletes affect only their own rows and never rewrite existing
   items or alerts.
6. **Lifecycle resilience** — `updateTemplate` revalidates a changed definition
   before replacing it in the registry; `deleteTemplate` removes it from the
   registry. Items already created from the template keep their `item_code`,
   `type`, `metadata`, `custom_fields`, and materialized maintenance alerts.
   Deleting or editing a template-scoped custom field definition likewise does
   not rewrite stored item rows; it only affects validation of future writes.

## Migration steps

Apply the Drizzle migrations in order with `npm run db:migrate`:

1. `drizzle/0005_unified_item_schema.sql` — adds `item_code_seq`,
   `items.item_code` (backfilled and defaulted from the sequence),
   `items.type`, and `items.metadata`, plus the global unique index and
   non-blank check. Rollback:
   `drizzle/rollbacks/0005_unified_item_schema.down.sql`.
2. `drizzle/0006_custom_field_definitions.sql` — adds `scope`,
   `default_value`, and `validation_rules` to `item_field_definitions` with
   partial unique indexes for global and scoped keys. Existing rows keep
   `scope = null` and become global fields. Rollback:
   `drizzle/rollbacks/0006_custom_field_definitions.down.sql`.
3. `drizzle/0007_template_maintenance_rules.sql` — adds
   `maintenance_plans.trigger_type` (`time` default, `mileage`, `manual`) with a
   check constraint, and widens `interval_unit` handling for mileage units.
   Rollback: `drizzle/rollbacks/0007_template_maintenance_rules.down.sql`.

Templates themselves are in-memory definitions with no template table, so no
data migration is needed for template edits or deletions. Existing items need
no rewrite because `item_code`, `type`, `metadata`, and `custom_fields` are
already in `items`; maintenance alerts are copied per item as standalone
`maintenance_plans` rows.

## Verification

`tests/integration/template-integration.test.ts` covers:

- Car and Appliance instantiation with their default maintenance alerts and
  distinct generated item codes.
- Adding a template-scoped custom field and instantiating an item with it
  through both the service layer and the API routes.
- Duplicate `item_code` rejection across different item types.
- Rejection of invalid metadata, unknown keys (including a smuggled
  `item_code`), mismatched types, and invalid appliance metadata without creating
  orphan items.
- Editing and deleting a registered template, instantiating after an edit, and
  verifying existing items, custom fields, and alerts remain intact.
