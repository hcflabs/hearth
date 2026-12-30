import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { itemLoans, items, maintenancePlans } from "@/server/db/schema/inventory";
import { projects, tasks } from "@/server/db/schema/projects";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { getOverview, getPortfolioOverview } from "@/server/services/overview";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t17-${label}-${randomUUID()}`;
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
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;
let propertyC: Property;
let itemAId: string;
let otherPropertyItemId: string;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Overview A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
    currency: "USD",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Overview B ${randomUUID().slice(0, 6)}`,
    kind: "rental",
    currency: "EUR",
  });
  propertyC = await createProperty(admin.actor, {
    name: `Overview C ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
    currency: "USD",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id, propertyC.id);

  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  await addMember(admin.actor, propertyB.id, editor.id, "editor");
  await addMember(admin.actor, propertyC.id, viewer.id, "viewer");

  const insertedA = await db
    .insert(items)
    .values({
      propertyId: propertyA.id,
      name: "Smoke alarm",
      currentValueCents: 10000,
      purchaseCostCents: 8000,
      warrantyExpiresOn: dateOnly(20),
      expiresOn: dateOnly(5),
      quantity: "1",
      reorderPoint: "3",
    })
    .returning({ id: items.id });
  itemAId = insertedA[0]!.id;

  await db.insert(items).values({
    propertyId: propertyB.id,
    name: "Generator",
    currentValueCents: 50000,
    purchaseCostCents: 45000,
  });

  const insertedOther = await db
    .insert(items)
    .values({
      propertyId: propertyC.id,
      name: "Cabin alarm",
      warrantyExpiresOn: dateOnly(2),
      expiresOn: dateOnly(2),
    })
    .returning({ id: items.id });
  otherPropertyItemId = insertedOther[0]!.id;

  const [plan] = await db
    .insert(maintenancePlans)
    .values({
      propertyId: propertyA.id,
      itemId: itemAId,
      name: "Test alarm",
      nextDueOn: dateOnly(10),
      isActive: true,
    })
    .returning({ id: maintenancePlans.id });

  const [project] = await db
    .insert(projects)
    .values({
      propertyId: propertyA.id,
      name: "Insulate attic",
      status: "active",
    })
    .returning({ id: projects.id });

  await db.insert(tasks).values({
    propertyId: propertyA.id,
    projectId: project!.id,
    title: "Measure eaves",
    status: "todo",
    dueDate: dateOnly(-3),
  });

  await db.insert(itemLoans).values({
    propertyId: propertyA.id,
    itemId: itemAId,
    borrowerName: "Sam",
    loanedOn: dateOnly(-10),
    dueOn: dateOnly(-2),
  });

  await db.insert(auditEvents).values({
    propertyId: propertyA.id,
    actorId: editor.id,
    action: "maintenance_plan.create",
    entityType: "maintenance_plan",
    entityId: plan!.id,
  });
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("property overview", () => {
  it("counts overview items and alerts for a single property only", async () => {
    const overview = await getOverview(editor.actor, propertyA.id);
    expect(overview.inventoryCount).toBe(1);
    expect(overview.totalsByCurrency.USD).toEqual({
      count: 1,
      currentValueCents: 10000,
      purchaseCostCents: 8000,
    });
    expect(overview.activeProjects).toBe(1);
    expect(overview.overdueTasks).toBe(1);
    expect(overview.maintenanceDue).toBe(1);
    expect(overview.warrantiesExpiring).toBe(1);
    expect(overview.expiringItems).toBe(1);
    expect(overview.lowStock).toBe(1);
    expect(overview.openLoans).toBe(1);
    expect(overview.alerts.some((alert) => alert.kind === "maintenance")).toBe(true);
    expect(overview.alerts.some((alert) => alert.kind === "loan")).toBe(true);
    expect(overview.alerts.every((alert) => alert.entityId !== otherPropertyItemId)).toBe(true);
    expect(overview.alerts.every((alert) => alert.propertyId === propertyA.id)).toBe(true);
    expect(overview.recentAudit.some((event) => event.action === "maintenance_plan.create")).toBe(
      true,
    );
  });

  it("allows viewers to read overview but blocks outsiders", async () => {
    const overview = await getOverview(viewer.actor, propertyA.id);
    expect(overview.inventoryCount).toBe(1);
    await expect(getOverview(outsider.actor, propertyA.id)).rejects.toThrow(ForbiddenError);
  });
});

describe("portfolio overview", () => {
  it("groups money per property currency and scopes to accessible properties", async () => {
    const portfolio = await getPortfolioOverview(editor.actor);
    const ids = portfolio.properties.map((property) => property.id);
    expect(ids).toContain(propertyA.id);
    expect(ids).toContain(propertyB.id);
    expect(ids).not.toContain(propertyC.id);

    const cardA = portfolio.properties.find((property) => property.id === propertyA.id);
    const cardB = portfolio.properties.find((property) => property.id === propertyB.id);
    expect(cardA?.totalsByCurrency.USD.currentValueCents).toBe(10000);
    expect(cardA?.openAlertCount).toBeGreaterThan(0);
    expect(cardB?.inventoryCount).toBe(1);
    expect(cardB?.totalsByCurrency.EUR.currentValueCents).toBe(50000);
    expect(cardB?.totalsByCurrency.USD).toBeUndefined();

    expect(portfolio.totalsByCurrency.USD.currentValueCents).toBe(10000);
    expect(portfolio.totalsByCurrency.EUR.currentValueCents).toBe(50000);
    expect(
      portfolio.alerts.every((alert) => alert.entityId !== otherPropertyItemId),
    ).toBe(true);
    expect(portfolio.alerts.some((alert) => alert.propertySlug === propertyA.slug)).toBe(true);
  });

  it("never includes properties the actor cannot access", async () => {
    const portfolio = await getPortfolioOverview(outsider.actor);
    expect(portfolio.properties).toHaveLength(0);
    expect(portfolio.alerts).toHaveLength(0);
  });
});

