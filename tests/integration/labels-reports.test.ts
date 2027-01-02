import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { attachments } from "@/server/db/schema/attachments";
import { items } from "@/server/db/schema/inventory";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createTokenKey } from "@/server/services/tokens";
import { createItem } from "@/server/services/inventory/items";
import { ensureAssetTag, getItemLabel } from "@/server/services/inventory/labels";
import { getInsuranceReport } from "@/server/services/inventory/reports";
import { createCategory } from "@/server/services/inventory/categories";
import { GET as labelRoute, POST as generateLabelRoute } from "@/app/api/v1/items/[itemId]/label/route";
import { GET as insuranceReportRoute } from "@/app/api/v1/properties/[propertyId]/reports/insurance/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t13-${label}-${randomUUID()}`;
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

let admin: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Labels A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Labels B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

async function addDocument(
  propertyId: string,
  itemId: string,
  kind: "photo" | "receipt",
): Promise<void> {
  await db.insert(attachments).values({
    propertyId,
    entityType: "item",
    entityId: itemId,
    kind,
    filename: `${kind}-${randomUUID().slice(0, 6)}`,
    mimeType: "image/png",
    sizeBytes: 128,
    storageKey: `test/${propertyId}/${randomUUID()}`,
  });
}

describe("asset tags and QR labels", () => {
  it("assigns unique asset tags and builds the item deep link", async () => {
    const first = await createItem(editor.actor, propertyA.id, {
      name: "Camera",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const second = await createItem(editor.actor, propertyA.id, {
      name: "Camera lens",
      condition: "good",
      status: "owned",
      quantity: 1,
    });

    // Simulate an item that predates automatic tagging.
    await db.update(items).set({ assetTag: null }).where(eq(items.id, first.id));

    const tag = await ensureAssetTag(propertyA.id, first.id);
    expect(tag).toMatch(/^H-\d{6}$/);
    expect(await ensureAssetTag(propertyA.id, first.id)).toBe(tag);

    const secondTag = await ensureAssetTag(propertyA.id, second.id);
    expect(secondTag).toMatch(/^H-\d{6}$/);
    expect(secondTag).not.toBe(tag);

    const label = await getItemLabel(editor.actor, first.id);
    expect(label.itemId).toBe(first.id);
    expect(label.assetTag).toBe(tag);
    expect(label.url).toContain(`/p/${propertyA.slug}/inventory/items/${first.id}`);
    expect(label.qrDataUrl).toMatch(/^data:image\/png;base64,/);

    const audits = await db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, propertyA.id));
    expect(audits.some((event) => event.action === "item.label.generate")).toBe(true);
  });

  it("scopes labels to property access and rejects other properties", async () => {
    const item = await createItem(editor.actor, propertyA.id, {
      name: "Trail camera",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const foreignItem = await createItem(admin.actor, propertyB.id, {
      name: "Boat motor",
      condition: "good",
      status: "owned",
      quantity: 1,
    });

    expect((await getItemLabel(viewer.actor, item.id)).assetTag).toMatch(/^H-\d{6}$/);
    await expect(getItemLabel(outsider.actor, item.id)).rejects.toThrow(NotFoundError);
    await expect(ensureAssetTag(propertyA.id, foreignItem.id)).rejects.toThrow();
  });
});

describe("insurance and valuation report", () => {
  it("groups currency totals and finds missing documents", async () => {
    const category = await createCategory(editor.actor, propertyA.id, {
      name: `Valuables ${randomUUID().slice(0, 6)}`,
    });
    const camera = await createItem(editor.actor, propertyA.id, {
      name: "Field camera",
      condition: "good",
      status: "owned",
      quantity: 1,
      categoryId: category.id,
      purchaseCostCents: 120000,
      currentValueCents: 90000,
      replacementCostCents: 150000,
      insuredValueCents: 100000,
    });
    const lens = await createItem(editor.actor, propertyA.id, {
      name: "Prime lens",
      condition: "good",
      status: "owned",
      quantity: 1,
      categoryId: category.id,
      purchaseCostCents: 80000,
      currentValueCents: 65000,
    });
    const serviceKit = await createItem(editor.actor, propertyA.id, {
      name: "Sensor cleaning kit",
      condition: "fair",
      status: "owned",
      quantity: 1,
      categoryId: category.id,
      purchaseCostCents: 5000,
      currentValueCents: 2000,
    });
    await addDocument(propertyA.id, serviceKit.id, "photo");
    await addDocument(propertyA.id, serviceKit.id, "receipt");

    const report = await getInsuranceReport(editor.actor, propertyA.id, {
      categoryId: category.id,
    });
    expect(report.totalsByCurrency.USD).toEqual({
      count: 3,
      purchaseCostCents: 205000,
      currentValueCents: 157000,
      replacementCostCents: 150000,
      insuredValueCents: 100000,
    });
    expect(report.missingPhotoCount).toBe(2);
    expect(report.missingReceiptCount).toBe(2);
    expect(report.groups).toHaveLength(1);
    expect(report.groups[0]?.items).toHaveLength(3);

    const missing = await getInsuranceReport(editor.actor, propertyA.id, {
      categoryId: category.id,
      missingDocuments: true,
    });
    expect(missing.missingReceiptCount).toBe(2);
    expect(missing.groups[0]?.items.map((row) => row.id).sort()).toEqual(
      [camera.id, lens.id].sort(),
    );

    const withDocs = await getInsuranceReport(editor.actor, propertyA.id, {
      categoryId: category.id,
      missingDocuments: true,
      status: "owned",
    });
    expect(withDocs.totalsByCurrency.USD.count).toBe(2);

    // Viewer can read the report; outsiders cannot.
    const viewerReport = await getInsuranceReport(viewer.actor, propertyA.id, {
      categoryId: category.id,
    });
    expect(viewerReport.totalsByCurrency.USD.count).toBe(3);
    await expect(
      getInsuranceReport(outsider.actor, propertyA.id, {}),
    ).rejects.toThrow(NotFoundError);
  });

  it("groups by category and location without losing unassigned items", async () => {
    const category = await createCategory(editor.actor, propertyA.id, {
      name: `Camera body ${randomUUID().slice(0, 6)}`,
    });
    await createItem(editor.actor, propertyA.id, {
      name: "Rangefinder",
      condition: "good",
      status: "owned",
      quantity: 1,
      categoryId: category.id,
      currentValueCents: 40000,
    });

    const byCategory = await getInsuranceReport(editor.actor, propertyA.id, {
      categoryId: category.id,
      groupBy: "category",
    });
    expect(byCategory.groups).toEqual([
      expect.objectContaining({ key: category.name, items: expect.any(Array) }),
    ]);

    const byLocation = await getInsuranceReport(editor.actor, propertyA.id, {
      categoryId: category.id,
      groupBy: "location",
    });
    expect(byLocation.groups[0]?.key).toBe("Unassigned");
  });
});

describe("label and report HTTP routes", () => {
  it("authenticates label routes and returns deep-link QR data", async () => {
    const item = await createItem(editor.actor, propertyA.id, {
      name: "Document scanner",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const key = await createTokenKey(editor.actor, {
      name: "labels-key",
      scopes: ["read"],
      propertyId: propertyA.id,
    });

    const anonymous = await labelRoute(
      new Request(`http://localhost/api/v1/items/${item.id}/label`),
      { params: Promise.resolve({ itemId: item.id }) },
    );
    expect(anonymous.status).toBe(401);

    const labelResponse = await generateLabelRoute(
      new Request(`http://localhost/api/v1/items/${item.id}/label`, {
        method: "POST",
        headers: { authorization: `Bearer ${key.token}` },
      }),
      { params: Promise.resolve({ itemId: item.id }) },
    );
    expect(labelResponse.status).toBe(200);
    const body = (await labelResponse.json()) as {
      label: { assetTag: string; url: string; qrDataUrl: string };
    };
    expect(body.label.assetTag).toMatch(/^H-\d{6}$/);
    expect(body.label.url).toContain(`/p/${propertyA.slug}/inventory/items/${item.id}`);
    expect(body.label.qrDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it("serves JSON and CSV exports and audits the export", async () => {
    const item = await createItem(editor.actor, propertyA.id, {
      name: "Studio strobe",
      condition: "good",
      status: "owned",
      quantity: 1,
      purchaseCostCents: 45000,
      currentValueCents: 35000,
      replacementCostCents: 55000,
      insuredValueCents: 40000,
    });
    const key = await createTokenKey(editor.actor, {
      name: "reports-key",
      scopes: ["read"],
      propertyId: propertyA.id,
    });

    const anonymous = await insuranceReportRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/reports/insurance`),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(anonymous.status).toBe(401);

    const jsonResponse = await insuranceReportRoute(
      new Request(
        `http://localhost/api/v1/properties/${propertyA.id}/reports/insurance?missingDocuments=true`,
        { headers: { authorization: `Bearer ${key.token}` } },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(jsonResponse.status).toBe(200);
    const report = (await jsonResponse.json()) as {
      report: {
        totalsByCurrency: Record<string, { count: number; currentValueCents: number }>;
        missingReceiptCount: number;
      };
    };
    expect(report.report.missingReceiptCount).toBeGreaterThan(0);
    expect(report.report.totalsByCurrency.USD.currentValueCents).toBeGreaterThan(0);

    const csvResponse = await insuranceReportRoute(
      new Request(
        `http://localhost/api/v1/properties/${propertyA.id}/reports/insurance?format=csv&missingDocuments=true`,
        { headers: { authorization: `Bearer ${key.token}` } },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(csvResponse.status).toBe(200);
    expect(csvResponse.headers.get("content-type")).toContain("text/csv");
    const csv = await csvResponse.text();
    expect(csv.split("\n")[0]).toContain("asset_tag,name");
    expect(csv).toContain("Studio strobe");

    const bad = await insuranceReportRoute(
      new Request(
        `http://localhost/api/v1/properties/${propertyA.id}/reports/insurance?status=bogus`,
        { headers: { authorization: `Bearer ${key.token}` } },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(bad.status).toBe(400);

    const audits = await db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, propertyA.id));
    expect(audits.some((event) => event.action === "report.insurance.export")).toBe(true);

    // Cleanup the created item rows is handled by property cascade.
    void item;
  });
});
