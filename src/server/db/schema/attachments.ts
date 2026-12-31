import { boolean, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { properties } from "./properties";

export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    entityType: text("entity_type").$type<AttachmentEntityType>().notNull(),
    entityId: uuid("entity_id").notNull(),
    kind: text("kind").$type<AttachmentKind>().notNull(),
    filename: text("filename").notNull(),
    caption: text("caption"),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageKey: text("storage_key").notNull(),
    thumbnailStorageKey: text("thumbnail_storage_key"),
    isPrimary: boolean("is_primary").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    uploadedBy: text("uploaded_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("attachments_property_idx").on(table.propertyId),
    index("attachments_entity_idx").on(table.entityType, table.entityId),
  ],
);

export type AttachmentEntityType =
  | "item"
  | "maintenance_log"
  | "item_loan"
  | "project"
  | "task"
  | "project_expense"
  | "metric"
  | "dataset_row"
  | "room"
  | "room_change";

export type AttachmentKind =
  | "photo"
  | "inspiration"
  | "receipt"
  | "manual"
  | "warranty"
  | "invoice"
  | "other";
