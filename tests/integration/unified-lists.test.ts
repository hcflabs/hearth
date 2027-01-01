import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createItem, listItemsForActor } from "@/server/services/inventory/items";
import { archiveProject, createProject, listProjectsForActor } from "@/server/services/projects";
import { createRoom, createRoomProjectLink } from "@/server/services/rooms";
import { linkItemRoom } from "@/server/services/inventory/rooms";
import { createTokenKey, verifyApiToken } from "@/server/services/tokens";

interface TestUser {
  id: string;
  actor: Actor;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `unified-${label}-${randomUUID()}`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email: `${id}@hearth.test`,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin } };
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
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
let owner: TestUser;
let viewer: TestUser;
let propertyA: Property;
let propertyB: Property;
let propertyC: Property;
let roomA1Id: string;
let roomB1Id: string;
let itemA1Id: string;
let itemA2Id: string;
let itemB1Id: string;
let itemC1Id: string;
let projectA1Id: string;
let projectA2Id: string;
let projectB1Id: string;
let projectC1Id: string;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  viewer = await makeUser("viewer");

  propertyA = await createProperty(admin.actor, {
    name: `Unified Oak ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Unified Lake ${randomUUID().slice(0, 6)}`,
    kind: "rental",
  });
  propertyC = await createProperty(admin.actor, {
    name: `Unified Pine ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id, propertyC.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyB.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");

  const roomA1 = await createRoom(admin.actor, propertyA.id, { name: "Kitchen" });
  const roomB1 = await createRoom(admin.actor, propertyB.id, { name: "Kitchen" });
  roomA1Id = roomA1.id;
  roomB1Id = roomB1.id;

  const itemA1 = await createItem(admin.actor, propertyA.id, { name: "Oak Kitchen Mixer" });
  const itemA2 = await createItem(admin.actor, propertyA.id, { name: "Oak Unlinked Table" });
  const itemB1 = await createItem(admin.actor, propertyB.id, { name: "Lake Kitchen Mixer" });
  const itemC1 = await createItem(admin.actor, propertyC.id, { name: "Pine Kitchen Sink" });
  itemA1Id = itemA1.id;
  itemA2Id = itemA2.id;
  itemB1Id = itemB1.id;
  itemC1Id = itemC1.id;
  await linkItemRoom(admin.actor, itemA1.id, { roomId: roomA1Id });
  await linkItemRoom(admin.actor, itemB1.id, { roomId: roomB1Id });

  const projectA1 = await createProject(admin.actor, propertyA.id, {
    name: "Oak Kitchen Remodel",
  });
  const projectA2 = await createProject(admin.actor, propertyA.id, {
    name: "Oak Archived Plan",
  });
  const projectB1 = await createProject(admin.actor, propertyB.id, {
    name: "Lake Kitchen Refresh",
  });
  const projectC1 = await createProject(admin.actor, propertyC.id, {
    name: "Pine Kitchen Plan",
  });
  projectA1Id = projectA1.id;
  projectA2Id = projectA2.id;
  projectB1Id = projectB1.id;
  projectC1Id = projectC1.id;
  await createRoomProjectLink(admin.actor, roomA1Id, { projectId: projectA1Id });
  await createRoomProjectLink(admin.actor, roomB1Id, { projectId: projectB1Id });
  await archiveProject(admin.actor, projectA2Id);
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("unified item list for an actor", () => {
  it("returns every accessible item with ownership metadata by default", async () => {
    const result = await listItemsForActor(owner.actor);
    expect(result.rows.map((row) => row.name).sort()).toEqual([
      "Lake Kitchen Mixer",
      "Oak Kitchen Mixer",
      "Oak Unlinked Table",
    ]);
    expect(result.total).toBe(3);
    expect(result.rows.every((row) => Boolean(row.propertyId) && Boolean(row.propertyName))).toBe(
      true,
    );
    expect(result.rows.find((row) => row.id === itemA1Id)?.roomNames).toEqual(["Kitchen"]);
    expect(result.rows.find((row) => row.id === itemA1Id)?.propertySlug).toBe(propertyA.slug);
    expect(result.propertyCounts).toMatchObject({
      [propertyA.id]: 2,
      [propertyB.id]: 1,
    });
  });

  it("narrows independently by place and by room", async () => {
    const byPlaceA = await listItemsForActor(owner.actor, { propertyId: propertyA.id });
    expect(byPlaceA.rows.map((row) => row.id).sort()).toEqual([itemA1Id, itemA2Id].sort());
    expect(byPlaceA.total).toBe(2);

    const byPlaceB = await listItemsForActor(owner.actor, { propertyId: propertyB.id });
    expect(byPlaceB.rows.map((row) => row.id)).toEqual([itemB1Id]);

    const byRoom = await listItemsForActor(owner.actor, { roomId: roomA1Id });
    expect(byRoom.rows.map((row) => row.id)).toEqual([itemA1Id]);
    expect(byRoom.total).toBe(1);
  });

  it("combines place and room with AND semantics", async () => {
    const samePlace = await listItemsForActor(owner.actor, {
      propertyId: propertyA.id,
      roomId: roomA1Id,
    });
    expect(samePlace.rows.map((row) => row.id)).toEqual([itemA1Id]);

    const mismatchedPlace = await listItemsForActor(owner.actor, {
      propertyId: propertyB.id,
      roomId: roomA1Id,
    });
    expect(mismatchedPlace.rows).toEqual([]);
    expect(mismatchedPlace.total).toBe(0);
  });

  it("never returns items from places the actor cannot read", async () => {
    const ownerResult = await listItemsForActor(owner.actor);
    expect(ownerResult.rows.some((row) => row.id === itemC1Id)).toBe(false);
    const viewerResult = await listItemsForActor(viewer.actor);
    expect(viewerResult.rows.map((row) => row.propertyId)).toEqual([
      propertyA.id,
      propertyA.id,
    ]);
    const outsider = await makeUser("outsider");
    const outsiderResult = await listItemsForActor(outsider.actor);
    expect(outsiderResult.rows).toEqual([]);
  });

  it("honours token property scope on the unified list", async () => {
    const key = await createTokenKey(admin.actor, {
      name: `unified-items-${randomUUID().slice(0, 6)}`,
      scopes: ["read:all"],
      propertyId: propertyA.id,
    });
    const tokenActor = await verifyApiToken(key.token);
    expect(tokenActor).not.toBeNull();
    const result = await listItemsForActor(tokenActor as Actor);
    expect(result.rows.map((row) => row.propertyId)).toEqual([propertyA.id, propertyA.id]);
    expect(result.rows.some((row) => row.propertyId === propertyB.id)).toBe(false);
  });
});

describe("unified project list for an actor", () => {
  it("returns every accessible active project by default with ownership metadata", async () => {
    const result = await listProjectsForActor(owner.actor);
    expect(result.projects.map((project) => project.id).sort()).toEqual(
      [projectA1Id, projectB1Id].sort(),
    );
    expect(result.total).toBe(2);
    expect(
      result.projects.every((project) => Boolean(project.propertyId) && Boolean(project.propertyName)),
    ).toBe(true);
    expect(result.projects.find((project) => project.id === projectA1Id)?.roomNames).toEqual([
      "Kitchen",
    ]);
    expect(result.projects.some((project) => project.id === projectC1Id)).toBe(false);
    expect(result.propertyCounts).toMatchObject({
      [propertyA.id]: 1,
      [propertyB.id]: 1,
    });

    const withArchived = await listProjectsForActor(owner.actor, { includeArchived: true });
    expect(withArchived.projects.map((project) => project.id)).toContain(projectA2Id);
  });

  it("narrows independently by place and room and combines them with AND", async () => {
    const placeA = await listProjectsForActor(owner.actor, { propertyId: propertyA.id });
    expect(placeA.projects.map((project) => project.id)).toEqual([projectA1Id]);

    const placeB = await listProjectsForActor(owner.actor, { propertyId: propertyB.id });
    expect(placeB.projects.map((project) => project.id)).toEqual([projectB1Id]);

    const roomA = await listProjectsForActor(owner.actor, { roomId: roomA1Id });
    expect(roomA.projects.map((project) => project.id)).toEqual([projectA1Id]);

    const mismatch = await listProjectsForActor(owner.actor, {
      propertyId: propertyB.id,
      roomId: roomA1Id,
    });
    expect(mismatch.projects).toEqual([]);
    expect(mismatch.total).toBe(0);
  });

  it("keeps viewer and token scope permissions intact", async () => {
    const viewerResult = await listProjectsForActor(viewer.actor);
    expect(viewerResult.projects.map((project) => project.propertyId)).toEqual([propertyA.id]);

    const key = await createTokenKey(admin.actor, {
      name: `unified-projects-${randomUUID().slice(0, 6)}`,
      scopes: ["read:all"],
      propertyId: propertyA.id,
    });
    const tokenActor = await verifyApiToken(key.token);
    expect(tokenActor).not.toBeNull();
    const tokenResult = await listProjectsForActor(tokenActor as Actor);
    expect(tokenResult.projects.map((project) => project.id)).toEqual([projectA1Id]);
  });
});
