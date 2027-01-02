import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { items } from "@/server/db/schema/inventory";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { auth } from "@/server/auth";
import { createCredentialUser } from "@/server/auth/users";
import { ConflictError, ValidationError } from "@/server/http/errors";
import { createProperty, addMember } from "@/server/services/properties";
import { createTokenKey } from "@/server/services/tokens";
import {
  getTemplate,
  instantiateItemFromTemplate,
  listTemplates,
} from "@/server/services/inventory/templates";
import {
  listItemMaintenanceAlerts,
  listPlans,
  updatePlan,
} from "@/server/services/inventory/maintenance";
import { GET as listTemplatesRoute } from "@/app/api/v1/templates/route";
import { GET as getTemplateRoute } from "@/app/api/v1/templates/[templateId]/route";
import { POST as instantiateRoute } from "@/app/api/v1/properties/[propertyId]/items/from-template/route";
import { GET as listItemAlertsRoute } from "@/app/api/v1/items/[itemId]/maintenance-alerts/route";

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];
let admin: Actor;
let propertyId: string;
let otherPropertyId: string;

async function seedProperty(label: string): Promise<string> {
  const id = randomUUID();
  createdPropertyIds.push(id);
  await db.insert(properties).values({
    id,
    slug: `tpl-${label}-${id.slice(0, 8)}`,
    name: `Template ${label}`,
    kind: "primary_residence",
    currency: "USD",
  });
  return id;
}

beforeAll(async () => {
  const adminId = `tpl-admin-${randomUUID()}`;
  await db.insert(user).values({
    id: adminId,
    name: "Template Admin",
    email: `${adminId}@hearth.test`,
    role: "admin",
  });
  createdUserIds.push(adminId);
  admin = { userId: adminId, isAdmin: true };
  propertyId = await seedProperty("a");
  otherPropertyId = await seedProperty("b");
});

afterAll(async () => {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(apiTokens).where(inArray(apiTokens.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  await pool.end();
});

describe("template API token scopes", () => {
  it("requires item and maintenance-plan write scopes for templates with default alerts", async () => {
    const itemOnly = (
      await createTokenKey(admin, { name: "tpl-item-only", scopes: ["write:item"] })
    ).token;
    const planOnly = (
      await createTokenKey(admin, {
        name: "tpl-plan-only",
        scopes: ["write:maintenance_plan"],
      })
    ).token;
    const itemAndPlan = (
      await createTokenKey(admin, {
        name: "tpl-item-and-plan",
        scopes: ["write:item", "write:maintenance_plan"],
      })
    ).token;

    const post = (token: string, templateId: string, name: string, metadata: unknown) =>
      instantiateRoute(
        new Request(`http://localhost:3000/api/v1/properties/${propertyId}/items/from-template`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ templateId, name, metadata }),
        }),
        { params: Promise.resolve({ propertyId }) },
      );

    const countItems = async () =>
      (await db.select({ id: items.id }).from(items).where(eq(items.propertyId, propertyId)))
        .length;

    const carMetadata = {
      make: "Toyota",
      model: "Corolla",
      year: 2021,
      fuel_type: "gasoline",
    };
    const before = await countItems();
    const missingPlan = await post(itemOnly, "car", "Item-only car", carMetadata);
    expect(missingPlan.status).toBe(403);
    const missingPlanBody = (await missingPlan.json()) as {
      error: { code: string; required_scopes?: string[]; missing_scopes?: string[] };
    };
    expect(missingPlanBody.error.code).toBe("insufficient_scope");
    expect(missingPlanBody.error.required_scopes).toEqual(
      expect.arrayContaining(["write:item", "write:maintenance_plan"]),
    );
    expect(missingPlanBody.error.missing_scopes).toEqual(["write:maintenance_plan"]);
    expect(await countItems()).toBe(before);

    const missingItem = await post(planOnly, "car", "Plan-only car", carMetadata);
    expect(missingItem.status).toBe(403);
    const missingItemBody = (await missingItem.json()) as {
      error: { code: string; missing_scopes?: string[] };
    };
    expect(missingItemBody.error.code).toBe("insufficient_scope");
    expect(missingItemBody.error.missing_scopes).toEqual(["write:item"]);

    const created = await post(itemAndPlan, "car", "Scoped car", carMetadata);
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { item: { id: string } };
    const alerts = await listItemMaintenanceAlerts(admin, createdBody.item.id);
    expect(alerts).toHaveLength(3);

    const computer = await post(itemOnly, "computer", "Scoped laptop", {
      cpu: "M3",
      ram_gb: 16,
      storage_gb: 512,
      os: "macOS",
    });
    expect(computer.status).toBe(201);
    const computerBody = (await computer.json()) as { item: { id: string } };
    expect(await listItemMaintenanceAlerts(admin, computerBody.item.id)).toEqual([]);
  });
});

describe("template catalog", () => {
  it("lists the built-in Car, Computer, and Appliance templates", () => {
    const templates = listTemplates();
    expect(templates.map((template) => template.id).sort()).toEqual([
      "appliance",
      "car",
      "computer",
    ]);
    expect(getTemplate("car").fields.some((field) => field.key === "vin")).toBe(true);
  });

  it("ships default maintenance rules on the car and appliance templates", () => {
    const carRules = getTemplate("car").maintenanceRules;
    expect(carRules.map((rule) => rule.name).sort()).toEqual([
      "Change oil",
      "Change tires",
      "Windshield wiper replacement",
    ]);
    expect(carRules.find((rule) => rule.name === "Change oil")).toMatchObject({
      triggerType: "mileage",
      intervalValue: 5000,
      intervalUnit: "miles",
    });
    expect(
      carRules.find((rule) => rule.name === "Windshield wiper replacement"),
    ).toMatchObject({
      triggerType: "time",
      intervalValue: 12,
      intervalUnit: "months",
    });

    const applianceRules = getTemplate("appliance").maintenanceRules;
    expect(applianceRules.map((rule) => rule.name)).toEqual(["Change filter"]);
    expect(applianceRules[0]).toMatchObject({
      triggerType: "time",
      intervalValue: 6,
      intervalUnit: "months",
    });
  });
});

describe("template maintenance alert inheritance", () => {
  it("creates the default car alerts automatically and links them to the item", async () => {
    const car = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "car",
      name: "Inherited alerts car",
      metadata: { make: "Toyota", model: "Corolla", year: 2021, fuel_type: "gasoline" },
    });

    const alerts = await listPlans(admin, propertyId, "all", car.id);
    expect(alerts).toHaveLength(3);
    expect(alerts.map((alert) => alert.name).sort()).toEqual([
      "Change oil",
      "Change tires",
      "Windshield wiper replacement",
    ]);
    for (const alert of alerts) {
      expect(alert.itemId).toBe(car.id);
      expect(alert.isActive).toBe(true);
    }
    expect(alerts.find((alert) => alert.name === "Change oil")).toMatchObject({
      triggerType: "mileage",
      intervalValue: 5000,
      intervalUnit: "miles",
    });
    expect(
      alerts.find((alert) => alert.name === "Windshield wiper replacement"),
    ).toMatchObject({
      triggerType: "time",
      intervalValue: 12,
      intervalUnit: "months",
    });
    expect(alerts.find((alert) => alert.name === "Windshield wiper replacement")?.nextDueOn).toBeTruthy();

    const viaItemLookup = await listItemMaintenanceAlerts(admin, car.id);
    expect(viaItemLookup.map((alert) => alert.id).sort()).toEqual(
      alerts.map((alert) => alert.id).sort(),
    );
  });

  it("creates the default appliance alert automatically", async () => {
    const appliance = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "appliance",
      name: "Inherited filter appliance",
      metadata: { appliance_category: "hvac", model_number: "AC-900" },
    });

    const alerts = await listItemMaintenanceAlerts(admin, appliance.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      itemId: appliance.id,
      name: "Change filter",
      triggerType: "time",
      intervalValue: 6,
      intervalUnit: "months",
      isActive: true,
    });
  });

  it("creates no maintenance alerts for templates without default rules", async () => {
    const computer = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "computer",
      name: "Quiet laptop",
      metadata: { cpu: "M3", ram_gb: 16, storage_gb: 512, os: "macOS" },
    });
    expect(await listItemMaintenanceAlerts(admin, computer.id)).toEqual([]);
  });

  it("keeps template defaults intact when a user edits or disables an item's alert", async () => {
    const templateRulesBefore = structuredClone(getTemplate("car").maintenanceRules);
    const car = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "car",
      name: "Overridden car",
      metadata: { make: "Honda", model: "Civic", year: 2020, fuel_type: "gasoline" },
    });
    const [alert] = await listItemMaintenanceAlerts(admin, car.id);
    expect(alert).toBeTruthy();

    const edited = await updatePlan(admin, alert!.id, {
      name: "My customized oil change",
      intervalValue: 3000,
      intervalUnit: "miles",
      triggerType: "mileage",
      isActive: false,
    });
    expect(edited).toMatchObject({
      name: "My customized oil change",
      intervalValue: 3000,
      intervalUnit: "miles",
      triggerType: "mileage",
      isActive: false,
    });

    expect(getTemplate("car").maintenanceRules).toEqual(templateRulesBefore);

    const nextCar = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "car",
      name: "Fresh defaults car",
      metadata: { make: "Ford", model: "Focus", year: 2019, fuel_type: "diesel" },
    });
    const nextAlerts = await listItemMaintenanceAlerts(admin, nextCar.id);
    expect(nextAlerts.map((row) => row.name).sort()).toEqual([
      "Change oil",
      "Change tires",
      "Windshield wiper replacement",
    ]);
    expect(nextAlerts.every((row) => row.isActive)).toBe(true);
    expect(nextAlerts.find((row) => row.name === "Change oil")).toMatchObject({
      intervalValue: 5000,
      intervalUnit: "miles",
    });
  });
});

describe("car template instantiation", () => {
  it("creates a car with validated metadata in the unified items table", async () => {
    const item = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "car",
      name: "Family sedan",
      metadata: {
        make: "Toyota",
        model: "Corolla",
        year: 2021,
        vin: "1HGCM82633A004352",
        license_plate: "AB-1234",
        mileage: 42000,
        fuel_type: "gasoline",
      },
    });
    expect(item.type).toBe("car");
    expect(item.itemCode).toMatch(/^ITM-\d{6,}$/);
    expect(item.metadata).toMatchObject({
      make: "Toyota",
      model: "Corolla",
      year: 2021,
      fuel_type: "gasoline",
    });
  });

  it("rejects a car missing required fields, unknown fields, and invalid values", async () => {
    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "car",
        name: "Incomplete car",
        metadata: { make: "Toyota", model: "Corolla", fuel_type: "gasoline" },
      }),
    ).rejects.toMatchObject({
      issues: expect.objectContaining({ year: expect.any(Array) }),
    });

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "car",
        name: "Unknown field car",
        metadata: {
          make: "Toyota",
          model: "Corolla",
          year: 2020,
          fuel_type: "gasoline",
          color: "red",
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "car",
        name: "Bad fuel car",
        metadata: {
          make: "Toyota",
          model: "Corolla",
          year: 2020,
          fuel_type: "steam",
        },
      }),
    ).rejects.toMatchObject({ issues: expect.objectContaining({ fuel_type: expect.any(Array) }) });

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "car",
        name: "Bad vin car",
        metadata: {
          make: "Toyota",
          model: "Corolla",
          year: 2020,
          fuel_type: "gasoline",
          vin: "SHORTVIN",
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("computer template instantiation", () => {
  it("creates a computer with validated metadata", async () => {
    const item = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "computer",
      name: "Studio laptop",
      metadata: {
        cpu: "Ryzen 9 7940HS",
        ram_gb: 64,
        storage_gb: 2048,
        os: "Linux",
        serial_number: "SN-0001",
      },
    });
    expect(item.type).toBe("computer");
    expect(item.metadata).toMatchObject({ cpu: "Ryzen 9 7940HS", ram_gb: 64, os: "Linux" });
  });

  it("rejects a computer missing required fields, unknown fields, and invalid values", async () => {
    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "computer",
        name: "No cpu",
        metadata: { ram_gb: 16, storage_gb: 512, os: "Linux" },
      }),
    ).rejects.toMatchObject({ issues: expect.objectContaining({ cpu: expect.any(Array) }) });

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "computer",
        name: "Unknown key",
        metadata: { cpu: "M3", ram_gb: 16, storage_gb: 512, os: "macOS", gpu: "M3 GPU" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "computer",
        name: "Bad ram",
        metadata: { cpu: "M3", ram_gb: "sixteen", storage_gb: 512, os: "macOS" },
      }),
    ).rejects.toMatchObject({ issues: expect.objectContaining({ ram_gb: expect.any(Array) }) });
  });
});

describe("appliance template instantiation", () => {
  it("creates an appliance with validated metadata", async () => {
    const item = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "appliance",
      name: "Dishwasher",
      metadata: {
        appliance_category: "kitchen",
        model_number: "DW-500",
        warranty_expiry: "2027-06-30",
      },
    });
    expect(item.type).toBe("appliance");
    expect(item.metadata).toMatchObject({
      appliance_category: "kitchen",
      model_number: "DW-500",
      warranty_expiry: "2027-06-30",
    });
  });

  it("rejects an appliance missing required fields, unknown fields, and invalid values", async () => {
    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "appliance",
        name: "No model",
        metadata: { appliance_category: "kitchen" },
      }),
    ).rejects.toMatchObject({ issues: expect.objectContaining({ model_number: expect.any(Array) }) });

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "appliance",
        name: "Unknown key",
        metadata: { appliance_category: "kitchen", model_number: "DW-1", wattage: 1200 },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "appliance",
        name: "Bad category",
        metadata: { appliance_category: "garage", model_number: "DW-1" },
      }),
    ).rejects.toMatchObject({
      issues: expect.objectContaining({ appliance_category: expect.any(Array) }),
    });

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "appliance",
        name: "Bad warranty date",
        metadata: {
          appliance_category: "kitchen",
          model_number: "DW-1",
          warranty_expiry: "2026-13-40",
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("unified item_code uniqueness across templates", () => {
  it("rejects the same item_code on items created from different templates", async () => {
    const code = `SHARED-${randomUUID().slice(0, 8)}`.toUpperCase();
    const car = await instantiateItemFromTemplate(admin, otherPropertyId, {
      templateId: "car",
      name: "Coded car",
      itemCode: code,
      metadata: { make: "Honda", model: "Civic", year: 2019, fuel_type: "gasoline" },
    });
    expect(car.itemCode).toBe(code);

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "appliance",
        name: "Coded appliance",
        itemCode: code.toLowerCase(),
        metadata: { appliance_category: "laundry", model_number: "WM-9" },
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("auto-generates distinct item codes for different templates", async () => {
    const car = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "car",
      name: "Auto car",
      metadata: { make: "Ford", model: "Focus", year: 2018, fuel_type: "diesel" },
    });
    const computer = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "computer",
      name: "Auto computer",
      metadata: { cpu: "i5", ram_gb: 8, storage_gb: 256, os: "Windows" },
    });
    expect(car.itemCode).not.toBe(computer.itemCode);
  });
});

describe("template API routes", () => {
  it("lists templates, serves a template, and instantiates with validation", async () => {
    const email = `tpl-route-${randomUUID()}@hearth.test`;
    const routeUser = await createCredentialUser({
      email,
      name: "Template Route User",
      password: "template-route-password",
    });
    createdUserIds.push(routeUser.id);
    const property = await createProperty(admin, {
      name: `Template API ${randomUUID().slice(0, 6)}`,
      kind: "primary_residence",
    });
    createdPropertyIds.push(property.id);
    await addMember(admin, property.id, routeUser.id, "editor");

    const signIn = await auth.api.signInEmail({
      body: { email, password: "template-route-password" },
      returnHeaders: true,
    });
    const cookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";

    const unauth = await listTemplatesRoute(
      new Request("http://localhost:3000/api/v1/templates"),
    );
    expect(unauth.status).toBe(401);

    const listed = await listTemplatesRoute(
      new Request("http://localhost:3000/api/v1/templates", { headers: { cookie } }),
    );
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as { templates: { id: string }[] };
    expect(listedBody.templates.map((template) => template.id).sort()).toEqual([
      "appliance",
      "car",
      "computer",
    ]);

    const detail = await getTemplateRoute(
      new Request("http://localhost:3000/api/v1/templates/car", { headers: { cookie } }),
      { params: Promise.resolve({ templateId: "car" }) },
    );
    expect(detail.status).toBe(200);
    const detailBody = (await detail.json()) as {
      template: { id: string };
      commonFields: string[];
    };
    expect(detailBody.template.id).toBe("car");
    expect(detailBody.commonFields).toContain("item_code");

    const created = await instantiateRoute(
      new Request(`http://localhost:3000/api/v1/properties/${property.id}/items/from-template`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          templateId: "car",
          name: "Route instantiated car",
          metadata: { make: "Mazda", model: "3", year: 2022, fuel_type: "gasoline" },
        }),
      }),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as {
      item: { id: string; type: string; metadata: Record<string, unknown> };
    };
    expect(createdBody.item.type).toBe("car");
    expect(createdBody.item.metadata).toMatchObject({ make: "Mazda" });

    const alertsResponse = await listItemAlertsRoute(
      new Request(
        `http://localhost:3000/api/v1/items/${createdBody.item.id}/maintenance-alerts`,
        { headers: { cookie } },
      ),
      { params: Promise.resolve({ itemId: createdBody.item.id }) },
    );
    expect(alertsResponse.status).toBe(200);
    const alertsBody = (await alertsResponse.json()) as {
      alerts: { itemId: string; name: string }[];
    };
    expect(alertsBody.alerts).toHaveLength(3);
    expect(alertsBody.alerts.map((alert) => alert.name).sort()).toEqual([
      "Change oil",
      "Change tires",
      "Windshield wiper replacement",
    ]);
    expect(alertsBody.alerts.every((alert) => alert.itemId === createdBody.item.id)).toBe(true);

    const unauthAlerts = await listItemAlertsRoute(
      new Request(
        `http://localhost:3000/api/v1/items/${createdBody.item.id}/maintenance-alerts`,
      ),
      { params: Promise.resolve({ itemId: createdBody.item.id }) },
    );
    expect(unauthAlerts.status).toBe(401);

    const invalid = await instantiateRoute(
      new Request(`http://localhost:3000/api/v1/properties/${property.id}/items/from-template`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          templateId: "car",
          name: "Invalid car",
          metadata: { make: "Mazda", model: "3", fuel_type: "gasoline" },
        }),
      }),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(invalid.status).toBe(400);
    const invalidBody = (await invalid.json()) as {
      error: { code: string; issues?: Record<string, string[]> };
    };
    expect(invalidBody.error.code).toBe("validation_error");
    expect(invalidBody.error.issues?.year).toBeDefined();
  });
});
