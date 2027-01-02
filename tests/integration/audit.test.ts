import { afterAll, beforeAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { NotFoundError } from "@/server/http/errors";
import { listRecordAuditHistory, writeAudit } from "@/server/services/audit";
import { createTestHousehold } from "../support/household";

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

it("shares property-scoped record audit history with names and authorizes outsiders", async () => {
  const household = await createTestHousehold("audit-history");
  try {
    const entityId = `history-${randomUUID()}`;
    await writeAudit(
      { userId: household.editor.id },
      {
        propertyId: household.propertyA.id,
        action: "item.update",
        entityType: "item",
        entityId,
        diff: { name: { from: "a", to: "b" } },
      },
    );

    const history = await listRecordAuditHistory(household.viewer.actor, household.propertyA.id, [
      { entityType: "item", entityId },
    ]);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      action: "item.update",
      actorName: "Test editor",
    });
    expect(history[0]?.createdAt).toBeInstanceOf(Date);
    expect(JSON.stringify(history)).not.toContain("@hearth.test");

    await expect(
      listRecordAuditHistory(household.outsider.actor, household.propertyA.id, [
        { entityType: "item", entityId },
      ]),
    ).rejects.toBeInstanceOf(NotFoundError);
  } finally {
    await household.cleanup();
  }
});
