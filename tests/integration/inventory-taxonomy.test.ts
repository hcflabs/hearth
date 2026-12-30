import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { auth } from "@/server/auth";
import { createCredentialUser } from "@/server/auth/users";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import {
  addMember,
  createProperty,
  type Property,
} from "@/server/services/properties";
import {
  archiveLocation,
  createLocation,
  listLocations,
  updateLocation,
} from "@/server/services/inventory/locations";
import {
  DEFAULT_CATEGORY_NAMES,
  archiveCategory,
  createCategory,
  listCategories,
  updateCategory,
} from "@/server/services/inventory/categories";
import {
  archiveFieldDefinition,
  createFieldDefinition,
  listFieldDefinitions,
  updateFieldDefinition,
  validateCustomFields,
} from "@/server/services/inventory/fieldDefinitions";
import {
  GET as listLocationsRoute,
  POST as createLocationRoute,
} from "@/app/api/v1/properties/[propertyId]/locations/route";
import {
  DELETE as archiveLocationRoute,
  PATCH as updateLocationRoute,
} from "@/app/api/v1/properties/[propertyId]/locations/[locationId]/route";
import { POST as createCategoryRoute } from "@/app/api/v1/properties/[propertyId]/categories/route";
import {
  GET as listDefinitionsRoute,
  POST as createFieldDefinitionRoute,
} from "@/app/api/v1/properties/[propertyId]/field-definitions/route";
import { PATCH as updateDefinitionRoute } from "@/app/api/v1/properties/[propertyId]/field-definitions/[definitionId]/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t8-${label}-${randomUUID()}`;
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
    await db.delete(propertyMembers).where(inArray(propertyMembers.userId, createdUserIds));
    await db.update(properties).set({ createdBy: null }).where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdUserIds.length = 0;
  createdPropertyIds.length = 0;
}

let admin: TestUser;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Oak Street ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Lake Cabin ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  await addMember(admin.actor, propertyB.id, owner.id, "owner");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("property default categories", () => {
  it("seeds the standard category set for each new property", async () => {
    const categories = await listCategories(viewer.actor, propertyA.id);
    const names = categories.map((category) => category.name.toLowerCase()).sort();
    expect(names).toEqual([...DEFAULT_CATEGORY_NAMES].sort());
    expect(categories.every((category) => category.itemCount === 0)).toBe(true);

    const other = await listCategories(owner.actor, propertyB.id);
    expect(other.map((category) => category.name.toLowerCase()).sort()).toEqual(
      [...DEFAULT_CATEGORY_NAMES].sort(),
    );
  });
});

describe("location tree validation", () => {
  it("rejects cycles, cross-property parents, and duplicate names", async () => {
    const root = await createLocation(editor.actor, propertyA.id, {
      name: "Garage",
      kind: "building",
    });
    const child = await createLocation(editor.actor, propertyA.id, {
      name: "Shelf",
      kind: "storage",
      parentId: root.id,
    });
    const otherLocation = await createLocation(owner.actor, propertyB.id, {
      name: "Boathouse",
      kind: "building",
    });

    await expect(
      updateLocation(editor.actor, root.id, { parentId: child.id }),
    ).rejects.toThrow(/cycle/i);

    await expect(
      createLocation(editor.actor, propertyA.id, {
        name: "Boat",
        kind: "other",
        parentId: otherLocation.id,
      }),
    ).rejects.toThrow();

    await expect(
      createLocation(editor.actor, propertyB.id, {
        name: "Wrong parent",
        kind: "room",
        parentId: root.id,
      }),
    ).rejects.toThrow();

    await expect(
      updateLocation(editor.actor, root.id, { parentId: root.id }),
    ).rejects.toThrow(/cycle/i);

    await expect(
      createCategory(editor.actor, propertyA.id, { name: "Tools" }),
    ).rejects.toThrow();
  });

  it("returns item counts, enforces roles, and archives locations", async () => {
    const tree = await listLocations(viewer.actor, propertyA.id);
    const root = tree.find((location) => location.name === "Garage");
    const child = tree.find((location) => location.name === "Shelf");
    expect(root?.itemCount).toBe(0);
    expect(child?.parentId).toBe(root?.id);
    const childId = child!.id;
    const rootId = root!.id;

    await expect(
      createLocation(viewer.actor, propertyA.id, { name: "Loft", kind: "room" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listLocations(outsider.actor, propertyA.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    const updated = await updateLocation(editor.actor, childId, {
      name: "Tall shelf",
      notes: "Bolted to the wall",
    });
    expect(updated.name).toBe("Tall shelf");

    await archiveLocation(editor.actor, childId);
    const after = await listLocations(editor.actor, propertyA.id);
    expect(after.some((location) => location.id === childId)).toBe(false);
    expect(after.some((location) => location.id === rootId)).toBe(true);

    const otherCategories = await listCategories(owner.actor, propertyB.id);
    await expect(
      updateCategory(editor.actor, otherCategories[0]!.id, { name: "Cross property" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects updates and archives for missing locations", async () => {
    await expect(
      updateLocation(editor.actor, randomUUID(), { name: "Missing" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(archiveLocation(editor.actor, randomUUID())).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe("category validation", () => {
  it("enforces case-insensitive unique names and viewer read-only access", async () => {
    const created = await createCategory(editor.actor, propertyA.id, {
      name: "Antiques",
      description: "Family pieces",
      color: "#B45F3B",
    });
    expect(created.name).toBe("Antiques");

    await expect(
      createCategory(editor.actor, propertyA.id, { name: "antiques" }),
    ).rejects.toThrow(/already a category/i);

    await expect(
      updateCategory(editor.actor, created.id, { name: "tools" }),
    ).rejects.toThrow(/already a category/i);

    await expect(
      createCategory(viewer.actor, propertyA.id, { name: "Viewer category" }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      createCategory(editor.actor, propertyA.id, { name: "Bad color", color: "brown" }),
    ).rejects.toThrow();

    const updated = await updateCategory(editor.actor, created.id, {
      name: "Heirlooms",
      description: null,
      color: null,
    });
    expect(updated.name).toBe("Heirlooms");
    expect(updated.description).toBeNull();
    expect(updated.color).toBeNull();

    await archiveCategory(editor.actor, created.id);
    const categories = await listCategories(editor.actor, propertyA.id);
    expect(categories.some((category) => category.id === created.id)).toBe(false);
  });

  it("rejects a category that does not exist", async () => {
    await expect(
      updateCategory(editor.actor, randomUUID(), { name: "Ghost" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(archiveCategory(editor.actor, randomUUID())).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe("custom field definitions", () => {
  it("validates typed custom fields", async () => {
    await createFieldDefinition(owner.actor, propertyA.id, {
      key: "voltage",
      label: "Voltage",
      type: "number",
      required: true,
    });

    await expect(validateCustomFields(propertyA.id, {})).rejects.toThrow();
    await expect(validateCustomFields(propertyA.id, { voltage: 120 })).resolves.toEqual({
      voltage: 120,
    });
    await expect(validateCustomFields(propertyA.id, { voltage: "high" })).rejects.toThrow();
    await expect(validateCustomFields(propertyA.id, { unknown: true })).rejects.toThrow();
  });

  it("checks select options, date, boolean, and text types", async () => {
    await createFieldDefinition(owner.actor, propertyA.id, {
      key: "power_source",
      label: "Power source",
      type: "select",
      options: ["mains", "battery", "cordless"],
      required: false,
    });
    await createFieldDefinition(owner.actor, propertyA.id, {
      key: "purchased_on",
      label: "Purchased on",
      type: "date",
    });
    await createFieldDefinition(owner.actor, propertyA.id, {
      key: "insured",
      label: "Insured",
      type: "boolean",
    });
    await createFieldDefinition(owner.actor, propertyA.id, {
      key: "condition_notes",
      label: "Condition notes",
      type: "text",
    });

    await expect(
      validateCustomFields(propertyA.id, {
        voltage: 120,
        power_source: "mains",
        purchased_on: "2026-01-31",
        insured: true,
        condition_notes: "Works well",
      }),
    ).resolves.toEqual({
      voltage: 120,
      power_source: "mains",
      purchased_on: "2026-01-31",
      insured: true,
      condition_notes: "Works well",
    });

    await expect(
      validateCustomFields(propertyA.id, { voltage: 120, power_source: "solar" }),
    ).rejects.toThrow();
    await expect(
      validateCustomFields(propertyA.id, { voltage: 120, purchased_on: "2026-02-31" }),
    ).rejects.toThrow();
    await expect(
      validateCustomFields(propertyA.id, { voltage: 120, insured: "yes" }),
    ).rejects.toThrow();
    await expect(
      validateCustomFields(propertyA.id, { voltage: 120, condition_notes: 5 }),
    ).rejects.toThrow();

    await expect(
      createFieldDefinition(owner.actor, propertyA.id, {
        key: "bad_select",
        label: "Bad choice",
        type: "select",
        options: [],
      }),
    ).rejects.toThrow();
  });

  it("enforces key uniqueness, property scoping, and viewer read-only access", async () => {
    await expect(
      createFieldDefinition(editor.actor, propertyA.id, {
        key: "VOLTAGE",
        label: "Duplicate voltage",
        type: "number",
      }),
    ).rejects.toThrow(/already a field/i);

    await expect(
      createFieldDefinition(viewer.actor, propertyA.id, {
        key: "viewer_field",
        label: "Viewer field",
        type: "text",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(listFieldDefinitions(outsider.actor, propertyA.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    await expect(
      validateCustomFields(propertyB.id, { voltage: 120 }),
    ).rejects.toThrow();

    const definitions = await listFieldDefinitions(viewer.actor, propertyA.id);
    const voltage = definitions.find((definition) => definition.key === "voltage");
    expect(voltage?.required).toBe(true);

    await expect(
      updateFieldDefinition(editor.actor, voltage!.id, { label: "Supply voltage" }),
    ).resolves.toMatchObject({ label: "Supply voltage", key: "voltage" });
    await expect(
      updateFieldDefinition(editor.actor, voltage!.id, { type: "select", options: [] }),
    ).rejects.toThrow();
    await expect(
      updateFieldDefinition(editor.actor, voltage!.id, { type: "select", options: ["12V", "24V"] }),
    ).resolves.toMatchObject({ type: "select", options: ["12V", "24V"] });
  });

  it("removes archived field definitions and audits changes", async () => {
    const definitions = await listFieldDefinitions(owner.actor, propertyA.id);
    const notes = definitions.find((definition) => definition.key === "condition_notes");
    expect(notes).toBeTruthy();

    await archiveFieldDefinition(owner.actor, notes!.id);
    const remaining = await listFieldDefinitions(owner.actor, propertyA.id);
    expect(remaining.some((definition) => definition.key === "condition_notes")).toBe(false);

    const events = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, propertyA.id));
    const actions = events.map((event) => event.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "location.create",
        "location.update",
        "location.archive",
        "category.create",
        "category.update",
        "category.archive",
        "field_definition.create",
        "field_definition.update",
        "field_definition.archive",
      ]),
    );
  });
});

describe("taxonomy API routes", () => {
  it("creates and updates taxonomy records through route handlers with auth", async () => {
    const routeEditorEmail = `t8-route-editor-${randomUUID()}@hearth.test`;
    const routeEditor = await createCredentialUser({
      email: routeEditorEmail,
      name: "Route Editor",
      password: "route-editor-password",
    });
    createdUserIds.push(routeEditor.id);
    await addMember(admin.actor, propertyA.id, routeEditor.id, "editor");

    const signIn = await auth.api.signInEmail({
      body: { email: routeEditorEmail, password: "route-editor-password" },
      returnHeaders: true,
    });
    const sessionCookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(sessionCookie).toContain("=");

    const unauth = await listLocationsRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/locations`),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(unauth.status).toBe(401);

    const createdLocation = await createLocationRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/locations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: sessionCookie },
        body: JSON.stringify({ name: "Attic", kind: "room" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(createdLocation.status).toBe(201);
    const locationBody = (await createdLocation.json()) as {
      location: { id: string; name: string };
    };
    expect(locationBody.location.name).toBe("Attic");

    const renamed = await updateLocationRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${propertyA.id}/locations/${locationBody.location.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", cookie: sessionCookie },
          body: JSON.stringify({ name: "Loft" }),
        },
      ),
      { params: Promise.resolve({ locationId: locationBody.location.id }) },
    );
    expect(renamed.status).toBe(200);

    const duplicateCategory = await createCategoryRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/categories`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: sessionCookie },
        body: JSON.stringify({ name: "Furniture" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(duplicateCategory.status).toBe(409);

    const createdField = await createFieldDefinitionRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${propertyA.id}/field-definitions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: sessionCookie },
          body: JSON.stringify({
            key: "warranty_checked",
            label: "Warranty checked",
            type: "boolean",
          }),
        },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(createdField.status).toBe(201);
    const fieldBody = (await createdField.json()) as {
      fieldDefinition: { id: string; key: string };
    };

    const listedDefinitions = await listDefinitionsRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${propertyA.id}/field-definitions`,
        { headers: { cookie: sessionCookie } },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(listedDefinitions.status).toBe(200);

    const updatedField = await updateDefinitionRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${propertyA.id}/field-definitions/${fieldBody.fieldDefinition.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", cookie: sessionCookie },
          body: JSON.stringify({ label: "Warranty confirmed" }),
        },
      ),
      { params: Promise.resolve({ definitionId: fieldBody.fieldDefinition.id }) },
    );
    expect(updatedField.status).toBe(200);

    const removed = await archiveLocationRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${propertyA.id}/locations/${locationBody.location.id}`,
        { method: "DELETE", headers: { cookie: sessionCookie } },
      ),
      { params: Promise.resolve({ locationId: locationBody.location.id }) },
    );
    expect(removed.status).toBe(200);
  });
});
