import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { properties } from "./properties";
import { rooms } from "./rooms";

export const locations = pgTable(
  "locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => locations.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    kind: text("kind"),
    notes: text("notes"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdBy: text("created_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("locations_property_idx").on(table.propertyId)],
);

export const itemCategories = pgTable(
  "item_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    color: text("color"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("item_categories_property_name_unique").on(table.propertyId, table.name),
  ],
);

/**
 * Global sequence for auto-generated item codes. The `items.item_code` default
 * reads this sequence, so every auto-assigned code is globally unique across
 * all properties, item types, and templates.
 */
export const itemCodeSequence = pgSequence("item_code_seq", { startWith: 1, increment: 1 });

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").references(() => locations.id, { onDelete: "set null" }),
    parentItemId: uuid("parent_item_id").references((): AnyPgColumn => items.id, {
      onDelete: "set null",
    }),
    categoryId: uuid("category_id").references(() => itemCategories.id, { onDelete: "set null" }),
    /**
     * Canonical human-readable code, globally unique across every item type,
     * template, and property. User-supplied values are normalized to uppercase
     * and checked in the item service; the unique index is the backstop.
     */
    itemCode: text("item_code")
      .notNull()
      .default(sql`'ITM-' || lpad(nextval('item_code_seq')::text, 6, '0')`),
    /** Type discriminator: one of the built-in or template-provided type keys. */
    type: text("type").notNull().default("general"),
    /** Type-specific payload validated against the item's template field set. */
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    name: text("name").notNull(),
    description: text("description"),
    notes: text("notes"),
    quantity: numeric("quantity", { precision: 18, scale: 4 }).notNull().default("1"),
    unit: text("unit"),
    condition: text("condition").$type<ItemCondition>().notNull().default("unknown"),
    status: text("status").$type<ItemStatus>().notNull().default("owned"),
    serialNumber: text("serial_number"),
    sku: text("sku"),
    barcode: text("barcode"),
    assetTag: text("asset_tag"),
    model: text("model"),
    modelYear: integer("model_year"),
    manufacturer: text("manufacturer"),
    brand: text("brand"),
    /** Canonical acquisition date (date the household acquired the item). */
    purchaseDate: date("purchase_date"),
    purchaseCostCents: integer("purchase_cost_cents"),
    purchaseVendor: text("purchase_vendor"),
    receiptNumber: text("receipt_number"),
    currentValueCents: integer("current_value_cents"),
    valuationDate: date("valuation_date"),
    replacementCostCents: integer("replacement_cost_cents"),
    insuredValueCents: integer("insured_value_cents"),
    warrantyExpiresOn: date("warranty_expires_on"),
    warrantyProvider: text("warranty_provider"),
    warrantyNotes: text("warranty_notes"),
    expiresOn: date("expires_on"),
    reorderPoint: numeric("reorder_point", { precision: 18, scale: 4 }),
    tags: text("tags").array().$type<string[]>().notNull().default(sql`'{}'::text[]`),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>(),
    externalId: text("external_id"),
    createdBy: text("created_by").references(() => user.id),
    updatedBy: text("updated_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("items_property_idx").on(table.propertyId),
    uniqueIndex("items_item_code_unique").on(table.itemCode),
    check("items_item_code_not_blank", sql`${table.itemCode} <> ''`),
    uniqueIndex("items_property_asset_tag_unique").on(table.propertyId, table.assetTag),
    uniqueIndex("items_property_external_id_unique")
      .on(table.propertyId, table.externalId)
      .where(sql`${table.externalId} is not null`),
  ],
);

export const itemFieldDefinitions = pgTable(
  "item_field_definitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    label: text("label").notNull(),
    type: text("type").$type<ItemFieldType>().notNull(),
    options: jsonb("options").$type<string[]>(),
    /**
     * Null means the field applies globally to every item type at the
     * property. A non-null value is a template/type key (for example `car`)
     * and scopes the field to items whose `items.type` matches it.
     */
    scope: text("scope"),
    /** Optional default applied when an item omits this field. */
    defaultValue: jsonb("default_value").$type<unknown>(),
    /** Type-specific validation rules (bounds, length, pattern). */
    validationRules: jsonb("validation_rules").$type<ItemFieldValidationRules>(),
    required: boolean("required").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("item_field_definitions_property_key_global_unique")
      .on(table.propertyId, table.key)
      .where(sql`${table.scope} is null`),
    uniqueIndex("item_field_definitions_property_scope_key_unique")
      .on(table.propertyId, table.scope, table.key)
      .where(sql`${table.scope} is not null`),
  ],
);

export const maintenancePlans = pgTable(
  "maintenance_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /**
     * How this upkeep is scheduled: `time` (calendar interval), `mileage`
     * (distance interval in miles/kilometers), or `manual` (no automatic due
     * date). Defaults to `time` for existing rows.
     */
    triggerType: text("trigger_type").$type<MaintenanceTriggerType>().notNull().default("time"),
    instructions: text("instructions"),
    partsNeeded: text("parts_needed").array().$type<string[]>(),
    provider: text("provider"),
    contact: text("contact"),
    intervalValue: integer("interval_value"),
    intervalUnit: text("interval_unit").$type<MaintenanceIntervalUnit>(),
    lastPerformedOn: date("last_performed_on"),
    nextDueOn: date("next_due_on"),
    estimatedCostCents: integer("estimated_cost_cents"),
    isActive: boolean("is_active").notNull().default(true),
    externalId: text("external_id"),
    createdBy: text("created_by").references(() => user.id),
    updatedBy: text("updated_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("maintenance_plans_property_idx").on(table.propertyId),
    index("maintenance_plans_item_idx").on(table.itemId),
    check(
      "maintenance_plans_trigger_type_check",
      sql`${table.triggerType} in ('time', 'mileage', 'manual')`,
    ),
  ],
);

export const maintenanceLogs = pgTable(
  "maintenance_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    planId: uuid("plan_id").references(() => maintenancePlans.id, { onDelete: "set null" }),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    performedOn: date("performed_on").notNull(),
    performedBy: text("performed_by").references(() => user.id),
    costCents: integer("cost_cents"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("maintenance_logs_property_idx").on(table.propertyId),
    index("maintenance_logs_plan_idx").on(table.planId),
  ],
);

export const itemLoans = pgTable(
  "item_loans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    borrowerName: text("borrower_name").notNull(),
    borrowerContact: text("borrower_contact"),
    loanedOn: date("loaned_on").notNull(),
    dueOn: date("due_on"),
    returnedOn: date("returned_on"),
    notes: text("notes"),
    createdBy: text("created_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("item_loans_property_idx").on(table.propertyId)],
);

export const itemLinks = pgTable(
  "item_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    relatedItemId: uuid("related_item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    relation: text("relation").$type<ItemRelation>().notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("item_links_item_related_relation_unique").on(
      table.itemId,
      table.relatedItemId,
      table.relation,
    ),
  ],
);

/**
 * Links an inventory item to a room in its house's design catalog. Replaces
 * free-text room entry on inventory: the picker reads active catalog rooms
 * grouped by accessible house, and a unique `(item_id, room_id)` index keeps
 * the same room from being linked twice.
 */
export const itemRoomLinks = pgTable(
  "item_room_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("item_room_links_item_room_unique").on(table.itemId, table.roomId),
    index("item_room_links_property_idx").on(table.propertyId),
    index("item_room_links_item_idx").on(table.itemId),
    index("item_room_links_room_idx").on(table.roomId),
  ],
);

export type ItemRoomLink = typeof itemRoomLinks.$inferSelect;
export type ItemCondition = "new" | "good" | "fair" | "poor" | "unknown";
export type ItemStatus = "owned" | "loaned" | "sold" | "disposed" | "lost";
export type ItemFieldType = "text" | "number" | "date" | "boolean" | "select";
export interface ItemFieldValidationRules {
  min?: number;
  max?: number;
  integer?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  patternMessage?: string;
}
export type MaintenanceTriggerType = "time" | "mileage" | "manual";
export type MaintenanceIntervalUnit = "days" | "weeks" | "months" | "years" | "miles" | "kilometers";
export type ItemRelation = "accessory_of" | "component_of" | "spare_for" | "related";
