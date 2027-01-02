import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { attachments } from "@/server/db/schema/attachments";
import { user } from "@/server/db/schema/auth";
import {
  itemLinks,
  itemLoans,
  items,
  maintenanceLogs,
  maintenancePlans,
} from "@/server/db/schema/inventory";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { auth } from "@/server/auth";
import { createCredentialUser } from "@/server/auth/users";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";
import {
  addMember,
  createProperty,
  type Property,
} from "@/server/services/properties";
import { createLocation } from "@/server/services/inventory/locations";
import { listCategories } from "@/server/services/inventory/categories";
import { createFieldDefinition } from "@/server/services/inventory/fieldDefinitions";
import {
  archiveItem,
  bulkUpdateItems,
  createItem,
  getItem,
  getItemOption,
  listItemOptions,
  listItems,
  purgeItem,
  updateItem,
} from "@/server/services/inventory/items";
import {
  GET as listItemsRoute,
  POST as createItemRoute,
} from "@/app/api/v1/properties/[propertyId]/items/route";
import { POST as bulkItemsRoute } from "@/app/api/v1/properties/[propertyId]/items/bulk/route";
import {
  DELETE as deleteItemRoute,
  GET as getItemRoute,
  PATCH as updateItemRoute,
} from "@/app/api/v1/items/[itemId]/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t9-${label}-${randomUUID()}`;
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

describe("item listing and access control", () => {
  it("filters items within access and returns 404 across properties", async () => {
    const hvac = await createItem(editor.actor, propertyA.id, {
      name: "HVAC Unit",
      condition: "good",
      status: "owned",
      quantity: 1,
      purchaseCostCents: 420000,
      currentValueCents: 300000,
    });
    const other = await createItem(owner.actor, propertyB.id, {
      name: "Other HVAC",
      condition: "good",
      status: "owned",
      quantity: 1,
    });

    const result = await listItems(editor.actor, propertyA.id, {
      q: "hvac",
      minValueCents: 100000,
      hasAttachments: false,
    });
    expect(result.total).toBe(1);
    expect(result.rows[0]?.id).toBe(hvac.id);

    await expect(getItem(editor.actor, other.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getItem(editor.actor, hvac.id)).resolves.toMatchObject({ id: hvac.id });

    await expect(listItems(outsider.actor, propertyA.id, {})).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("scopes item picker reads to the authorized property", async () => {
    const parent = await createItem(editor.actor, propertyA.id, {
      name: "Picker parent",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const child = await createItem(editor.actor, propertyA.id, {
      name: "Picker child",
      condition: "good",
      status: "owned",
      quantity: 1,
      parentItemId: parent.id,
    });
    const archived = await createItem(editor.actor, propertyA.id, {
      name: "Picker archived",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    await archiveItem(editor.actor, archived.id);
    const foreign = await createItem(owner.actor, propertyB.id, {
      name: "Picker foreign",
      condition: "good",
      status: "owned",
      quantity: 1,
    });

    const options = await listItemOptions(viewer.actor, propertyA.id);
    const ids = options.map((option) => option.id);
    expect(ids).toEqual(expect.arrayContaining([parent.id, child.id]));
    expect(ids).not.toContain(archived.id);
    expect(ids).not.toContain(foreign.id);

    const excluded = await listItemOptions(viewer.actor, propertyA.id, {
      excludeItemId: parent.id,
    });
    expect(excluded.map((option) => option.id)).not.toContain(parent.id);

    const children = await listItemOptions(viewer.actor, propertyA.id, {
      parentItemId: parent.id,
    });
    expect(children.map((option) => option.id)).toEqual([child.id]);

    expect(await getItemOption(viewer.actor, propertyA.id, parent.id)).toMatchObject({
      id: parent.id,
      name: "Picker parent",
    });
    expect(await getItemOption(viewer.actor, propertyA.id, foreign.id)).toBeNull();
    await expect(listItemOptions(outsider.actor, propertyA.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("rejects viewer writes and bulk edits across properties", async () => {
    const item = await createItem(editor.actor, propertyA.id, {
      name: "Desk lamp",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const otherItem = await createItem(owner.actor, propertyB.id, {
      name: "Cabin stove",
      condition: "fair",
      status: "owned",
      quantity: 1,
    });

    await expect(
      createItem(viewer.actor, propertyA.id, {
        name: "No",
        condition: "new",
        status: "owned",
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      updateItem(viewer.actor, item.id, { name: "Nope" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(archiveItem(viewer.actor, item.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      bulkUpdateItems(viewer.actor, propertyA.id, { ids: [item.id], action: "archive" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      bulkUpdateItems(editor.actor, propertyA.id, {
        ids: [otherItem.id],
        action: "archive",
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("item filters", () => {
  it("filters by location subtree, category, status, condition, tags, value, warranty, maintenance, and attachments", async () => {
    const categories = await listCategories(owner.actor, propertyA.id);
    const category = categories[0]!;
    const root = await createLocation(editor.actor, propertyA.id, {
      name: "Garage",
      kind: "building",
    });
    const child = await createLocation(editor.actor, propertyA.id, {
      name: "Tool shelf",
      kind: "storage",
      parentId: root.id,
    });

    const item = await createItem(editor.actor, propertyA.id, {
      name: "Compressor",
      condition: "good",
      status: "owned",
      quantity: 1,
      serialNumber: "SN-COMP-1",
      model: "XT-9000",
      manufacturer: "Acme",
      locationId: child.id,
      categoryId: category.id,
      tags: ["shop", "air"],
      currentValueCents: 250000,
      warrantyExpiresOn: "2040-01-01",
    });

    await db.insert(maintenancePlans).values({
      propertyId: propertyA.id,
      itemId: item.id,
      name: "Oil change",
      intervalValue: 6,
      intervalUnit: "months",
      nextDueOn: "2020-01-01",
    });
    await db.insert(attachments).values({
      propertyId: propertyA.id,
      entityType: "item",
      entityId: item.id,
      kind: "photo",
      filename: "photo.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 100,
      storageKey: "test/photo",
    });

    const expectOnlyItem = async (query: Parameters<typeof listItems>[2]) => {
      const res = await listItems(viewer.actor, propertyA.id, {
        q: "compressor",
        ...query,
      });
      expect(res.rows.some((row) => row.id === item.id)).toBe(true);
      expect(res.rows.every((row) => row.id === item.id)).toBe(true);
    };

    await expectOnlyItem({ locationId: root.id });
    await expectOnlyItem({ categoryId: category.id });
    await expectOnlyItem({ status: "owned", condition: "good" });
    await expectOnlyItem({ tag: "shop" });
    await expectOnlyItem({ q: "SN-COMP-1" });
    await expectOnlyItem({ q: "XT-9000" });
    await expectOnlyItem({ q: "acme" });
    await expectOnlyItem({ q: "air" });
    await expectOnlyItem({ warrantyBefore: "2040-06-01" });
    await expectOnlyItem({ maintenanceDue: true });
    await expectOnlyItem({ hasAttachments: true });
    await expectOnlyItem({ minValueCents: 200000, maxValueCents: 300000 });

    const noMatch = await listItems(viewer.actor, propertyA.id, {
      q: "compressor",
      minValueCents: 900000,
    });
    expect(noMatch.total).toBe(0);
  });

  it("sorts and paginates with a hard limit of 200", async () => {
    const result = await listItems(viewer.actor, propertyA.id, {
      sort: "name",
      page: 1,
      limit: 1,
    });
    expect(result.rows).toHaveLength(1);
    expect(result.total).toBeGreaterThanOrEqual(1);

    const capped = await listItems(viewer.actor, propertyA.id, { limit: 500 });
    expect(capped.rows.length).toBeLessThanOrEqual(200);
  });
});

describe("item write rules", () => {
  it("auto-generates asset tags, upserts external ids, and validates references", async () => {
    const first = await createItem(editor.actor, propertyA.id, {
      name: "First tagged",
      condition: "unknown",
      status: "owned",
      quantity: 1,
    });
    const second = await createItem(editor.actor, propertyA.id, {
      name: "Second tagged",
      condition: "unknown",
      status: "owned",
      quantity: 1,
    });
    expect(first.assetTag).toMatch(/^H-\d{6}$/);
    expect(second.assetTag).toMatch(/^H-\d{6}$/);
    expect(second.assetTag).not.toBe(first.assetTag);

    await expect(
      createItem(editor.actor, propertyA.id, {
        name: "Duplicate tag",
        condition: "unknown",
        status: "owned",
        quantity: 1,
        assetTag: first.assetTag,
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    const external = "ext-upsert-1";
    const created = await createItem(editor.actor, propertyA.id, {
      name: "Imported fridge",
      condition: "good",
      status: "owned",
      quantity: 1,
      externalId: external,
    });
    const upserted = await createItem(editor.actor, propertyA.id, {
      name: "Imported fridge v2",
      condition: "good",
      status: "owned",
      quantity: 1,
      currentValueCents: 75000,
      externalId: external,
    });
    expect(upserted.id).toBe(created.id);
    expect(upserted.name).toBe("Imported fridge v2");
    expect(upserted.currentValueCents).toBe(75000);

    const rows = await db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.externalId, external));
    expect(rows).toHaveLength(1);

    const otherLocation = await createLocation(owner.actor, propertyB.id, {
      name: "Cabin shed",
      kind: "building",
    });
    await expect(
      createItem(editor.actor, propertyA.id, {
        name: "Wrong location",
        condition: "unknown",
        status: "owned",
        quantity: 1,
        locationId: otherLocation.id,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const parent = await createItem(editor.actor, propertyA.id, {
      name: "Toolbox",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const child = await createItem(editor.actor, propertyA.id, {
      name: "Socket set",
      condition: "good",
      status: "owned",
      quantity: 1,
      parentItemId: parent.id,
    });
    await expect(
      updateItem(editor.actor, parent.id, { parentItemId: child.id }),
    ).rejects.toThrow(/cycle/i);
  });

  it("handles bulk move, tag, categorize, and archive", async () => {
    const categories = await listCategories(editor.actor, propertyA.id);
    const targetCategory = categories[1] ?? categories[0]!;
    const location = await createLocation(editor.actor, propertyA.id, {
      name: "Basement",
      kind: "storage",
    });
    const a = await createItem(editor.actor, propertyA.id, {
      name: "Bulk one",
      condition: "fair",
      status: "owned",
      quantity: 1,
    });
    const b = await createItem(editor.actor, propertyA.id, {
      name: "Bulk two",
      condition: "fair",
      status: "owned",
      quantity: 1,
    });

    await bulkUpdateItems(editor.actor, propertyA.id, {
      ids: [a.id, b.id],
      action: "move",
      locationId: location.id,
    });
    await bulkUpdateItems(editor.actor, propertyA.id, {
      ids: [a.id, b.id],
      action: "tag",
      tag: "bulk-tag",
    });
    await bulkUpdateItems(editor.actor, propertyA.id, {
      ids: [a.id, b.id],
      action: "categorize",
      categoryId: targetCategory.id,
    });

    const movedA = await getItem(editor.actor, a.id);
    expect(movedA.locationId).toBe(location.id);
    expect(movedA.tags).toContain("bulk-tag");
    expect(movedA.categoryId).toBe(targetCategory.id);

    await bulkUpdateItems(editor.actor, propertyA.id, {
      ids: [a.id, b.id],
      action: "archive",
    });
    const list = await listItems(editor.actor, propertyA.id, { q: "Bulk" });
    expect(list.total).toBe(0);
  });

  it("updates, archives, and purges with audit and dependent cleanup", async () => {
    const item = await createItem(editor.actor, propertyA.id, {
      name: "Old generator",
      condition: "poor",
      status: "owned",
      quantity: 1,
      notes: "Stored out back",
    });
    const updated = await updateItem(editor.actor, item.id, {
      name: "Backup generator",
      status: "disposed",
      notes: null,
    });
    expect(updated.name).toBe("Backup generator");
    expect(updated.status).toBe("disposed");
    expect(updated.notes).toBeNull();

    await archiveItem(editor.actor, item.id);
    const archived = await getItem(editor.actor, item.id);
    expect(archived.archivedAt).not.toBeNull();
    const visible = await listItems(editor.actor, propertyA.id, { q: "generator" });
    expect(visible.rows.some((row) => row.id === item.id)).toBe(false);

    const plan = await db
      .insert(maintenancePlans)
      .values({
        propertyId: propertyA.id,
        itemId: item.id,
        name: "Annual service",
        intervalValue: 1,
        intervalUnit: "years",
      })
      .returning();
    await db.insert(maintenanceLogs).values({
      propertyId: propertyA.id,
      itemId: item.id,
      planId: plan[0]!.id,
      performedOn: "2026-01-01",
    });
    await db.insert(itemLoans).values({
      propertyId: propertyA.id,
      itemId: item.id,
      borrowerName: "Neighbour",
      loanedOn: "2026-01-01",
    });
    const linked = await createItem(editor.actor, propertyA.id, {
      name: "Cable",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    await db.insert(itemLinks).values({
      propertyId: propertyA.id,
      itemId: item.id,
      relatedItemId: linked.id,
      relation: "related",
    });
    await db.insert(attachments).values({
      propertyId: propertyA.id,
      entityType: "item",
      entityId: item.id,
      kind: "receipt",
      filename: "receipt.pdf",
      mimeType: "application/pdf",
      sizeBytes: 200,
      storageKey: "test/receipt",
    });

    await expect(purgeItem(owner.actor, item.id)).rejects.toBeInstanceOf(ForbiddenError);
    await purgeItem(admin.actor, item.id);

    expect(await db.select().from(items).where(eq(items.id, item.id))).toHaveLength(0);
    expect(
      await db.select().from(maintenancePlans).where(eq(maintenancePlans.itemId, item.id)),
    ).toHaveLength(0);
    expect(
      await db.select().from(maintenanceLogs).where(eq(maintenanceLogs.itemId, item.id)),
    ).toHaveLength(0);
    expect(await db.select().from(itemLoans).where(eq(itemLoans.itemId, item.id))).toHaveLength(0);
    expect(
      await db.select().from(itemLinks).where(eq(itemLinks.itemId, item.id)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(attachments)
        .where(eq(attachments.entityId, item.id)),
    ).toHaveLength(0);

    const events = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, item.id));
    expect(events.map((event) => event.action)).toEqual(
      expect.arrayContaining(["item.create", "item.update", "item.archive", "item.purge"]),
    );
  });

  it("validates typed custom fields on create and update", async () => {
    await createFieldDefinition(owner.actor, propertyB.id, {
      key: "voltage",
      label: "Voltage",
      type: "number",
      required: true,
    });

    await expect(
      createItem(owner.actor, propertyB.id, {
        name: "No volt",
        condition: "new",
        status: "owned",
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createItem(owner.actor, propertyB.id, {
        name: "Bad volt",
        condition: "new",
        status: "owned",
        quantity: 1,
        customFields: { voltage: "high" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const valid = await createItem(owner.actor, propertyB.id, {
      name: "Good volt",
      condition: "new",
      status: "owned",
      quantity: 1,
      customFields: { voltage: 120 },
    });
    expect(valid.customFields).toEqual({ voltage: 120 });

    await expect(
      updateItem(owner.actor, valid.id, { customFields: { voltage: "nope" } }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("items API routes", () => {
  it("serves authenticated item CRUD, bulk actions, and viewer rejection", async () => {
    const routeEditorEmail = `t9-route-editor-${randomUUID()}@hearth.test`;
    const routeEditor = await createCredentialUser({
      email: routeEditorEmail,
      name: "Route Editor",
      password: "route-editor-password",
    });
    createdUserIds.push(routeEditor.id);
    await addMember(admin.actor, propertyA.id, routeEditor.id, "editor");

    const routeViewerEmail = `t9-route-viewer-${randomUUID()}@hearth.test`;
    const routeViewer = await createCredentialUser({
      email: routeViewerEmail,
      name: "Route Viewer",
      password: "route-viewer-password",
    });
    createdUserIds.push(routeViewer.id);
    await addMember(admin.actor, propertyA.id, routeViewer.id, "viewer");

    const editorSignIn = await auth.api.signInEmail({
      body: { email: routeEditorEmail, password: "route-editor-password" },
      returnHeaders: true,
    });
    const editorCookie = editorSignIn.headers.get("set-cookie")?.split(";")[0] ?? "";
    const viewerSignIn = await auth.api.signInEmail({
      body: { email: routeViewerEmail, password: "route-viewer-password" },
      returnHeaders: true,
    });
    const viewerCookie = viewerSignIn.headers.get("set-cookie")?.split(";")[0] ?? "";

    const unauth = await listItemsRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/items`),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(unauth.status).toBe(401);

    const createdResponse = await createItemRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: editorCookie },
        body: JSON.stringify({
          name: "Route created item",
          condition: "good",
          status: "owned",
          quantity: 1,
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(createdResponse.status).toBe(201);
    const createdBody = (await createdResponse.json()) as {
      item: { id: string; name: string; assetTag: string };
    };
    expect(createdBody.item.name).toBe("Route created item");
    expect(createdBody.item.assetTag).toMatch(/^H-\d{6}$/);

    const viewerPost = await createItemRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: viewerCookie },
        body: JSON.stringify({
          name: "Viewer attempt",
          condition: "good",
          status: "owned",
          quantity: 1,
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(viewerPost.status).toBe(403);

    const listed = await listItemsRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${propertyA.id}/items?q=route&limit=10`,
        { headers: { cookie: editorCookie } },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as {
      items: { id: string }[];
      total: number;
    };
    expect(listedBody.items.some((item) => item.id === createdBody.item.id)).toBe(true);
    expect(listedBody.total).toBeGreaterThanOrEqual(1);

    const fetched = await getItemRoute(
      new Request(`http://localhost:3000/api/v1/items/${createdBody.item.id}`, {
        headers: { cookie: editorCookie },
      }),
      { params: Promise.resolve({ itemId: createdBody.item.id }) },
    );
    expect(fetched.status).toBe(200);

    const patched = await updateItemRoute(
      new Request(`http://localhost:3000/api/v1/items/${createdBody.item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: editorCookie },
        body: JSON.stringify({ name: "Route renamed item" }),
      }),
      { params: Promise.resolve({ itemId: createdBody.item.id }) },
    );
    expect(patched.status).toBe(200);
    const patchedBody = (await patched.json()) as { item: { name: string } };
    expect(patchedBody.item.name).toBe("Route renamed item");

    const bulkResponse = await bulkItemsRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${propertyA.id}/items/bulk`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: editorCookie },
          body: JSON.stringify({
            ids: [createdBody.item.id],
            action: "tag",
            tag: "route-bulk",
          }),
        },
      ),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(bulkResponse.status).toBe(200);

    const deleted = await deleteItemRoute(
      new Request(`http://localhost:3000/api/v1/items/${createdBody.item.id}`, {
        method: "DELETE",
        headers: { cookie: editorCookie },
      }),
      { params: Promise.resolve({ itemId: createdBody.item.id }) },
    );
    expect(deleted.status).toBe(200);
  });
});
