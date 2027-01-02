import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";
import type { NavLayout } from "@/lib/nav-layout";

/**
 * Per-user sidebar layout. One row per user; no row means the default
 * layout. This is a browser preference, so it is excluded from data exports.
 */
export const userNavLayouts = pgTable("user_nav_layouts", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  layout: jsonb("layout").$type<NavLayout>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
