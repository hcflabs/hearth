import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { ShareBookletDesignField } from "../../validation/share-booklet";
import { user } from "./auth";
import { properties } from "./properties";

export interface BookletOwnerNoteEntry {
  title: string;
  body: string;
}

export interface BookletOwnerNotes {
  intro?: string;
  entries?: BookletOwnerNoteEntry[];
}

/**
 * A saved share-booklet draft. The draft stores only the owner's selection
 * (which source rows and room-design fields to include, plus owner-authored
 * notes). The shareable booklet document is rebuilt from live source rows with
 * the schema's allowlist redaction helpers whenever it is previewed or
 * exported, so unselected or private fields never become part of the draft.
 */
export const shareBooklets = pgTable(
  "share_booklets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    locale: text("locale").notNull().default("en-US"),
    roomIds: uuid("room_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    roomDesignFields: text("room_design_fields")
      .array()
      .$type<ShareBookletDesignField[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    metricIds: uuid("metric_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    includeOwnerNotes: boolean("include_owner_notes").notNull().default(false),
    ownerNotes: jsonb("owner_notes").$type<BookletOwnerNotes | null>(),
    createdBy: text("created_by").references(() => user.id),
    updatedBy: text("updated_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [index("share_booklets_property_idx").on(table.propertyId)],
);
