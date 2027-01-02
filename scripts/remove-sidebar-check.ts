import { eq } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { account, session, user } from "@/server/db/schema/auth";
import { auditEvents } from "@/server/db/schema/audit";
import { userNavLayouts } from "@/server/db/schema/preferences";

/**
 * Removes the user created by `scripts/seed-sidebar-check.ts` so a manual
 * browser check leaves no rows behind.
 */
async function main() {
  const email = (process.argv[2] ?? "sidebar-check@hearth.test").trim().toLowerCase();
  const rows = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  for (const row of rows) {
    await db.delete(auditEvents).where(eq(auditEvents.actorId, row.id));
    await db.delete(auditEvents).where(eq(auditEvents.entityId, row.id));
    await db.delete(userNavLayouts).where(eq(userNavLayouts.userId, row.id));
    await db.delete(account).where(eq(account.userId, row.id));
    await db.delete(session).where(eq(session.userId, row.id));
    await db.delete(user).where(eq(user.id, row.id));
    console.log(`removed ${email} (${row.id})`);
  }
  if (rows.length === 0) console.log(`no user named ${email}`);
  await pool.end();
}

void main();
