import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { attachments } from "@/server/db/schema/attachments";
import { user } from "@/server/db/schema/auth";
import { rooms } from "@/server/db/schema/rooms";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { auth } from "@/server/auth";
import { createCredentialUser } from "@/server/auth/users";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createProject } from "@/server/services/projects";
import { createItem, updateItem } from "@/server/services/inventory/items";
import { listAttachments } from "@/server/services/inventory/attachments";
import {
  archiveRoom,
  archiveRoomChange,
  createRoom,
  createRoomChange,
  getRoom,
  linkProjectToRoom,
  listRoomChanges,
  listRoomItems,
  listRoomProjects,
  listRooms,
  unlinkProjectFromRoom,
  updateRoom,
  updateRoomChange,
} from "@/server/services/rooms";
import { GET as listRoomsRoute, POST as createRoomRoute } from "@/app/api/v1/properties/[propertyId]/rooms/route";
import {
  DELETE as deleteRoomRoute,
  PATCH as updateRoomRoute,
} from "@/app/api/v1/rooms/[roomId]/route";
import { POST as linkProjectRoute } from "@/app/api/v1/rooms/[roomId]/projects/route";
import { POST as createChangeRoute } from "@/app/api/v1/rooms/[roomId]/changes/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `tr-${label}-${randomUUID()}`;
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
    name: `Willow Street ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Pine Cabin ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  await addMember(admin.actor, propertyB.id, editor.id, "editor");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("room design catalog", () => {
  it("creates and updates rooms with validation, audit, and access control", async () => {
    const room = await createRoom(editor.actor, propertyA.id, {
      name: "Guest room",
      roomType: "bedroom",
      notes: "Window seat dreams",
      paintColor: "Sage Smoke",
      paintColorHex: "#a7b39a",
      paintBrand: "Benjamin Moore",
      paintFinish: "Eggshell",
      paintCode: "OC-14",
    });
    expect(room.propertyId).toBe(propertyA.id);
    expect(room.roomType).toBe("bedroom");
    expect(room.paintColorHex).toBe("#A7B39A");

    const createdAudit = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityType, "room"), eq(auditEvents.entityId, room.id)));
    expect(createdAudit.some((event) => event.action === "room.create")).toBe(true);

    await expect(
      createRoom(editor.actor, propertyA.id, { name: "   " }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createRoom(editor.actor, propertyA.id, { name: "Hall", paintColorHex: "sage" }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createRoom(editor.actor, propertyA.id, { name: "Hall", roomType: "dungeon" }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createRoom(viewer.actor, propertyA.id, { name: "Viewer room" }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(listRooms(outsider.actor, propertyA.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getRoom(outsider.actor, room.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateRoom(viewer.actor, room.id, { name: "No" })).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    const updated = await updateRoom(editor.actor, room.id, {
      name: "Guest room",
      paintColor: "Warm White",
      paintColorHex: "#F2EADF",
      roomType: "office",
    });
    expect(updated.paintColor).toBe("Warm White");
    expect(updated.roomType).toBe("office");

    const updateAudit = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityType, "room"), eq(auditEvents.action, "room.update")));
    expect(updateAudit.length).toBeGreaterThanOrEqual(1);

    await archiveRoom(editor.actor, room.id);
    const listed = await listRooms(editor.actor, propertyA.id);
    expect(listed.some((row) => row.id === room.id)).toBe(false);
    await expect(getRoom(editor.actor, room.id)).rejects.toBeInstanceOf(NotFoundError);
    const archivedRow = await db.select().from(rooms).where(eq(rooms.id, room.id)).limit(1);
    expect(archivedRow[0]?.archivedAt).not.toBeNull();
  });

  it("tracks dreamed changes through their stages", async () => {
    const room = await createRoom(editor.actor, propertyA.id, { name: "Kitchen" });
    const project = await createProject(editor.actor, propertyA.id, { name: "Kitchen refresh" });
    const otherProject = await createProject(editor.actor, propertyB.id, { name: "Cabin work" });

    const change = await createRoomChange(editor.actor, room.id, {
      title: "Open shelving",
      description: "Oak shelves on the north wall",
      status: "dreaming",
      projectId: project.id,
    });
    expect(change.status).toBe("dreaming");

    await expect(
      createRoomChange(editor.actor, room.id, { title: "Bad stage", status: "someday" }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createRoomChange(editor.actor, room.id, { title: "Wrong project", projectId: otherProject.id }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createRoomChange(viewer.actor, room.id, { title: "Viewer idea" }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const changes = await listRoomChanges(viewer.actor, room.id);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.projectName).toBe("Kitchen refresh");

    const updated = await updateRoomChange(editor.actor, change.id, { status: "done" });
    expect(updated.status).toBe("done");
    const audit = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityType, "room_change"), eq(auditEvents.action, "room_change.update")));
    expect(audit.length).toBeGreaterThanOrEqual(1);

    await archiveRoomChange(editor.actor, change.id);
    expect(await listRoomChanges(editor.actor, room.id)).toHaveLength(0);
    await expect(listRoomChanges(outsider.actor, room.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("links and unlinks projects within the same property", async () => {
    const room = await createRoom(editor.actor, propertyA.id, { name: "Basement" });
    const project = await createProject(editor.actor, propertyA.id, { name: "Basement build-out" });
    const otherProject = await createProject(editor.actor, propertyB.id, { name: "Cabin repair" });

    const link = await linkProjectToRoom(editor.actor, room.id, project.id);
    expect(link.projectId).toBe(project.id);
    expect(link.projectName).toBe("Basement build-out");

    const duplicate = await linkProjectToRoom(editor.actor, room.id, project.id);
    expect(duplicate.linkId).toBe(link.linkId);

    const listed = await listRoomProjects(editor.actor, room.id);
    expect(listed).toHaveLength(1);

    await expect(linkProjectToRoom(editor.actor, room.id, otherProject.id)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(linkProjectToRoom(viewer.actor, room.id, project.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    await unlinkProjectFromRoom(editor.actor, room.id, project.id);
    expect(await listRoomProjects(editor.actor, room.id)).toHaveLength(0);
    await expect(unlinkProjectFromRoom(editor.actor, room.id, project.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("lets inventory items select a room from the same property", async () => {
    const room = await createRoom(editor.actor, propertyA.id, { name: "Guest room" });
    const otherRoom = await createRoom(editor.actor, propertyB.id, { name: "Cabin main room" });

    const item = await createItem(editor.actor, propertyA.id, {
      name: "Smoke detector",
      condition: "good",
      status: "owned",
      quantity: 1,
      roomId: room.id,
    });
    expect(item.roomId).toBe(room.id);

    const roomItems = await listRoomItems(viewer.actor, room.id);
    expect(roomItems.some((row) => row.id === item.id)).toBe(true);
    await expect(listRoomItems(outsider.actor, room.id)).rejects.toBeInstanceOf(NotFoundError);

    await expect(
      createItem(editor.actor, propertyA.id, {
        name: "Wrong room item",
        condition: "good",
        status: "owned",
        quantity: 1,
        roomId: otherRoom.id,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const cleared = await updateItem(editor.actor, item.id, { roomId: null });
    expect(cleared.roomId).toBeNull();
    expect(await listRoomItems(editor.actor, room.id)).toHaveLength(0);

    const reassigned = await updateItem(editor.actor, item.id, { roomId: room.id });
    expect(reassigned.roomId).toBe(room.id);
    await expect(
      updateItem(editor.actor, item.id, { roomId: otherRoom.id }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("counts room inspiration in the catalog and scopes room attachments", async () => {
    const room = await createRoom(editor.actor, propertyA.id, { name: "Attic studio" });
    const inspirationId = randomUUID();
    const photoId = randomUUID();

    await db.insert(attachments).values([
      {
        id: inspirationId,
        propertyId: propertyA.id,
        entityType: "room",
        entityId: room.id,
        kind: "inspiration",
        filename: "mood.svg",
        mimeType: "image/svg+xml",
        sizeBytes: 1200,
        storageKey: `test/${inspirationId}`,
        thumbnailStorageKey: `test/${inspirationId}.thumb`,
        uploadedBy: editor.id,
      },
      {
        id: photoId,
        propertyId: propertyA.id,
        entityType: "room",
        entityId: room.id,
        kind: "photo",
        filename: "today.svg",
        mimeType: "image/svg+xml",
        sizeBytes: 1400,
        storageKey: `test/${photoId}`,
        thumbnailStorageKey: `test/${photoId}.thumb`,
        uploadedBy: editor.id,
      },
    ]);

    const listed = await listRooms(viewer.actor, propertyA.id);
    const card = listed.find((row) => row.id === room.id);
    expect(card?.inspirationCount).toBe(1);
    expect(card?.fileCount).toBe(1);
    expect(card?.coverAttachmentId).toBe(inspirationId);

    const roomAttachments = await listAttachments(viewer.actor, {
      propertyId: propertyA.id,
      entityType: "room",
      entityId: room.id,
    });
    expect(roomAttachments).toHaveLength(2);
    await expect(
      listAttachments(outsider.actor, {
        propertyId: propertyA.id,
        entityType: "room",
        entityId: room.id,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("serves room catalog actions through the API with role checks", async () => {
    const routeEditorEmail = `tr-route-editor-${randomUUID()}@hearth.test`;
    const routeEditor = await createCredentialUser({
      email: routeEditorEmail,
      name: "Route Editor",
      password: "route-editor-password",
    });
    createdUserIds.push(routeEditor.id);
    await addMember(admin.actor, propertyA.id, routeEditor.id, "editor");

    const routeViewerEmail = `tr-route-viewer-${randomUUID()}@hearth.test`;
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

    const unauth = await listRoomsRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/rooms`),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(unauth.status).toBe(401);

    const createdResponse = await createRoomRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: editorCookie },
        body: JSON.stringify({
          name: "Route room",
          roomType: "bathroom",
          paintColor: "Tile White",
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(createdResponse.status).toBe(201);
    const createdBody = (await createdResponse.json()) as { room: { id: string; name: string } };
    expect(createdBody.room.name).toBe("Route room");

    const viewerPost = await createRoomRoute(
      new Request(`http://localhost:3000/api/v1/properties/${propertyA.id}/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: viewerCookie },
        body: JSON.stringify({ name: "Viewer room" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(viewerPost.status).toBe(403);

    const patched = await updateRoomRoute(
      new Request(`http://localhost:3000/api/v1/rooms/${createdBody.room.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: editorCookie },
        body: JSON.stringify({ paintFinish: "Satin" }),
      }),
      { params: Promise.resolve({ roomId: createdBody.room.id }) },
    );
    expect(patched.status).toBe(200);

    const changeResponse = await createChangeRoute(
      new Request(`http://localhost:3000/api/v1/rooms/${createdBody.room.id}/changes`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: editorCookie },
        body: JSON.stringify({ title: "New shower head" }),
      }),
      { params: Promise.resolve({ roomId: createdBody.room.id }) },
    );
    expect(changeResponse.status).toBe(201);

    const project = await createProject(editor.actor, propertyA.id, { name: "Bath refresh" });
    const linkResponse = await linkProjectRoute(
      new Request(`http://localhost:3000/api/v1/rooms/${createdBody.room.id}/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: editorCookie },
        body: JSON.stringify({ projectId: project.id }),
      }),
      { params: Promise.resolve({ roomId: createdBody.room.id }) },
    );
    expect(linkResponse.status).toBe(201);

    const archived = await deleteRoomRoute(
      new Request(`http://localhost:3000/api/v1/rooms/${createdBody.room.id}`, {
        method: "DELETE",
        headers: { cookie: editorCookie },
      }),
      { params: Promise.resolve({ roomId: createdBody.room.id }) },
    );
    expect(archived.status).toBe(200);
  });
});
