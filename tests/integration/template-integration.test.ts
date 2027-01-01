import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import { items } from "@/server/db/schema/inventory";
import type { Actor } from "@/server/auth/types";
import { auth } from "@/server/auth";
import { createCredentialUser } from "@/server/auth/users";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty } from "@/server/services/properties";
import {
  archiveFieldDefinition,
  createFieldDefinition,
  getEffectiveFieldSet,
} from "@/server/services/inventory/fieldDefinitions";
import { getItem, listItems } from "@/server/services/inventory/items";
import { listItemMaintenanceAlerts } from "@/server/services/inventory/maintenance";
import {
  deleteTemplate,
  getTemplate,
  instantiateItemFromTemplate,
  registerTemplate,
  updateTemplate,
  type ItemTemplate,
} from "@/server/services/inventory/templates";
import { POST as createFieldRoute } from "@/app/api/v1/properties/[propertyId]/field-definitions/route";
import { POST as instantiateRoute } from "@/app/api/v1/properties/[propertyId]/items/from-template/route";
import { GET as listItemAlertsRoute } from "@/app/api/v1/items/[itemId]/maintenance-alerts/route";

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];
let admin: Actor;
let editor: Actor;
let editorEmail: string;
const editorPassword = "template-integration-password";
let propertyId: string;
let registeredTemplateId: string | null = null;

function readCookie(headers: Headers): string {
  return headers.get("set-cookie")?.split(";")[0] ?? "";
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.update(properties).set({ createdBy: null }).where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdUserIds.length = 0;
  createdPropertyIds.length = 0;
}

beforeAll(async () => {
  await cleanup();

  const adminId = `tpl-int-admin-${randomUUID()}`;
  await db.insert(user).values({
    id: adminId,
    name: "Template Integration Admin",
    email: `${adminId}@hearth.test`,
    role: "admin",
  });
  createdUserIds.push(adminId);
  admin = { userId: adminId, isAdmin: true };

  editorEmail = `tpl-int-editor-${randomUUID()}@hearth.test`;
  const editorUser = await createCredentialUser({
    email: editorEmail,
    name: "Template Integration Editor",
    password: editorPassword,
  });
  createdUserIds.push(editorUser.id);
  editor = { userId: editorUser.id, isAdmin: false };

  const property = await createProperty(admin, {
    name: `Template Integration ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyId = property.id;
  createdPropertyIds.push(propertyId);
  await addMember(admin, propertyId, editor.userId, "editor");
});

afterAll(async () => {
  if (registeredTemplateId) {
    try {
      deleteTemplate(registeredTemplateId);
    } catch {
      // Already deleted by the test.
    }
  }
  await cleanup();
  await pool.end();
});

describe("end-to-end template integration", () => {
  it("creates Car and Appliance items in the unified namespace with default alerts", async () => {
    const car = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "car",
      name: "Integration sedan",
      metadata: {
        make: "Toyota",
        model: "Camry",
        year: 2022,
        vin: "4T1BF1FK5CU123456",
        fuel_type: "gasoline",
      },
    });
    expect(car.type).toBe("car");
    expect(car.itemCode).toMatch(/^ITM-\d{6,}$/);

    const carAlerts = await listItemMaintenanceAlerts(admin, car.id);
    expect(carAlerts.map((alert) => alert.name).sort()).toEqual([
      "Change oil",
      "Change tires",
      "Windshield wiper replacement",
    ]);
    for (const alert of carAlerts) {
      expect(alert.itemId).toBe(car.id);
      expect(alert.isActive).toBe(true);
    }

    const appliance = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "appliance",
      name: "Integration furnace",
      metadata: { appliance_category: "hvac", model_number: "FUR-900" },
    });
    expect(appliance.type).toBe("appliance");
    expect(appliance.itemCode).not.toBe(car.itemCode);

    const applianceAlerts = await listItemMaintenanceAlerts(admin, appliance.id);
    expect(applianceAlerts).toHaveLength(1);
    expect(applianceAlerts[0]).toMatchObject({
      itemId: appliance.id,
      name: "Change filter",
      triggerType: "time",
      intervalValue: 6,
      intervalUnit: "months",
      isActive: true,
    });

    const unifiedRows = await db.select().from(items).where(inArray(items.id, [car.id, appliance.id]));
    expect(unifiedRows).toHaveLength(2);
    expect(unifiedRows.map((row) => row.itemCode).sort()).toEqual(
      [car.itemCode, appliance.itemCode].sort(),
    );
  });

  it("lets a template-scoped custom field be added and used when instantiating a car", async () => {
    const engineField = await createFieldDefinition(admin, propertyId, {
      key: "engine_code",
      label: "Engine code",
      type: "text",
      scope: "car",
      required: true,
      validationRules: {
        minLength: 3,
        maxLength: 20,
        pattern: "^[A-Z0-9-]+$",
        patternMessage: "Use uppercase letters, digits, or dashes.",
      },
    });

    expect(engineField.scope).toBe("car");
    const carFields = await getEffectiveFieldSet(admin, propertyId, "car");
    expect(carFields.fields.find((field) => field.key === "engine_code")).toMatchObject({
      source: "custom",
      scope: "car",
      required: true,
    });
    const computerFields = await getEffectiveFieldSet(admin, propertyId, "computer");
    expect(computerFields.fields.some((field) => field.key === "engine_code")).toBe(false);

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "car",
        name: "Missing custom field",
        metadata: { make: "Ford", model: "Escape", year: 2021, fuel_type: "hybrid" },
      }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/Engine code is required/i) });

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "car",
        name: "Invalid custom field",
        metadata: { make: "Ford", model: "Escape", year: 2021, fuel_type: "hybrid" },
        customFields: { engine_code: "bad!" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const car = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "car",
      name: "Custom field car",
      metadata: { make: "Ford", model: "Escape", year: 2021, fuel_type: "hybrid" },
      customFields: { engine_code: "ENG-777" },
    });
    expect(car.customFields).toEqual({ engine_code: "ENG-777" });
    expect(car.metadata).toMatchObject({ make: "Ford", model: "Escape", year: 2021 });

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "appliance",
        name: "Wrong scope custom field",
        metadata: { appliance_category: "kitchen", model_number: "DW-1" },
        customFields: { engine_code: "ENG-888" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a duplicate item_code across different item types", async () => {
    const code = `SHARED-${randomUUID().slice(0, 8)}`.toUpperCase();

    const car = await instantiateItemFromTemplate(admin, propertyId, {
      templateId: "car",
      name: "First code owner",
      itemCode: code,
      metadata: { make: "Subaru", model: "Outback", year: 2020, fuel_type: "gasoline" },
      customFields: { engine_code: "ENG-100" },
    });
    expect(car.itemCode).toBe(code);

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "appliance",
        name: "Second code owner",
        itemCode: code.toLowerCase(),
        metadata: { appliance_category: "laundry", model_number: "WM-500" },
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    const matches = await db.select({ id: items.id }).from(items).where(eq(items.itemCode, code));
    expect(matches).toHaveLength(1);
  });

  it("rejects invalid metadata during template instantiation", async () => {
    const before = await listItems(admin, propertyId, { limit: 200 });

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "car",
        name: "Missing year",
        metadata: { make: "Toyota", model: "Corolla", fuel_type: "gasoline" },
        customFields: { engine_code: "ENG-200" },
      }),
    ).rejects.toMatchObject({ issues: expect.objectContaining({ year: expect.any(Array) }) });

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "car",
        name: "Unknown metadata key",
        metadata: {
          make: "Toyota",
          model: "Corolla",
          year: 2020,
          fuel_type: "gasoline",
          item_code: "SMUGGLED-CODE",
        },
        customFields: { engine_code: "ENG-201" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "car",
        name: "Wrong template type",
        type: "appliance",
        metadata: { make: "Toyota", model: "Corolla", year: 2020, fuel_type: "gasoline" },
        customFields: { engine_code: "ENG-202" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId: "appliance",
        name: "Bad appliance metadata",
        metadata: {
          appliance_category: "garage",
          model_number: "DW-1",
          warranty_expiry: "2026-13-40",
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const after = await listItems(admin, propertyId, { limit: 200 });
    expect(after.total).toBe(before.total);
  });

  it("keeps existing items and alerts intact when a template is edited or deleted", async () => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const templateId = `widget_${suffix}`;
    const typeKey = `widget_${suffix}`;
    const ruleName = "Check wiring";
    registeredTemplateId = templateId;

    const template: ItemTemplate = {
      id: templateId,
      name: `Widget ${suffix}`,
      typeKey,
      description: "Test widget for template lifecycle checks",
      fields: [
        {
          key: "voltage",
          label: "Voltage",
          dataType: "number",
          required: true,
          validation: { integer: true, min: 0 },
        },
      ],
      maintenanceRules: [
        {
          key: "check_wiring",
          name: ruleName,
          description: "Inspect wiring for wear.",
          triggerType: "time",
          intervalValue: 6,
          intervalUnit: "months",
        },
      ],
    };
    registerTemplate(template);

    const installField = await createFieldDefinition(admin, propertyId, {
      key: "install_notes",
      label: "Install notes",
      type: "text",
      scope: typeKey,
    });

    const item = await instantiateItemFromTemplate(admin, propertyId, {
      templateId,
      name: "Existing widget",
      itemCode: `WIDGET-${suffix.toUpperCase()}`,
      metadata: { voltage: 120 },
      customFields: { install_notes: "Mounted in utility room" },
    });
    const alerts = await listItemMaintenanceAlerts(admin, item.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      name: ruleName,
      intervalValue: 6,
      intervalUnit: "months",
      isActive: true,
    });
    const alertId = alerts[0]!.id;

    updateTemplate(templateId, {
      name: `Widget ${suffix} v2`,
      description: "Edited widget definition",
      fields: [
        {
          key: "voltage",
          label: "Voltage",
          dataType: "number",
          required: true,
          validation: { integer: true, min: 0, max: 600 },
        },
        {
          key: "phase",
          label: "Phase",
          dataType: "number",
          required: true,
          validation: { integer: true, min: 1, max: 3 },
        },
      ],
      maintenanceRules: [
        {
          key: "check_wiring",
          name: "Inspect wiring",
          description: "Inspect wiring every quarter.",
          triggerType: "time",
          intervalValue: 3,
          intervalUnit: "months",
        },
      ],
    });

    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId,
        name: "Missing new required field",
        metadata: { voltage: 240 },
        customFields: { install_notes: "Should fail" },
      }),
    ).rejects.toMatchObject({ issues: expect.objectContaining({ phase: expect.any(Array) }) });

    const secondItem = await instantiateItemFromTemplate(admin, propertyId, {
      templateId,
      name: "Newer widget",
      metadata: { voltage: 240, phase: 2 },
      customFields: { install_notes: "Added after edit" },
    });
    const secondAlerts = await listItemMaintenanceAlerts(admin, secondItem.id);
    expect(secondAlerts).toHaveLength(1);
    expect(secondAlerts[0]).toMatchObject({
      name: "Inspect wiring",
      intervalValue: 3,
      intervalUnit: "months",
    });

    const existingAfterEdit = await getItem(admin, item.id);
    expect(existingAfterEdit).toMatchObject({
      itemCode: item.itemCode,
      type: typeKey,
      metadata: { voltage: 120 },
      customFields: { install_notes: "Mounted in utility room" },
    });
    const existingAlertsAfterEdit = await listItemMaintenanceAlerts(admin, item.id);
    expect(existingAlertsAfterEdit).toHaveLength(1);
    expect(existingAlertsAfterEdit[0]).toMatchObject({
      id: alertId,
      name: ruleName,
      intervalValue: 6,
      intervalUnit: "months",
      isActive: true,
    });

    deleteTemplate(templateId);
    registeredTemplateId = null;
    expect(() => getTemplate(templateId)).toThrow(NotFoundError);
    await expect(
      instantiateItemFromTemplate(admin, propertyId, {
        templateId,
        name: "Orphan attempt",
        metadata: { voltage: 120, phase: 1 },
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const existingAfterDelete = await getItem(admin, item.id);
    expect(existingAfterDelete).toMatchObject({
      itemCode: item.itemCode,
      type: typeKey,
      metadata: { voltage: 120 },
      customFields: { install_notes: "Mounted in utility room" },
    });
    const existingAlertsAfterDelete = await listItemMaintenanceAlerts(admin, item.id);
    expect(existingAlertsAfterDelete.map((alert) => alert.id)).toEqual([alertId]);

    await archiveFieldDefinition(admin, installField.id);
    const existingAfterFieldDelete = await getItem(admin, item.id);
    expect(existingAfterFieldDelete.customFields).toEqual({
      install_notes: "Mounted in utility room",
    });
    expect(await listItemMaintenanceAlerts(admin, item.id)).toHaveLength(1);
  });

  it("wires the custom-field and from-template API routes end to end", async () => {
    const property = await createProperty(admin, {
      name: `Template API Integration ${randomUUID().slice(0, 6)}`,
      kind: "primary_residence",
    });
    createdPropertyIds.push(property.id);
    await addMember(admin, property.id, editor.userId, "editor");

    const signIn = await auth.api.signInEmail({
      body: { email: editorEmail, password: editorPassword },
      returnHeaders: true,
    });
    const cookie = readCookie(signIn.headers);

    const fieldResponse = await createFieldRoute(
      new Request(`http://localhost:3000/api/v1/properties/${property.id}/field-definitions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          key: "fleet_tag",
          label: "Fleet tag",
          type: "text",
          scope: "car",
          required: true,
        }),
      }),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(fieldResponse.status).toBe(201);

    const invalidResponse = await instantiateRoute(
      new Request(`http://localhost:3000/api/v1/properties/${property.id}/items/from-template`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          templateId: "appliance",
          name: "Bad API appliance",
          metadata: { appliance_category: "garage", model_number: "X" },
        }),
      }),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(invalidResponse.status).toBe(400);

    const createdResponse = await instantiateRoute(
      new Request(`http://localhost:3000/api/v1/properties/${property.id}/items/from-template`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          templateId: "car",
          name: "API car",
          itemCode: `API-${randomUUID().slice(0, 8)}`,
          metadata: { make: "Honda", model: "Civic", year: 2023, fuel_type: "hybrid" },
          customFields: { fleet_tag: "FLEET-42" },
        }),
      }),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(createdResponse.status).toBe(201);
    const createdBody = (await createdResponse.json()) as {
      item: { id: string; type: string; customFields: Record<string, unknown> };
    };
    expect(createdBody.item.type).toBe("car");
    expect(createdBody.item.customFields).toEqual({ fleet_tag: "FLEET-42" });

    const alertsResponse = await listItemAlertsRoute(
      new Request(`http://localhost:3000/api/v1/items/${createdBody.item.id}/maintenance-alerts`, {
        headers: { cookie },
      }),
      { params: Promise.resolve({ itemId: createdBody.item.id }) },
    );
    expect(alertsResponse.status).toBe(200);
    const alertsBody = (await alertsResponse.json()) as { alerts: { name: string }[] };
    expect(alertsBody.alerts.map((alert) => alert.name).sort()).toEqual([
      "Change oil",
      "Change tires",
      "Windshield wiper replacement",
    ]);
  });
});
