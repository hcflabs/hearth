import { config } from "@/server/config";
import { db } from "@/server/db";
import { user } from "@/server/db/schema/auth";
import { logger } from "@/server/logger";
import { writeAudit } from "@/server/services/audit";
import { createCredentialUser } from "./users";

let inFlight: Promise<void> | null = null;

async function hasAnyUser(): Promise<boolean> {
  const rows = await db.select({ id: user.id }).from(user).limit(1);
  return rows.length > 0;
}

async function runEnsureInitialAdmin(): Promise<void> {
  const email = config.INITIAL_ADMIN_EMAIL;
  const password = config.INITIAL_ADMIN_PASSWORD;

  if (!email || !password) {
    logger.info(
      "Initial admin bootstrap skipped: INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD are not both configured",
    );
    return;
  }

  if (await hasAnyUser()) return;

  try {
    const created = await createCredentialUser({
      email,
      name: "Administrator",
      password,
      role: "admin",
    });

    await writeAudit(
      { userId: created.id },
      {
        propertyId: null,
        action: "user.bootstrap",
        entityType: "user",
        entityId: created.id,
        diff: { role: "admin", source: "bootstrap" },
      },
    );

    logger.info({ userId: created.id }, "Initial admin account created");
  } catch (error) {
    // A concurrent startup may have created the first user between the check
    // and the insert. Treat that as success if any user now exists.
    if (await hasAnyUser()) return;
    throw error;
  }
}

/**
 * Creates the configured initial admin when the database has no users yet.
 * Safe to call on every server start and repeatedly; at most one admin is
 * created.
 */
export function ensureInitialAdmin(): Promise<void> {
  if (!inFlight) {
    inFlight = runEnsureInitialAdmin().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}
