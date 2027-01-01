import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { itemRoomLinks } from "@/server/db/schema/inventory";
import { properties, propertyMembers, apiTokens } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createTokenKey } from "@/server/services/tokens";
import { createItem } from "@/server/services/inventory/items";
import { archiveRoom, createRoom } from "@/server/services/rooms";
import {
  GET as listItemRoomsRoute,
  POST as linkItemRoomRoute,
} from "@/app/api/v1/items/[itemId]/rooms/route";
import { DELETE as unlinkItemRoomRoute } from "@/app/api/v1/items/[itemId]/rooms/[linkId]/route";
import { GET as getItemRoute } from "@/app/api/v1/items/[itemId]/route";
import { GET as selectableRoomsRoute } from "@/app/api/v1/rooms/selectable/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

interface ApiResult {
  status: number;
  headers: Headers;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json: any;
  text: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `item-rooms-${label}-${randomUUID()}`;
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
    await db.delete(apiTokens).where(inArray(apiTokens.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.userId, createdUserIds));
    await db
      .update(properties)
      .set({ createdBy: null })
      .where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdUserIds.length = 0;
  createdPropertyIds.length = 0;
}

async function callJson<TParams extends Record<string, string>>(
  handler: (
    request: Request,
    context?: { params: Promise<TParams> },
  ) => Promise<Response>,
  method: string,
  url: string,
  token: string | null,
  body?: unknown,
  params?: TParams,
): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const request = new Request(`http://localhost${url}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const response = await handler(
    request,
    params ? { params: Promise.resolve(params) } : undefined,
  );
  const text = await response.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: response.status, headers: response.headers, json: json as any, text };
}

let admin: TestUser;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let memberB: TestUser;
let propertyA: Property;
let propertyB: Property;
let ownerWriteToken: string;
let editorWriteToken: string;
let viewerReadToken: string;
let outsiderWriteToken: string;
let memberBWriteToken: string;
let kitchenRoomId: string;
let spareRoomId: string;
let atticRoomId: string;
let archivedRoomId: string;
let itemId: string;
let bareItemId: string;
let unlinkItemId: string;
let otherItemId: string;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");
  memberB = await makeUser("memberb");

  propertyA = await createProperty(admin.actor, {
    name: `Item Rooms A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Item Rooms B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  await addMember(admin.actor, propertyB.id, memberB.id, "owner");

  ownerWriteToken = (
    await createTokenKey(owner.actor, { name: "item-rooms-owner-write", scopes: ["read", "write"] })
  ).token;
  editorWriteToken = (
    await createTokenKey(editor.actor, { name: "item-rooms-editor-write", scopes: ["read", "write"] })
  ).token;
  viewerReadToken = (
    await createTokenKey(viewer.actor, { name: "item-rooms-viewer-read", scopes: ["read"] })
  ).token;
  outsiderWriteToken = (
    await createTokenKey(outsider.actor, {
      name: "item-rooms-outsider-write",
      scopes: ["read", "write"],
    })
  ).token;
  memberBWriteToken = (
    await createTokenKey(memberB.actor, { name: "item-rooms-memberb-write", scopes: ["read", "write"] })
  ).token;

  const kitchen = await createRoom(owner.actor, propertyA.id, {
    name: "Kitchen",
    roomType: "kitchen",
    notes: "South-facing window over the sink.",
    paintColor: "Sage",
    paintColorHex: "#A7B39A",
    paintBrand: "Benjamin Moore",
    paintFinish: "Eggshell",
    paintCode: "OC-123",
  });
  kitchenRoomId = kitchen.id;

  const spare = await createRoom(editor.actor, propertyA.id, {
    name: "Spare room",
    roomType: "bedroom",
  });
  spareRoomId = spare.id;

  const attic = await createRoom(memberB.actor, propertyB.id, {
    name: "Attic",
    roomType: "attic",
  });
  atticRoomId = attic.id;

  const archived = await createRoom(owner.actor, propertyA.id, {
    name: "Old den",
    roomType: "office",
  });
  await archiveRoom(owner.actor, archived.id);
  archivedRoomId = archived.id;

  itemId = (
    await createItem(editor.actor, propertyA.id, {
      name: "Sage wall paint",
      condition: "good",
      status: "owned",
      quantity: 1,
    })
  ).id;
  bareItemId = (
    await createItem(editor.actor, propertyA.id, {
      name: "Spare room curtain rod",
      condition: "good",
      status: "owned",
      quantity: 1,
    })
  ).id;
  unlinkItemId = (
    await createItem(editor.actor, propertyA.id, {
      name: "Kitchen cabinet handle",
      condition: "good",
      status: "owned",
      quantity: 1,
    })
  ).id;
  otherItemId = (
    await createItem(editor.actor, propertyA.id, {
      name: "Kitchen drawer runner",
      condition: "good",
      status: "owned",
      quantity: 1,
    })
  ).id;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("inventory selection of catalog rooms", () => {
  it("persists a selected catalog room and exposes its key details", async () => {
    const linked = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${itemId}/rooms`,
      ownerWriteToken,
      { roomId: kitchenRoomId },
      { itemId },
    );
    expect(linked.status).toBe(201);
    expect(linked.json.room).toMatchObject({
      roomId: kitchenRoomId,
      name: "Kitchen",
      roomType: "kitchen",
      paintColor: "Sage",
      paintColorHex: "#A7B39A",
      paintBrand: "Benjamin Moore",
      paintFinish: "Eggshell",
      paintCode: "OC-123",
      archived: false,
    });

    const listed = await callJson(
      listItemRoomsRoute,
      "GET",
      `/api/v1/items/${itemId}/rooms`,
      viewerReadToken,
      undefined,
      { itemId },
    );
    expect(listed.status).toBe(200);
    expect(listed.json.total).toBe(1);
    expect(listed.json.rooms[0]).toMatchObject({
      id: linked.json.room.id,
      roomId: kitchenRoomId,
      name: "Kitchen",
      paintColor: "Sage",
    });

    const fetched = await callJson(
      getItemRoute,
      "GET",
      `/api/v1/items/${itemId}`,
      viewerReadToken,
      undefined,
      { itemId },
    );
    expect(fetched.status).toBe(200);
    expect(fetched.json.item.id).toBe(itemId);
    expect(fetched.json.roomLinks).toHaveLength(1);
    expect(fetched.json.roomLinks[0].roomId).toBe(kitchenRoomId);

    const rows = await db
      .select({ id: itemRoomLinks.id, roomId: itemRoomLinks.roomId })
      .from(itemRoomLinks)
      .where(eq(itemRoomLinks.itemId, itemId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.roomId).toBe(kitchenRoomId);
  });

  it("prevents duplicate, invalid, archived, and foreign room links", async () => {
    const firstLink = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${bareItemId}/rooms`,
      ownerWriteToken,
      { roomId: kitchenRoomId },
      { itemId: bareItemId },
    );
    expect(firstLink.status).toBe(201);

    const duplicate = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${bareItemId}/rooms`,
      editorWriteToken,
      { roomId: kitchenRoomId },
      { itemId: bareItemId },
    );
    expect(duplicate.status).toBe(409);
    expect(duplicate.json.error.message).toContain("already linked");

    const rowsAfterDuplicate = await db
      .select({ id: itemRoomLinks.id })
      .from(itemRoomLinks)
      .where(
        and(eq(itemRoomLinks.itemId, bareItemId), eq(itemRoomLinks.roomId, kitchenRoomId)),
      );
    expect(rowsAfterDuplicate).toHaveLength(1);

    await expect(
      db.insert(itemRoomLinks).values({
        propertyId: propertyA.id,
        itemId: bareItemId,
        roomId: kitchenRoomId,
      }),
    ).rejects.toThrow();

    const missingRoom = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${bareItemId}/rooms`,
      ownerWriteToken,
      { roomId: randomUUID() },
      { itemId: bareItemId },
    );
    expect(missingRoom.status).toBe(400);
    expect(missingRoom.json.error.message).toContain("design catalog");

    const malformedRoom = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${bareItemId}/rooms`,
      ownerWriteToken,
      { roomId: "not-a-room" },
      { itemId: bareItemId },
    );
    expect(malformedRoom.status).toBe(400);

    const foreignRoom = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${bareItemId}/rooms`,
      ownerWriteToken,
      { roomId: atticRoomId },
      { itemId: bareItemId },
    );
    expect(foreignRoom.status).toBe(400);
    expect(foreignRoom.json.error.message).toContain("design catalog");

    const archived = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${bareItemId}/rooms`,
      ownerWriteToken,
      { roomId: archivedRoomId },
      { itemId: bareItemId },
    );
    expect(archived.status).toBe(400);

    const viewerWrite = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${bareItemId}/rooms`,
      viewerReadToken,
      { roomId: spareRoomId },
      { itemId: bareItemId },
    );
    expect(viewerWrite.status).toBe(403);

    const outsider = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${bareItemId}/rooms`,
      outsiderWriteToken,
      { roomId: spareRoomId },
      { itemId: bareItemId },
    );
    expect(outsider.status).toBe(404);
  });

  it("handles catalog rooms with missing optional details without failing", async () => {
    const linked = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${bareItemId}/rooms`,
      ownerWriteToken,
      { roomId: spareRoomId },
      { itemId: bareItemId },
    );
    expect(linked.status).toBe(201);
    expect(linked.json.room).toMatchObject({
      roomId: spareRoomId,
      name: "Spare room",
      roomType: "bedroom",
      paintColor: null,
      paintColorHex: null,
      paintBrand: null,
      paintFinish: null,
      paintCode: null,
    });

    const listed = await callJson(
      listItemRoomsRoute,
      "GET",
      `/api/v1/items/${bareItemId}/rooms`,
      viewerReadToken,
      undefined,
      { itemId: bareItemId },
    );
    expect(listed.status).toBe(200);
    const spare = listed.json.rooms.find(
      (room: { roomId: string }) => room.roomId === spareRoomId,
    );
    expect(spare).toMatchObject({
      name: "Spare room",
      paintColor: null,
      paintColorHex: null,
      paintBrand: null,
      paintFinish: null,
      paintCode: null,
    });
  });

  it("supports the picker's house filter and room search", async () => {
    const allForOwner = await callJson(
      selectableRoomsRoute,
      "GET",
      "/api/v1/rooms/selectable",
      ownerWriteToken,
    );
    expect(allForOwner.status).toBe(200);
    expect(allForOwner.json.houses.map((house: { propertyId: string }) => house.propertyId)).toEqual([
      propertyA.id,
    ]);
    const names = allForOwner.json.houses[0].rooms.map((room: { name: string }) => room.name);
    expect(names).toContain("Kitchen");
    expect(names).toContain("Spare room");
    expect(names).not.toContain("Old den");
    expect(names).not.toContain("Attic");

    const houseB = await callJson(
      selectableRoomsRoute,
      "GET",
      `/api/v1/rooms/selectable?propertyId=${propertyB.id}`,
      memberBWriteToken,
    );
    expect(houseB.status).toBe(200);
    expect(houseB.json.houses).toHaveLength(1);
    expect(houseB.json.houses[0].rooms.map((room: { name: string }) => room.name)).toEqual([
      "Attic",
    ]);

    const byName = await callJson(
      selectableRoomsRoute,
      "GET",
      "/api/v1/rooms/selectable?search=kit",
      ownerWriteToken,
    );
    expect(byName.status).toBe(200);
    expect(byName.json.houses[0].rooms).toHaveLength(1);
    expect(byName.json.houses[0].rooms[0].name).toBe("Kitchen");

    const byPaint = await callJson(
      selectableRoomsRoute,
      "GET",
      "/api/v1/rooms/selectable?search=sage",
      ownerWriteToken,
    );
    expect(byPaint.status).toBe(200);
    expect(byPaint.json.houses[0].rooms.map((room: { name: string }) => room.name)).toEqual([
      "Kitchen",
    ]);

    const wrongHouse = await callJson(
      selectableRoomsRoute,
      "GET",
      `/api/v1/rooms/selectable?propertyId=${propertyB.id}`,
      ownerWriteToken,
    );
    expect(wrongHouse.status).toBe(403);
  });

  it("unlinks the selected room and rejects links from another item", async () => {
    const linked = await callJson(
      linkItemRoomRoute,
      "POST",
      `/api/v1/items/${unlinkItemId}/rooms`,
      ownerWriteToken,
      { roomId: kitchenRoomId },
      { itemId: unlinkItemId },
    );
    expect(linked.status).toBe(201);
    const linkId = linked.json.room.id as string;

    const wrongItem = await callJson(
      unlinkItemRoomRoute,
      "DELETE",
      `/api/v1/items/${otherItemId}/rooms/${linkId}`,
      ownerWriteToken,
      undefined,
      { itemId: otherItemId, linkId },
    );
    expect(wrongItem.status).toBe(404);

    const missingLink = await callJson(
      unlinkItemRoomRoute,
      "DELETE",
      `/api/v1/items/${unlinkItemId}/rooms/${randomUUID()}`,
      ownerWriteToken,
      undefined,
      { itemId: unlinkItemId, linkId: randomUUID() },
    );
    expect(missingLink.status).toBe(404);

    const viewerDelete = await callJson(
      unlinkItemRoomRoute,
      "DELETE",
      `/api/v1/items/${unlinkItemId}/rooms/${linkId}`,
      viewerReadToken,
      undefined,
      { itemId: unlinkItemId, linkId },
    );
    expect(viewerDelete.status).toBe(403);

    const removed = await callJson(
      unlinkItemRoomRoute,
      "DELETE",
      `/api/v1/items/${unlinkItemId}/rooms/${linkId}`,
      ownerWriteToken,
      undefined,
      { itemId: unlinkItemId, linkId },
    );
    expect(removed.status).toBe(200);

    const listed = await callJson(
      listItemRoomsRoute,
      "GET",
      `/api/v1/items/${unlinkItemId}/rooms`,
      viewerReadToken,
      undefined,
      { itemId: unlinkItemId },
    );
    expect(listed.status).toBe(200);
    expect(listed.json.rooms).toHaveLength(0);

    const repeat = await callJson(
      unlinkItemRoomRoute,
      "DELETE",
      `/api/v1/items/${unlinkItemId}/rooms/${linkId}`,
      ownerWriteToken,
      undefined,
      { itemId: unlinkItemId, linkId },
    );
    expect(repeat.status).toBe(404);
  });
});
