import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { properties } from "./properties";

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id").references(() => properties.id, { onDelete: "cascade" }),
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").$type<AuditEntityType>().notNull(),
    entityId: text("entity_id").notNull(),
    diff: jsonb("diff").$type<unknown>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_events_property_idx").on(table.propertyId),
    index("audit_events_entity_idx").on(table.entityType, table.entityId),
    index("audit_events_actor_idx").on(table.actorId),
  ],
);

export type AuditEntityType =
  | "item"
  | "item_link"
  | "item_loan"
  | "item_field_definition"
  | "location"
  | "item_category"
  | "maintenance_plan"
  | "maintenance_log"
  | "project"
  | "task"
  | "project_expense"
  | "metric"
  | "dataset"
  | "dataset_row"
  | "property"
  | "user"
  | "invitation"
  | "api_token"
  | "pet"
  | "pet_weight_entry"
  | "pet_health_record"
  | "pet_vaccination"
  | "pet_insurance_policy"
  | "pet_emergency_vet"
  | "pet_handling_instructions"
  | "pet_sitting_instruction_override"
  | "sitting_instruction"
  | "pet_file"
  | "share_booklet"
  | "room"
  | "room_change"
  | "room_media_asset"
  | "room_project_link";
