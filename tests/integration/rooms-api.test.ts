import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { properties, propertyMembers, apiTokens } from "@/server/db/schema/properties";
import { roomMediaAssets, rooms } from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createProject } from "@/server/services/projects";
import { createTokenKey } from "@/server/services/tokens";
import {
  storedFileExists,
} from "@/server/storage/files";
import {
  GET as listRoomsRoute,
  POST as createRoomRoute,
} from "@/app/api/v1/properties/[propertyId]/rooms/route";
import {
  DELETE as deleteRoomRoute,
  GET as getRoomRoute,
  PATCH as updateRoomRoute,
} from "@/app/api/v1/rooms/[roomId]/route";
import {
  GET as listEntriesRoute,
  POST as createEntryRoute,
} from "@/app/api/v1/rooms/[roomId]/design-entries/route";
import {
  DELETE as deleteEntryRoute,
  GET as getEntryRoute,
  PATCH as updateEntryRoute,
} from "@/app/api/v1/design-entries/[entryId]/route";
import {
  GET as listMediaRoute,
  POST as uploadMediaRoute,
} from "@/app/api/v1/rooms/[roomId]/media/route";
import {
  DELETE as deleteMediaRoute,
  GET as getMediaRoute,
  PATCH as updateMediaRoute,
} from "@/app/api/v1/rooms/[roomId]/media/[mediaId]/route";
import { GET as mediaContentRoute } from "@/app/api/v1/rooms/[roomId]/media/[mediaId]/content/route";
import { GET as mediaThumbnailRoute } from "@/app/api/v1/rooms/[roomId]/media/[mediaId]/thumbnail/route";
import {
  GET as listLinksRoute,
  POST as createLinkRoute,
} from "@/app/api/v1/rooms/[roomId]/projects/route";
import { DELETE as deleteLinkRoute } from "@/app/api/v1/rooms/[roomId]/projects/[linkId]/route";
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
  const id = `rooms-${label}-${randomUUID()}`;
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
    const mediaRows = await db
      .select({
        storageKey: roomMediaAssets.storageKey,
        thumbnailStorageKey: roomMediaAssets.thumbnailStorageKey,
      })
      .from(roomMediaAssets)
      .where(inArray(roomMediaAssets.propertyId, createdPropertyIds));
    for (const row of mediaRows) {
      await rm(path.resolve(config.UPLOAD_DIR, row.storageKey), { force: true }).catch(
        () => undefined,
      );
      if (row.thumbnailStorageKey) {
        await rm(path.resolve(config.UPLOAD_DIR, row.thumbnailStorageKey), {
          force: true,
        }).catch(() => undefined);
      }
    }
    for (const propertyId of createdPropertyIds) {
      await rm(path.resolve(config.UPLOAD_DIR, propertyId), {
        recursive: true,
        force: true,
      }).catch(() => undefined);
    }
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(apiTokens).where(inArray(apiTokens.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.userId, createdUserIds));
    await db.update(properties).set({ createdBy: null }).where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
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

async function uploadMedia(
  roomId: string,
  token: string | null,
  fields: Record<string, string>,
  file: File | null,
): Promise<ApiResult> {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  if (file) form.append("file", file);
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const request = new Request(`http://localhost/api/v1/rooms/${roomId}/media`, {
    method: "POST",
    headers,
    body: form,
  });
  const response = await uploadMediaRoute(request, {
    params: Promise.resolve({ roomId }),
  });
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
let ownerReadToken: string;
let outsiderWriteToken: string;
let memberBWriteToken: string;
let projectAId: string;
let projectBId: string;
let pngBytes: Buffer;
let roomAId: string;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");
  memberB = await makeUser("memberb");

  propertyA = await createProperty(admin.actor, {
    name: `Rooms A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Rooms B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  await addMember(admin.actor, propertyB.id, memberB.id, "owner");

  ownerWriteToken = (
    await createTokenKey(owner.actor, { name: "rooms-owner-write", scopes: ["read", "write"] })
  ).token;
  ownerReadToken = (
    await createTokenKey(owner.actor, { name: "rooms-owner-read", scopes: ["read"] })
  ).token;
  editorWriteToken = (
    await createTokenKey(editor.actor, { name: "rooms-editor-write", scopes: ["read", "write"] })
  ).token;
  viewerReadToken = (
    await createTokenKey(viewer.actor, { name: "rooms-viewer-read", scopes: ["read"] })
  ).token;
  outsiderWriteToken = (
    await createTokenKey(outsider.actor, { name: "rooms-outsider-write", scopes: ["read", "write"] })
  ).token;
  memberBWriteToken = (
    await createTokenKey(memberB.actor, { name: "rooms-memberb-write", scopes: ["read", "write"] })
  ).token;

  const projectA = await createProject(editor.actor, propertyA.id, { name: "Kitchen refresh" });
  const projectB = await createProject(memberB.actor, propertyB.id, { name: "Attic conversion" });
  projectAId = projectA.id;
  projectBId = projectB.id;

  pngBytes = await sharp({
    create: {
      width: 320,
      height: 240,
      channels: 3,
      background: { r: 231, g: 220, b: 198 },
    },
  })
    .png()
    .toBuffer();

  const created = await callJson(
    createRoomRoute,
    "POST",
    `/api/v1/properties/${propertyA.id}/rooms`,
    ownerWriteToken,
    { name: "Kitchen", roomType: "kitchen" },
    { propertyId: propertyA.id },
  );
  expect(created.status).toBe(201);
  roomAId = created.json.room.id;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("room catalog API CRUD and validation", () => {
  it("creates, reads, updates, lists, and archives rooms", async () => {
    const invalidName = await callJson(
      createRoomRoute,
      "POST",
      `/api/v1/properties/${propertyA.id}/rooms`,
      ownerWriteToken,
      { name: "", roomType: "kitchen" },
      { propertyId: propertyA.id },
    );
    expect(invalidName.status).toBe(400);
    expect(invalidName.json.error.code).toBe("validation_error");
    expect(invalidName.json.error.issues.name).toBeTruthy();

    const invalidType = await callJson(
      createRoomRoute,
      "POST",
      `/api/v1/properties/${propertyA.id}/rooms`,
      ownerWriteToken,
      { name: "Sunroom", roomType: "conservatory" },
      { propertyId: propertyA.id },
    );
    expect(invalidType.status).toBe(400);
    expect(invalidType.json.error.issues.roomType).toBeTruthy();

    const invalidHex = await callJson(
      createRoomRoute,
      "POST",
      `/api/v1/properties/${propertyA.id}/rooms`,
      ownerWriteToken,
      { name: "Sunroom", roomType: "other", paintColorHex: "sage" },
      { propertyId: propertyA.id },
    );
    expect(invalidHex.status).toBe(400);
    expect(invalidHex.json.error.issues.paintColorHex).toBeTruthy();

    const created = await callJson(
      createRoomRoute,
      "POST",
      `/api/v1/properties/${propertyA.id}/rooms`,
      ownerWriteToken,
      {
        name: "Reading nook",
        roomType: "living_room",
        notes: "Window seat refresh",
        paintColor: "Sage",
        paintColorHex: "#A7B39A",
        paintBrand: "Benjamin Moore",
        paintFinish: "Eggshell",
        paintCode: "OC-123",
      },
      { propertyId: propertyA.id },
    );
    expect(created.status).toBe(201);
    const nook = created.json.room;
    expect(nook.paintColorHex).toBe("#A7B39A");
    expect(nook.propertyId).toBe(propertyA.id);

    const listed = await callJson(
      listRoomsRoute,
      "GET",
      `/api/v1/properties/${propertyA.id}/rooms?search=nook`,
      viewerReadToken,
      undefined,
      { propertyId: propertyA.id },
    );
    expect(listed.status).toBe(200);
    expect(listed.json.rooms).toHaveLength(1);
    expect(listed.json.rooms[0].id).toBe(nook.id);

    const invalidListType = await callJson(
      listRoomsRoute,
      "GET",
      `/api/v1/properties/${propertyA.id}/rooms?roomType=bogus`,
      viewerReadToken,
      undefined,
      { propertyId: propertyA.id },
    );
    expect(invalidListType.status).toBe(400);
    expect(invalidListType.json.error.issues.roomType).toBeTruthy();

    const outsiderList = await callJson(
      listRoomsRoute,
      "GET",
      `/api/v1/properties/${propertyA.id}/rooms`,
      outsiderWriteToken,
      undefined,
      { propertyId: propertyA.id },
    );
    expect(outsiderList.status).toBe(404);

    const viewerUpdate = await callJson(
      updateRoomRoute,
      "PATCH",
      `/api/v1/rooms/${nook.id}`,
      ownerReadToken,
      { notes: "Nope" },
      { roomId: nook.id },
    );
    expect(viewerUpdate.status).toBe(403);

    const updated = await callJson(
      updateRoomRoute,
      "PATCH",
      `/api/v1/rooms/${nook.id}`,
      editorWriteToken,
      { notes: "Built-in bench and wool cushion", paintCode: "OC-456" },
      { roomId: nook.id },
    );
    expect(updated.status).toBe(200);
    expect(updated.json.room.notes).toBe("Built-in bench and wool cushion");
    expect(updated.json.room.paintCode).toBe("OC-456");

    const emptyUpdate = await callJson(
      updateRoomRoute,
      "PATCH",
      `/api/v1/rooms/${nook.id}`,
      editorWriteToken,
      {},
      { roomId: nook.id },
    );
    expect(emptyUpdate.status).toBe(400);

    const detail = await callJson(
      getRoomRoute,
      "GET",
      `/api/v1/rooms/${nook.id}`,
      viewerReadToken,
      undefined,
      { roomId: nook.id },
    );
    expect(detail.status).toBe(200);
    expect(detail.json.room.id).toBe(nook.id);
    expect(detail.json.room.designEntries).toEqual([]);
    expect(detail.json.room.inspirationPhotos).toEqual([]);
    expect(detail.json.room.otherPhotos).toEqual([]);
    expect(detail.json.room.projectLinks).toEqual([]);

    const archived = await callJson(
      deleteRoomRoute,
      "DELETE",
      `/api/v1/rooms/${nook.id}`,
      editorWriteToken,
      undefined,
      { roomId: nook.id },
    );
    expect(archived.status).toBe(200);

    const afterArchive = await callJson(
      getRoomRoute,
      "GET",
      `/api/v1/rooms/${nook.id}`,
      viewerReadToken,
      undefined,
      { roomId: nook.id },
    );
    expect(afterArchive.status).toBe(404);
  });

  it("handles design entry CRUD and validation", async () => {
    const missingTitle = await callJson(
      createEntryRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/design-entries`,
      editorWriteToken,
      { description: "No title" },
      { roomId: roomAId },
    );
    expect(missingTitle.status).toBe(400);
    expect(missingTitle.json.error.issues.title).toBeTruthy();

    const badStatus = await callJson(
      createEntryRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/design-entries`,
      editorWriteToken,
      { title: "Repaint", status: "someday" },
      { roomId: roomAId },
    );
    expect(badStatus.status).toBe(400);
    expect(badStatus.json.error.issues.status).toBeTruthy();

    const badProject = await callJson(
      createEntryRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/design-entries`,
      editorWriteToken,
      { title: "Repaint", projectId: projectBId },
      { roomId: roomAId },
    );
    expect(badProject.status).toBe(400);
    expect(badProject.json.error.issues.projectId).toBeTruthy();

    const created = await callJson(
      createEntryRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/design-entries`,
      editorWriteToken,
      {
        title: "Repaint upper cabinets",
        description: "Cream lacquer with soft-close hinges",
        status: "planned",
        projectId: projectAId,
      },
      { roomId: roomAId },
    );
    expect(created.status).toBe(201);
    const entry = created.json.designEntry;
    expect(entry.title).toBe("Repaint upper cabinets");
    expect(entry.status).toBe("planned");

    const listed = await callJson(
      listEntriesRoute,
      "GET",
      `/api/v1/rooms/${roomAId}/design-entries?status=planned`,
      viewerReadToken,
      undefined,
      { roomId: roomAId },
    );
    expect(listed.status).toBe(200);
    expect(listed.json.designEntries.map((row: { id: string }) => row.id)).toContain(
      entry.id,
    );

    const fetched = await callJson(
      getEntryRoute,
      "GET",
      `/api/v1/design-entries/${entry.id}`,
      viewerReadToken,
      undefined,
      { entryId: entry.id },
    );
    expect(fetched.status).toBe(200);
    expect(fetched.json.designEntry.id).toBe(entry.id);

    const updated = await callJson(
      updateEntryRoute,
      "PATCH",
      `/api/v1/design-entries/${entry.id}`,
      editorWriteToken,
      { status: "in_progress", description: "Sanding doors this weekend" },
      { entryId: entry.id },
    );
    expect(updated.status).toBe(200);
    expect(updated.json.designEntry.status).toBe("in_progress");

    const archived = await callJson(
      deleteEntryRoute,
      "DELETE",
      `/api/v1/design-entries/${entry.id}`,
      editorWriteToken,
      undefined,
      { entryId: entry.id },
    );
    expect(archived.status).toBe(200);

    const afterArchive = await callJson(
      getEntryRoute,
      "GET",
      `/api/v1/design-entries/${entry.id}`,
      viewerReadToken,
      undefined,
      { entryId: entry.id },
    );
    expect(afterArchive.status).toBe(404);
  });
});

describe("room catalog media and project links", () => {
  it("uploads, lists, serves, and removes room photos with validation", async () => {
    const missingFile = await uploadMedia(roomAId, editorWriteToken, { category: "inspiration" }, null);
    expect(missingFile.status).toBe(400);
    expect(missingFile.json.error.issues.file).toBeTruthy();

    const badCategory = await uploadMedia(
      roomAId,
      editorWriteToken,
      { category: "moodboard" },
      new File([new Uint8Array(pngBytes)], "mood.png", { type: "image/png" }),
    );
    expect(badCategory.status).toBe(400);
    expect(badCategory.json.error.issues.category).toBeTruthy();

    const nonImage = await uploadMedia(
      roomAId,
      editorWriteToken,
      { category: "inspiration" },
      new File([new Uint8Array(Buffer.from("hello"))], "notes.txt", { type: "text/plain" }),
    );
    expect(nonImage.status).toBe(400);
    expect(nonImage.json.error.issues.file).toBeTruthy();

    const uploaded = await uploadMedia(
      roomAId,
      editorWriteToken,
      { category: "inspiration", caption: "Green cabinet inspiration" },
      new File([new Uint8Array(pngBytes)], "cabinets.png", { type: "image/png" }),
    );
    expect(uploaded.status).toBe(201);
    const photo = uploaded.json.media;
    expect(photo.category).toBe("inspiration");
    expect(photo.caption).toBe("Green cabinet inspiration");
    expect(photo.storageKey).toBeUndefined();
    expect(photo.thumbnailStorageKey).toBeUndefined();
    expect(photo.contentUrl).toContain(`/api/v1/rooms/${roomAId}/media/${photo.id}/content`);
    expect(photo.thumbnailUrl).toContain(`/api/v1/rooms/${roomAId}/media/${photo.id}/thumbnail`);

    const detail = await callJson(
      getRoomRoute,
      "GET",
      `/api/v1/rooms/${roomAId}`,
      viewerReadToken,
      undefined,
      { roomId: roomAId },
    );
    expect(detail.json.room.inspirationPhotos).toHaveLength(1);
    expect(detail.json.room.inspirationPhotos[0].storageKey).toBeUndefined();

    const content = await mediaContentRoute(
      new Request(
        `http://localhost/api/v1/rooms/${roomAId}/media/${photo.id}/content`,
        { headers: { authorization: `Bearer ${viewerReadToken}` } },
      ),
      { params: Promise.resolve({ roomId: roomAId, mediaId: photo.id }) },
    );
    expect(content.status).toBe(200);
    expect(content.headers.get("content-type")).toBe("image/png");
    expect(content.headers.get("x-content-type-options")).toBe("nosniff");

    const thumbnail = await mediaThumbnailRoute(
      new Request(
        `http://localhost/api/v1/rooms/${roomAId}/media/${photo.id}/thumbnail`,
        { headers: { authorization: `Bearer ${viewerReadToken}` } },
      ),
      { params: Promise.resolve({ roomId: roomAId, mediaId: photo.id }) },
    );
    expect(thumbnail.status).toBe(200);

    const outsiderContent = await mediaContentRoute(
      new Request(
        `http://localhost/api/v1/rooms/${roomAId}/media/${photo.id}/content`,
        { headers: { authorization: `Bearer ${outsiderWriteToken}` } },
      ),
      { params: Promise.resolve({ roomId: roomAId, mediaId: photo.id }) },
    );
    expect(outsiderContent.status).toBe(404);

    const mediaMeta = await callJson(
      getMediaRoute,
      "GET",
      `/api/v1/rooms/${roomAId}/media/${photo.id}`,
      viewerReadToken,
      undefined,
      { roomId: roomAId, mediaId: photo.id },
    );
    expect(mediaMeta.status).toBe(200);
    expect(mediaMeta.json.media.id).toBe(photo.id);

    const patched = await callJson(
      updateMediaRoute,
      "PATCH",
      `/api/v1/rooms/${roomAId}/media/${photo.id}`,
      editorWriteToken,
      { caption: "Updated caption" },
      { roomId: roomAId, mediaId: photo.id },
    );
    expect(patched.status).toBe(200);
    expect(patched.json.media.caption).toBe("Updated caption");

    const mediaRow = await db
      .select()
      .from(roomMediaAssets)
      .where(eq(roomMediaAssets.id, photo.id));
    const storedKey = mediaRow[0]!.storageKey;
    expect(await storedFileExists(storedKey)).toBe(true);

    const removed = await callJson(
      deleteMediaRoute,
      "DELETE",
      `/api/v1/rooms/${roomAId}/media/${photo.id}`,
      editorWriteToken,
      undefined,
      { roomId: roomAId, mediaId: photo.id },
    );
    expect(removed.status).toBe(200);
    expect(await storedFileExists(storedKey)).toBe(false);

    const listAfterDelete = await callJson(
      listMediaRoute,
      "GET",
      `/api/v1/rooms/${roomAId}/media`,
      viewerReadToken,
      undefined,
      { roomId: roomAId },
    );
    expect(listAfterDelete.status).toBe(200);
    expect(listAfterDelete.json.media).toHaveLength(0);

    const contentAfterDelete = await mediaContentRoute(
      new Request(
        `http://localhost/api/v1/rooms/${roomAId}/media/${photo.id}/content`,
        { headers: { authorization: `Bearer ${viewerReadToken}` } },
      ),
      { params: Promise.resolve({ roomId: roomAId, mediaId: photo.id }) },
    );
    expect(contentAfterDelete.status).toBe(404);
  });

  it("attaches, lists, deduplicates, and removes project links", async () => {
    const neither = await callJson(
      createLinkRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/projects`,
      editorWriteToken,
      { title: "Nothing" },
      { roomId: roomAId },
    );
    expect(neither.status).toBe(400);
    expect(neither.json.error.issues.form ?? neither.json.error.issues[""]).toBeTruthy();

    const both = await callJson(
      createLinkRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/projects`,
      editorWriteToken,
      { projectId: projectAId, url: "https://example.com/kitchen" },
      { roomId: roomAId },
    );
    expect(both.status).toBe(400);

    const badUrl = await callJson(
      createLinkRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/projects`,
      editorWriteToken,
      { url: "javascript:alert(1)" },
      { roomId: roomAId },
    );
    expect(badUrl.status).toBe(400);
    expect(badUrl.json.error.issues.url).toBeTruthy();

    const otherPropertyProject = await callJson(
      createLinkRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/projects`,
      editorWriteToken,
      { projectId: projectBId },
      { roomId: roomAId },
    );
    expect(otherPropertyProject.status).toBe(400);
    expect(otherPropertyProject.json.error.issues.projectId).toBeTruthy();

    const internal = await callJson(
      createLinkRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/projects`,
      editorWriteToken,
      { projectId: projectAId },
      { roomId: roomAId },
    );
    expect(internal.status).toBe(201);
    const internalLink = internal.json.projectLink;
    expect(internalLink.kind).toBe("internal");
    expect(internalLink.projectId).toBe(projectAId);
    expect(internalLink.projectName).toBe("Kitchen refresh");

    const duplicateInternal = await callJson(
      createLinkRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/projects`,
      editorWriteToken,
      { projectId: projectAId },
      { roomId: roomAId },
    );
    expect(duplicateInternal.status).toBe(409);

    const external = await callJson(
      createLinkRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/projects`,
      editorWriteToken,
      { url: "https://example.com/kitchen-board", title: "Kitchen board" },
      { roomId: roomAId },
    );
    expect(external.status).toBe(201);
    const externalLink = external.json.projectLink;
    expect(externalLink.kind).toBe("external");
    expect(externalLink.url).toBe("https://example.com/kitchen-board");

    const duplicateExternal = await callJson(
      createLinkRoute,
      "POST",
      `/api/v1/rooms/${roomAId}/projects`,
      editorWriteToken,
      { url: "https://example.com/kitchen-board" },
      { roomId: roomAId },
    );
    expect(duplicateExternal.status).toBe(409);

    const links = await callJson(
      listLinksRoute,
      "GET",
      `/api/v1/rooms/${roomAId}/projects`,
      viewerReadToken,
      undefined,
      { roomId: roomAId },
    );
    expect(links.status).toBe(200);
    expect(links.json.projectLinks).toHaveLength(2);

    const detail = await callJson(
      getRoomRoute,
      "GET",
      `/api/v1/rooms/${roomAId}`,
      viewerReadToken,
      undefined,
      { roomId: roomAId },
    );
    expect(detail.json.room.projectLinks).toHaveLength(2);

    const removed = await callJson(
      deleteLinkRoute,
      "DELETE",
      `/api/v1/rooms/${roomAId}/projects/${externalLink.id}`,
      editorWriteToken,
      undefined,
      { roomId: roomAId, linkId: externalLink.id },
    );
    expect(removed.status).toBe(200);

    const afterRemove = await callJson(
      listLinksRoute,
      "GET",
      `/api/v1/rooms/${roomAId}/projects`,
      viewerReadToken,
      undefined,
      { roomId: roomAId },
    );
    expect(afterRemove.json.projectLinks).toHaveLength(1);
  });
});

describe("inventory-selectable room lookup", () => {
  it("lists active catalog rooms grouped by accessible house with search and scoping", async () => {
    const roomB = await callJson(
      createRoomRoute,
      "POST",
      `/api/v1/properties/${propertyB.id}/rooms`,
      memberBWriteToken,
      { name: "Attic", roomType: "attic" },
      { propertyId: propertyB.id },
    );
    expect(roomB.status).toBe(201);

    const ownerSelectable = await callJson(
      selectableRoomsRoute,
      "GET",
      "/api/v1/rooms/selectable",
      ownerWriteToken,
    );
    expect(ownerSelectable.status).toBe(200);
    expect(ownerSelectable.json.houses.map((house: { propertyId: string }) => house.propertyId)).toEqual([
      propertyA.id,
    ]);
    const houseRooms = ownerSelectable.json.houses[0].rooms;
    expect(houseRooms.map((room: { name: string }) => room.name)).toContain("Kitchen");
    expect(houseRooms.some((room: { name: string }) => room.name === "Attic")).toBe(false);

    const filtered = await callJson(
      selectableRoomsRoute,
      "GET",
      "/api/v1/rooms/selectable?propertyId=" + propertyB.id,
      memberBWriteToken,
    );
    expect(filtered.status).toBe(200);
    expect(filtered.json.houses).toHaveLength(1);
    expect(filtered.json.houses[0].rooms[0].name).toBe("Attic");

    const unauthorizedFilter = await callJson(
      selectableRoomsRoute,
      "GET",
      "/api/v1/rooms/selectable?propertyId=" + propertyB.id,
      ownerWriteToken,
    );
    expect(unauthorizedFilter.status).toBe(404);

    const search = await callJson(
      selectableRoomsRoute,
      "GET",
      "/api/v1/rooms/selectable?search=kit",
      ownerWriteToken,
    );
    expect(search.status).toBe(200);
    expect(search.json.houses[0].rooms).toHaveLength(1);
    expect(search.json.houses[0].rooms[0].name).toBe("Kitchen");

    const archivedRoom = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(eq(rooms.propertyId, propertyA.id));
    expect(archivedRoom.length).toBeGreaterThan(0);
  });
});
