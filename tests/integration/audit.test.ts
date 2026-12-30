import { afterAll, beforeAll, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { writeAudit } from "@/server/services/audit";

const entityId = "audit-test-entity";

beforeAll(async () => {
  await db.delete(auditEvents).where(eq(auditEvents.entityId, entityId));
});

afterAll(async () => {
  await db.delete(auditEvents).where(eq(auditEvents.entityId, entityId));
  await pool.end();
});

it("writes a global audit event with a null property id", async () => {
  await writeAudit(
    { userId: "audit-test-actor" },
    {
      propertyId: null,
      action: "user.test",
      entityType: "user",
      entityId,
      diff: { field: { from: "a", to: "b" } },
    },
  );

  const rows = await db
    .select()
    .from(auditEvents)
    .where(and(eq(auditEvents.entityId, entityId), eq(auditEvents.entityType, "user")));

  expect(rows).toHaveLength(1);
  expect(rows[0]?.propertyId).toBeNull();
  expect(rows[0]?.actorId).toBe("audit-test-actor");
  expect(rows[0]?.action).toBe("user.test");
});
