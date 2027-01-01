import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { properties } from "./properties";
import { projects } from "./projects";

/**
 * Per-property room design catalog. Rooms are the place to collect paint and
 * finish details, inspiration, and the changes a household is dreaming about
 * or has recorded for a space.
 *
 * The booklet selection workflow reads rooms and room changes from these
 * tables; the coupon `roomType` enum mirrors the share-booklet contract.
 */
export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    roomType: text("room_type").$type<RoomType>().notNull().default("other"),
    notes: text("notes"),
    paintColor: text("paint_color"),
    paintColorHex: text("paint_color_hex"),
    paintBrand: text("paint_brand"),
    paintFinish: text("paint_finish"),
    paintCode: text("paint_code"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdBy: text("created_by").references(() => user.id),
    updatedBy: text("updated_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [index("rooms_property_idx").on(table.propertyId)],
);

/** Links a design room to projects that change or realize it. */
export const roomProjects = pgTable(
  "room_projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("room_projects_room_project_unique").on(table.roomId, table.projectId),
    index("room_projects_property_idx").on(table.propertyId),
    index("room_projects_project_idx").on(table.projectId),
  ],
);

/**
 * Ideas and changes for a room: from a dream still forming to something
 * completed and recorded. A change may optionally point at the project doing
 * the work; linked projects are intentionally omitted from share booklets.
 */
export const roomChanges = pgTable(
  "room_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").$type<RoomChangeStatus>().notNull().default("dreaming"),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => user.id),
    updatedBy: text("updated_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("room_changes_property_idx").on(table.propertyId),
    index("room_changes_room_idx").on(table.roomId),
  ],
);

export type RoomType =
  | "living_room"
  | "bedroom"
  | "kitchen"
  | "dining_room"
  | "bathroom"
  | "office"
  | "hallway"
  | "laundry"
  | "garage"
  | "basement"
  | "attic"
  | "outdoor"
  | "other";

export type RoomChangeStatus = "dreaming" | "planned" | "in_progress" | "done";
