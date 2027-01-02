import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import {
  ForbiddenError,
  InsufficientScopeError,
  NotFoundError,
} from "@/server/http/errors";
import {
  addMember,
  archiveProperty,
  createProperty,
  getProperty,
  getPropertyBySlug,
  listAccessibleProperties,
  listMembers,
  removeMember,
  updateProperty,
  type Property,
} from "@/server/services/properties";
import { loadRecordForActor } from "@/server/services/recordAccess";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t4-${label}-${randomUUID()}`;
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
    city: "Portland",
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

describe("role matrix enforcement (database-backed)", () => {
  it("allows viewers to read but not write and blocks non-members", async () => {
    await expect(
      loadRecordForActor(viewer.actor, "property", propertyA.id, "read"),
    ).resolves.toMatchObject({ id: propertyA.id });
    await expect(
      loadRecordForActor(viewer.actor, "property", propertyA.id, "write"),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      loadRecordForActor(outsider.actor, "property", propertyA.id, "read"),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      loadRecordForActor(admin.actor, "property", propertyB.id, "write"),
    ).resolves.toMatchObject({ id: propertyB.id });
  });

  it("lets editors write but not manage the property", async () => {
    await expect(
      loadRecordForActor(editor.actor, "property", propertyA.id, "write"),
    ).resolves.toMatchObject({ id: propertyA.id });
    await expect(
      loadRecordForActor(editor.actor, "property", propertyA.id, "write", { minRole: "owner" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("lets owners read and write their own property", async () => {
    await expect(
      loadRecordForActor(owner.actor, "property", propertyA.id, "write", { minRole: "owner" }),
    ).resolves.toMatchObject({ id: propertyA.id });
  });
});

describe("cross-property isolation", () => {
  it("never returns a property the caller is not a member of", async () => {
    await expect(getProperty(viewer.actor, propertyB.id)).rejects.toThrow(NotFoundError);
    await expect(getPropertyBySlug(viewer.actor, propertyB.slug)).rejects.toThrow(
      NotFoundError,
    );
  });

  it("lists only accessible non-archived properties", async () => {
    expect(await listAccessibleProperties(outsider.actor)).toHaveLength(0);

    const viewerProps = await listAccessibleProperties(viewer.actor);
    expect(viewerProps.map((p) => p.id)).toEqual([propertyA.id]);

    const ownerProps = await listAccessibleProperties(owner.actor);
    expect(new Set(ownerProps.map((p) => p.id))).toEqual(
      new Set([propertyA.id, propertyB.id]),
    );

    const adminProps = await listAccessibleProperties(admin.actor);
    expect(adminProps.map((p) => p.id)).toEqual(
      expect.arrayContaining([propertyA.id, propertyB.id]),
    );
  });

  it("treats a property-scoped token for another property as no access", async () => {
    const scopedActor: Actor = {
      ...viewer.actor,
      token: { scopes: ["read"], propertyId: propertyB.id },
    };
    await expect(
      loadRecordForActor(scopedActor, "property", propertyA.id, "read"),
    ).rejects.toBeInstanceOf(NotFoundError);

    const matchingActor: Actor = {
      ...viewer.actor,
      token: { scopes: ["read"], propertyId: propertyA.id },
    };
    await expect(
      loadRecordForActor(matchingActor, "property", propertyA.id, "read"),
    ).resolves.toMatchObject({ id: propertyA.id });
  });

  it("enforces token read/write scopes on top of role access", async () => {
    const readOnlyOwner: Actor = {
      ...owner.actor,
      token: { scopes: ["read"], propertyId: null },
    };
    await expect(
      loadRecordForActor(readOnlyOwner, "property", propertyA.id, "read", { minRole: "owner" }),
    ).resolves.toMatchObject({ id: propertyA.id });
    await expect(
      loadRecordForActor(readOnlyOwner, "property", propertyA.id, "write"),
    ).rejects.toBeInstanceOf(InsufficientScopeError);
  });

  it("separates membership checks across properties", async () => {
    // Viewer is only a member of A; admin adds viewer to B later in the suite.
    expect(await listAccessibleProperties(viewer.actor)).toHaveLength(1);
  });
});

describe("property CRUD", () => {
  it("rejects createProperty for non-admins", async () => {
    await expect(
      createProperty(owner.actor, { name: "Not allowed", kind: "other" }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("creates an admin property with owner membership, slug, and audit entry", async () => {
    const name = `Maple Cottage ${randomUUID().slice(0, 6)}`;
    const created = await createProperty(admin.actor, {
      name,
      kind: "rental",
      addressLine1: "12 Maple Lane",
      city: "Bend",
      timezone: "America/Los_Angeles",
      currency: "cad",
    });
    createdPropertyIds.push(created.id);

    expect(created.slug).toBeTruthy();
    expect(created.currency).toBe("CAD");
    expect(created.timezone).toBe("America/Los_Angeles");

    const members = await listMembers(admin.actor, created.id);
    expect(members).toHaveLength(1);
    expect(members[0]?.userId).toBe(admin.id);
    expect(members[0]?.role).toBe("owner");

    const audits = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, created.id));
    expect(audits.some((event) => event.action === "property.create")).toBe(true);

    await archiveProperty(admin.actor, created.id);
  });

  it("generates a unique slug when a name collides", async () => {
    const name = `Cedar House ${randomUUID().slice(0, 6)}`;
    const first = await createProperty(admin.actor, { name, kind: "other" });
    const second = await createProperty(admin.actor, { name, kind: "other" });
    createdPropertyIds.push(first.id, second.id);

    expect(first.slug).not.toBe(second.slug);
    expect(second.slug.startsWith(first.slug)).toBe(true);
    await archiveProperty(admin.actor, first.id);
    await archiveProperty(admin.actor, second.id);
  });

  it("rejects invalid kinds and currency codes", async () => {
    await expect(
      createProperty(admin.actor, {
        name: "Bad kind",
        kind: "castle" as never,
      }),
    ).rejects.toThrow();
    await expect(
      createProperty(admin.actor, { name: "Bad currency", kind: "other", currency: "US" }),
    ).rejects.toThrow();
  });

  it("restricts updates to app admins and rejects duplicate slugs", async () => {
    const created = await createProperty(admin.actor, {
      name: `Birch Flat ${randomUUID().slice(0, 6)}`,
      kind: "rental",
    });
    createdPropertyIds.push(created.id);
    await addMember(admin.actor, created.id, owner.id, "owner");
    await addMember(admin.actor, created.id, viewer.id, "viewer");

    await expect(
      updateProperty(owner.actor, created.id, { name: "Owner edit" }),
    ).rejects.toThrow(ForbiddenError);

    const updated = await updateProperty(admin.actor, created.id, {
      name: "Birch Flat Renamed",
      city: "Salem",
    });
    expect(updated.name).toBe("Birch Flat Renamed");
    expect(updated.city).toBe("Salem");

    await expect(
      updateProperty(viewer.actor, created.id, { name: "Viewer edit" }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      updateProperty(admin.actor, created.id, { slug: propertyA.slug }),
    ).rejects.toThrow();

    const audits = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, created.id));
    expect(audits.some((event) => event.action === "property.update")).toBe(true);

    await archiveProperty(admin.actor, created.id);
  });

  it("archives a property and hides it from accessible lists", async () => {
    const created = await createProperty(admin.actor, {
      name: `Willow Shed ${randomUUID().slice(0, 6)}`,
      kind: "storage",
    });
    createdPropertyIds.push(created.id);
    await addMember(admin.actor, created.id, owner.id, "owner");

    await expect(
      archiveProperty(viewer.actor, created.id),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      archiveProperty(owner.actor, created.id),
    ).rejects.toThrow(ForbiddenError);

    const archived = await archiveProperty(admin.actor, created.id);
    expect(archived.archivedAt).toBeInstanceOf(Date);

    const ownerProps = await listAccessibleProperties(owner.actor);
    expect(ownerProps.some((p) => p.id === created.id)).toBe(false);

    await expect(getProperty(owner.actor, created.id)).rejects.toThrow(NotFoundError);
  });

  it("returns NotFoundError for unknown property ids", async () => {
    await expect(getProperty(admin.actor, randomUUID())).rejects.toThrow(NotFoundError);
  });
});

describe("membership management", () => {
  it("restricts member listing and changes to app admins", async () => {
    await expect(listMembers(viewer.actor, propertyA.id)).rejects.toThrow(ForbiddenError);
    await expect(listMembers(owner.actor, propertyA.id)).rejects.toThrow(ForbiddenError);
    await expect(
      addMember(editor.actor, propertyA.id, outsider.id, "viewer"),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      addMember(owner.actor, propertyA.id, outsider.id, "viewer"),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      removeMember(editor.actor, propertyA.id, viewer.id),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      removeMember(owner.actor, propertyA.id, viewer.id),
    ).rejects.toThrow(ForbiddenError);

    const listed = await listMembers(admin.actor, propertyA.id);
    expect(listed.length).toBeGreaterThanOrEqual(3);
    expect(listed.find((m) => m.userId === viewer.id)?.role).toBe("viewer");
  });

  it("adds, updates, and removes members with audit trails", async () => {
    const created = await createProperty(admin.actor, {
      name: `Elm Court ${randomUUID().slice(0, 6)}`,
      kind: "rental",
    });
    createdPropertyIds.push(created.id);
    await addMember(admin.actor, created.id, owner.id, "owner");

    const added = await addMember(admin.actor, created.id, viewer.id, "viewer");
    expect(added.role).toBe("viewer");

    const upgraded = await addMember(admin.actor, created.id, viewer.id, "editor");
    expect(upgraded.role).toBe("editor");

    const listed = await listMembers(admin.actor, created.id);
    expect(listed.find((m) => m.userId === viewer.id)?.role).toBe("editor");

    await removeMember(admin.actor, created.id, viewer.id);
    const after = await listMembers(admin.actor, created.id);
    expect(after.some((m) => m.userId === viewer.id)).toBe(false);

    const audits = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, created.id));
    const actions = audits.map((event) => event.action);
    expect(actions).toContain("member.add");
    expect(actions).toContain("member.update");
    expect(actions).toContain("member.remove");

    await archiveProperty(admin.actor, created.id);
  });

  it("refuses to remove or demote the last owner", async () => {
    const created = await createProperty(admin.actor, {
      name: `Aspen Place ${randomUUID().slice(0, 6)}`,
      kind: "rental",
    });
    createdPropertyIds.push(created.id);
    await addMember(admin.actor, created.id, owner.id, "owner");
    // Leave a single owner so the last-owner guard is exercised.
    await removeMember(admin.actor, created.id, admin.id);

    await expect(removeMember(admin.actor, created.id, owner.id)).rejects.toThrow();
    await expect(
      addMember(admin.actor, created.id, owner.id, "editor"),
    ).rejects.toThrow();

    await addMember(admin.actor, created.id, editor.id, "owner");
    await removeMember(admin.actor, created.id, owner.id);

    const listed = await listMembers(admin.actor, created.id);
    expect(listed.some((m) => m.userId === owner.id)).toBe(false);
    expect(listed.find((m) => m.userId === editor.id)?.role).toBe("owner");

    await archiveProperty(admin.actor, created.id);
  });

  it("rejects adding users that do not exist", async () => {
    await expect(
      addMember(admin.actor, propertyA.id, `missing-${randomUUID()}`, "viewer"),
    ).rejects.toThrow(NotFoundError);
  });

  it("gives newly added members access only to that property", async () => {
    await addMember(admin.actor, propertyB.id, outsider.id, "viewer");
    const props = await listAccessibleProperties(outsider.actor);
    expect(props.map((p) => p.id)).toEqual([propertyB.id]);

    await expect(
      loadRecordForActor(outsider.actor, "property", propertyA.id, "read"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
