import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import {
  itemLoans,
  items,
  maintenanceLogs,
  maintenancePlans,
} from "@/server/db/schema/inventory";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createTokenKey } from "@/server/services/tokens";
import {
  archivePlan,
  createPlan,
  listLogs,
  listPlans,
  logMaintenance,
  updatePlan,
} from "@/server/services/inventory/maintenance";
import { getAlerts } from "@/server/services/overview";
import {
  GET as listPlansRoute,
  POST as createPlanRoute,
} from "@/app/api/v1/properties/[propertyId]/maintenance/plans/route";
import {
  DELETE as archivePlanRoute,
  GET as getPlanRoute,
  PATCH as updatePlanRoute,
} from "@/app/api/v1/properties/[propertyId]/maintenance/plans/[planId]/route";
import {
  GET as listLogsRoute,
  POST as logMaintenanceRoute,
} from "@/app/api/v1/properties/[propertyId]/maintenance/plans/[planId]/logs/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t11-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin }, email };
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db
      .update(properties)
      .set({ createdBy: null })
      .where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
}

function dateOnly(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

let admin: TestUser;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;
let itemAId: string;
let itemA2Id: string;
let itemBId: string;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Maintenance A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Maintenance B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");

  const insertedA = await db
    .insert(items)
    .values({ propertyId: propertyA.id, name: "HVAC unit" })
    .returning({ id: items.id });
  itemAId = insertedA[0]!.id;
  const insertedA2 = await db
    .insert(items)
    .values({ propertyId: propertyA.id, name: "Water heater" })
    .returning({ id: items.id });
  itemA2Id = insertedA2[0]!.id;
  const insertedB = await db
    .insert(items)
    .values({ propertyId: propertyB.id, name: "Cabin stove" })
    .returning({ id: items.id });
  itemBId = insertedB[0]!.id;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("maintenance plan date math", () => {
  it("clamps month-end next-due dates when logging completion", async () => {
    const plan = await createPlan(editor.actor, propertyA.id, {
      itemId: itemA2Id,
      name: "Flush tank",
      intervalValue: 1,
      intervalUnit: "months",
    });

    const { plan: updated } = await logMaintenance(editor.actor, plan.id, {
      performedOn: new Date("2026-01-31T12:00:00Z"),
      notes: "Annual check",
    });

    expect(updated.lastPerformedOn).toBe("2026-01-31");
    expect(updated.nextDueOn).toBe("2026-02-28");
  });
});

describe("maintenance completion logging", () => {
  it("logs completion and advances the plan in one transaction", async () => {
    const plan = await createPlan(editor.actor, propertyA.id, {
      itemId: itemAId,
      name: "Change filter",
      intervalValue: 3,
      intervalUnit: "months",
    });

    const { log, plan: updated } = await logMaintenance(editor.actor, plan.id, {
      performedOn: new Date("2026-03-15"),
      costCents: 4500,
      notes: "MERV 11",
    });

    expect(updated.lastPerformedOn?.slice(0, 10)).toBe("2026-03-15");
    expect(updated.nextDueOn?.slice(0, 10)).toBe("2026-06-15");
    expect(log.planId).toBe(plan.id);
    expect(log.performedOn).toBe("2026-03-15");
    expect(log.costCents).toBe(4500);
    expect(log.notes).toBe("MERV 11");
    expect(log.performedBy).toBe(editor.id);

    const audits = await db
      .select({ action: auditEvents.action, entityType: auditEvents.entityType })
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, propertyA.id));
    expect(audits.some((event) => event.action === "maintenance_log.create")).toBe(true);
    expect(audits.some((event) => event.action === "maintenance_plan.update")).toBe(true);

    const alerts = await getAlerts(editor.actor, propertyA.id);
    expect(alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "maintenance", entityId: plan.id }),
      ]),
    );

    const logs = await listLogs(editor.actor, plan.id);
    expect(logs.some((row) => row.id === log.id)).toBe(true);
  });

  it("rejects bad log input without touching the plan", async () => {
    const plan = await createPlan(editor.actor, propertyA.id, {
      itemId: itemA2Id,
      name: "Inspect anode",
      intervalValue: 1,
      intervalUnit: "years",
    });

    await expect(
      logMaintenance(editor.actor, plan.id, {
        performedOn: new Date("2026-05-01"),
        costCents: -5,
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      logMaintenance(editor.actor, plan.id, { performedOn: "not-a-date" as never }),
    ).rejects.toThrow(ValidationError);

    const logs = await db
      .select()
      .from(maintenanceLogs)
      .where(eq(maintenanceLogs.planId, plan.id));
    expect(logs).toHaveLength(0);
    const [unchanged] = await db
      .select()
      .from(maintenancePlans)
      .where(eq(maintenancePlans.id, plan.id));
    expect(unchanged?.lastPerformedOn).toBeNull();
  });
});

describe("maintenance authorization and scoping", () => {
  it("limits plan creation and logging to editors and above", async () => {
    await expect(
      createPlan(viewer.actor, propertyA.id, {
        itemId: itemAId,
        name: "Viewer plan",
        intervalValue: 1,
        intervalUnit: "months",
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      createPlan(outsider.actor, propertyA.id, {
        itemId: itemAId,
        name: "Outsider plan",
        intervalValue: 1,
        intervalUnit: "months",
      }),
    ).rejects.toThrow(ForbiddenError);

    const plan = await createPlan(editor.actor, propertyA.id, {
      itemId: itemAId,
      name: "Belt check",
      intervalValue: 6,
      intervalUnit: "months",
    });
    await expect(
      logMaintenance(viewer.actor, plan.id, { performedOn: new Date("2026-04-01") }),
    ).rejects.toThrow(ForbiddenError);
    await expect(archivePlan(viewer.actor, plan.id)).rejects.toThrow(ForbiddenError);
    await expect(
      updatePlan(viewer.actor, plan.id, { name: "Nope" }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("rejects items and plans from another property", async () => {
    await expect(
      createPlan(editor.actor, propertyA.id, {
        itemId: itemBId,
        name: "Cross property",
        intervalValue: 1,
        intervalUnit: "months",
      }),
    ).rejects.toThrow(NotFoundError);

    await addMember(admin.actor, propertyB.id, editor.id, "editor");
    const planB = await createPlan(editor.actor, propertyB.id, {
      itemId: itemBId,
      name: "Cabin filter",
      intervalValue: 2,
      intervalUnit: "months",
    });
    await expect(getAlerts(outsider.actor, propertyA.id)).rejects.toThrow(ForbiddenError);
    expect((await listPlans(editor.actor, propertyA.id)).some((p) => p.id === planB.id)).toBe(
      false,
    );
  });
});

describe("maintenance plan filters", () => {
  it("groups plans by due state and hides archived ones", async () => {
    const property = await createProperty(admin.actor, {
      name: `Filters ${randomUUID().slice(0, 6)}`,
      kind: "rental",
    });
    createdPropertyIds.push(property.id);
    await addMember(admin.actor, property.id, editor.id, "editor");
    const [item] = await db
      .insert(items)
      .values({ propertyId: property.id, name: "Furnace" })
      .returning({ id: items.id });
    const itemId = item!.id;

    const overdue = await createPlan(editor.actor, property.id, {
      itemId,
      name: "Overdue task",
      intervalValue: 1,
      intervalUnit: "months",
    });
    const upcoming = await createPlan(editor.actor, property.id, {
      itemId,
      name: "Upcoming task",
      intervalValue: 1,
      intervalUnit: "days",
    });
    const active = await createPlan(editor.actor, property.id, {
      itemId,
      name: "Active task",
      intervalValue: 1,
      intervalUnit: "years",
    });
    const archived = await createPlan(editor.actor, property.id, {
      itemId,
      name: "Archived task",
      intervalValue: 1,
      intervalUnit: "years",
    });
    await archivePlan(editor.actor, archived.id);

    // Move the overdue plan into the past through a completion logged long ago.
    await logMaintenance(editor.actor, overdue.id, {
      performedOn: dateOnly(-45),
    });
    // Move the upcoming plan just ahead of today.
    await logMaintenance(editor.actor, upcoming.id, {
      performedOn: dateOnly(-1),
    });

    const all = await listPlans(editor.actor, property.id);
    expect(all.map((plan) => plan.id)).toEqual(
      expect.arrayContaining([overdue.id, upcoming.id, active.id]),
    );
    expect(all.some((plan) => plan.id === archived.id)).toBe(false);

    const overdueRows = await listPlans(editor.actor, property.id, "overdue");
    expect(overdueRows.map((plan) => plan.id)).toEqual([overdue.id]);
    expect(overdueRows[0]?.dueState).toBe("overdue");

    const upcomingRows = await listPlans(editor.actor, property.id, "upcoming");
    expect(upcomingRows.map((plan) => plan.id)).toEqual([upcoming.id]);
    expect(upcomingRows[0]?.dueState).toBe("upcoming");

    const activeRows = await listPlans(editor.actor, property.id, "active");
    expect(activeRows.map((plan) => plan.id)).toEqual([active.id]);
    expect(activeRows[0]?.dueState).toBe("active");

    const alerts = await getAlerts(editor.actor, property.id);
    expect(alerts.some((alert) => alert.entityId === archived.id)).toBe(false);
  });
});

describe("household alerts", () => {
  it("surfaces overdue and upcoming maintenance, warranty, expiry, stock, and loan alerts for one property", async () => {
    const property = await createProperty(admin.actor, {
      name: `Alerts ${randomUUID().slice(0, 6)}`,
      kind: "primary_residence",
    });
    createdPropertyIds.push(property.id);
    await addMember(admin.actor, property.id, editor.id, "editor");

    const [soonItem] = await db
      .insert(items)
      .values({
        propertyId: property.id,
        name: "Smoke alarm",
        warrantyExpiresOn: dateOnly(20),
        expiresOn: dateOnly(5),
        quantity: "2",
        reorderPoint: "5",
      })
      .returning({ id: items.id });
    const soonItemId = soonItem!.id;

    const [expiredItem] = await db
      .insert(items)
      .values({
        propertyId: property.id,
        name: "Fire extinguisher",
        expiresOn: dateOnly(-3),
      })
      .returning({ id: items.id });
    const expiredItemId = expiredItem!.id;

    const [planItem] = await db
      .insert(items)
      .values({ propertyId: property.id, name: "Boiler" })
      .returning({ id: items.id });
    const plan = await createPlan(editor.actor, property.id, {
      itemId: planItem!.id,
      name: "Boiler service",
      intervalValue: 1,
      intervalUnit: "months",
    });
    await logMaintenance(editor.actor, plan.id, { performedOn: dateOnly(-40) });

    const [loan] = await db
      .insert(itemLoans)
      .values({
        propertyId: property.id,
        itemId: soonItemId,
        borrowerName: "Sam",
        loanedOn: dateOnly(-10),
        dueOn: dateOnly(-2),
      })
      .returning({ id: itemLoans.id });

    // Another property's alert should not leak into this property's queue.
    const otherProperty = await createProperty(admin.actor, {
      name: `Other ${randomUUID().slice(0, 6)}`,
      kind: "secondary",
    });
    createdPropertyIds.push(otherProperty.id);
    await addMember(admin.actor, otherProperty.id, editor.id, "editor");
    const [otherItem] = await db
      .insert(items)
      .values({
        propertyId: otherProperty.id,
        name: "Other alarm",
        warrantyExpiresOn: dateOnly(2),
        expiresOn: dateOnly(2),
        quantity: "1",
        reorderPoint: "9",
      })
      .returning({ id: items.id });
    const otherPlan = await createPlan(editor.actor, otherProperty.id, {
      itemId: otherItem!.id,
      name: "Other plan",
      intervalValue: 1,
      intervalUnit: "days",
    });

    const alerts = await getAlerts(editor.actor, property.id);
    expect(alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "maintenance", entityId: plan.id, severity: "overdue" }),
        expect.objectContaining({
          kind: "warranty",
          entityId: soonItemId,
          severity: "warning",
        }),
        expect.objectContaining({ kind: "expiry", entityId: soonItemId, severity: "warning" }),
        expect.objectContaining({
          kind: "expiry",
          entityId: expiredItemId,
          severity: "overdue",
        }),
        expect.objectContaining({ kind: "low_stock", entityId: soonItemId }),
        expect.objectContaining({ kind: "loan", entityId: loan!.id, severity: "overdue" }),
      ]),
    );
    expect(alerts.some((alert) => alert.entityId === otherItem!.id)).toBe(false);
    expect(alerts.some((alert) => alert.entityId === otherPlan.id)).toBe(false);
  });
});

describe("maintenance HTTP routes", () => {
  it("authenticates plan and log routes and validates input", async () => {
    const writeKey = await createTokenKey(editor.actor, {
      name: "maintenance-write",
      scopes: ["read", "write"],
      propertyId: propertyA.id,
    });
    const readKey = await createTokenKey(viewer.actor, {
      name: "maintenance-read",
      scopes: ["read"],
      propertyId: propertyA.id,
    });

    const anonymous = await listPlansRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/maintenance/plans`),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(anonymous.status).toBe(401);

    const createResponse = await createPlanRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/maintenance/plans`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          itemId: itemAId,
          name: "Grease bearing",
          intervalValue: 6,
          intervalUnit: "months",
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(createResponse.status).toBe(201);
    const createBody = (await createResponse.json()) as { plan: { id: string } };
    const planId = createBody.plan.id;

    const forbiddenCreate = await createPlanRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/maintenance/plans`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${readKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          itemId: itemAId,
          name: "No write scope",
          intervalValue: 1,
          intervalUnit: "months",
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(forbiddenCreate.status).toBe(403);

    const badCreate = await createPlanRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/maintenance/plans`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ itemId: itemAId, name: "Bad interval", intervalValue: 0 }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(badCreate.status).toBe(400);

    const listResponse = await listPlansRoute(
      new Request(
        `http://localhost/api/v1/properties/${propertyA.id}/maintenance/plans?filter=all`,
        { headers: { authorization: `Bearer ${writeKey.token}` } },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(listResponse.status).toBe(200);
    const listBody = (await listResponse.json()) as { plans: { id: string }[] };
    expect(listBody.plans.some((plan) => plan.id === planId)).toBe(true);

    const logResponse = await logMaintenanceRoute(
      new Request(
        `http://localhost/api/v1/properties/${propertyA.id}/maintenance/plans/${planId}/logs`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${writeKey.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ performedOn: "2026-03-15", costCents: 4500, notes: "Done" }),
        },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id, planId }) },
    );
    expect(logResponse.status).toBe(201);
    const logBody = (await logResponse.json()) as {
      log: { id: string; planId: string };
      plan: { lastPerformedOn: string; nextDueOn: string };
    };
    expect(logBody.log.planId).toBe(planId);
    expect(logBody.plan.lastPerformedOn).toBe("2026-03-15");
    expect(logBody.plan.nextDueOn).toBe("2026-09-15");

    const logsResponse = await listLogsRoute(
      new Request(
        `http://localhost/api/v1/properties/${propertyA.id}/maintenance/plans/${planId}/logs`,
        { headers: { authorization: `Bearer ${readKey.token}` } },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id, planId }) },
    );
    expect(logsResponse.status).toBe(200);
    const logsBody = (await logsResponse.json()) as { logs: { id: string }[] };
    expect(logsBody.logs.some((log) => log.id === logBody.log.id)).toBe(true);

    const getResponse = await getPlanRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/maintenance/plans/${planId}`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ propertyId: propertyA.id, planId }) },
    );
    expect(getResponse.status).toBe(200);

    const patchResponse = await updatePlanRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/maintenance/plans/${planId}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ intervalValue: 12, intervalUnit: "months" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id, planId }) },
    );
    expect(patchResponse.status).toBe(200);
    const patchBody = (await patchResponse.json()) as { plan: { intervalValue: number } };
    expect(patchBody.plan.intervalValue).toBe(12);

    const deleteResponse = await archivePlanRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/maintenance/plans/${planId}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${writeKey.token}` },
      }),
      { params: Promise.resolve({ propertyId: propertyA.id, planId }) },
    );
    expect(deleteResponse.status).toBe(200);

    const [archived] = await db
      .select({ archivedAt: maintenancePlans.archivedAt, isActive: maintenancePlans.isActive })
      .from(maintenancePlans)
      .where(and(eq(maintenancePlans.id, planId), eq(maintenancePlans.propertyId, propertyA.id)));
    expect(archived?.archivedAt).not.toBeNull();
    expect(archived?.isActive).toBe(false);
  });
});
