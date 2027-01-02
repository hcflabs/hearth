import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { userNavLayouts } from "@/server/db/schema/preferences";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError } from "@/server/http/errors";
import {
  DEFAULT_NAV_LAYOUT,
  NAV_ITEM_IDS,
  normalizeNavLayout,
  type NavLayout,
} from "@/lib/nav-layout";
import { writeAudit } from "./audit";

/**
 * Sidebar layouts are browser preferences, so they are per user (not per
 * property) and never exposed through the API-token surface.
 */
function requireSessionActor(actor: Actor): void {
  if (actor.token) {
    throw new ForbiddenError("Sidebar settings are only available in the browser.");
  }
}

/** Reads the caller's saved sidebar layout. No row means the default layout. */
export async function getNavLayout(actor: Actor): Promise<NavLayout> {
  requireSessionActor(actor);
  const rows = await db
    .select({ layout: userNavLayouts.layout })
    .from(userNavLayouts)
    .where(eq(userNavLayouts.userId, actor.userId))
    .limit(1);
  const row = rows[0];
  if (!row) return { ...DEFAULT_NAV_LAYOUT };
  return normalizeNavLayout(row.layout, NAV_ITEM_IDS);
}

/** Saves the caller's sidebar layout after normalizing it. */
export async function saveNavLayout(actor: Actor, input: unknown): Promise<NavLayout> {
  requireSessionActor(actor);
  const layout = normalizeNavLayout(input, NAV_ITEM_IDS);
  const updatedAt = new Date();

  await db
    .insert(userNavLayouts)
    .values({ userId: actor.userId, layout, updatedAt })
    .onConflictDoUpdate({
      target: userNavLayouts.userId,
      set: { layout, updatedAt },
    });

  await writeAudit(actor, {
    propertyId: null,
    action: "user.sidebar",
    entityType: "user",
    entityId: actor.userId,
    diff: { layout },
  });

  return layout;
}

/** Deletes the caller's saved layout, restoring the default sidebar. */
export async function resetNavLayout(actor: Actor): Promise<NavLayout> {
  requireSessionActor(actor);
  await db.delete(userNavLayouts).where(eq(userNavLayouts.userId, actor.userId));

  await writeAudit(actor, {
    propertyId: null,
    action: "user.sidebar_reset",
    entityType: "user",
    entityId: actor.userId,
  });

  return { ...DEFAULT_NAV_LAYOUT };
}
