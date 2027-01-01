import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import { petFiles, pets } from "@/server/db/schema/pets";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { createTokenKey } from "@/server/services/tokens";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createPet } from "@/server/services/pets/pets";
import { createHealthRecord, getHealthRecord } from "@/server/services/pets/healthRecords";
import {
  readStoredFile,
  storedFileExists,
} from "@/server/storage/files";
import {
  GET as listFilesRoute,
  POST as uploadFileRoute,
} from "@/app/api/v1/pets/[petId]/files/route";
import {
  DELETE as deleteFileRoute,
  GET as getFileRoute,
  PATCH as patchFileRoute,
} from "@/app/api/v1/pets/[petId]/files/[fileId]/route";
import { GET as contentRoute } from "@/app/api/v1/pets/[petId]/files/[fileId]/content/route";
import { GET as thumbnailRoute } from "@/app/api/v1/pets/[petId]/files/[fileId]/thumbnail/route";
import { DELETE as deleteHealthRoute } from "@/app/api/v1/pets/[petId]/health-records/[recordId]/route";
import { DELETE as deletePetRoute } from "@/app/api/v1/pets/[petId]/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

type RouteHandler = (
  request: Request,
  context?: { params: Promise<Record<string, string>> },
) => Promise<Response>;

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];
const createdPetIds: string[] = [];
const fixtureDir = path.join(process.cwd(), "tests", "fixtures");

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t323f-${label}-${randomUUID()}`;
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
  if (createdPetIds.length > 0) {
    for (const petId of createdPetIds) {
      await rm(path.resolve(config.UPLOAD_DIR, "pets", petId), {
        recursive: true,
        force: true,
      }).catch(() => undefined);
    }
    await db.delete(pets).where(inArray(pets.id, createdPetIds));
  }
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(apiTokens).where(inArray(apiTokens.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
    await db.delete(account).where(inArray(account.userId, createdUserIds));
    await db.delete(session).where(inArray(session.userId, createdUserIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.userId, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdPetIds.length = 0;
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
}

let admin: TestUser;
let regular: TestUser;
let writeToken: string;
let readToken: string;
let adminToken: string;
let propertyToken: string;
let property: Property;
let petId: string;
let otherPetId: string;
let recordId: string;
let gpsJpegBytes: Buffer;
let pngBytes: Buffer;
let pdfBytes: Buffer;

async function makePet(name: string): Promise<string> {
  const pet = await createPet(regular.actor, { name, species: "dog" });
  createdPetIds.push(pet.id);
  return pet.id;
}

async function upload(
  targetPetId: string,
  token: string | null,
  fields: Record<string, string>,
  file: File | null,
) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  if (file) form.append("file", file);
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const request = new Request(`http://localhost/api/v1/pets/${targetPetId}/files`, {
    method: "POST",
    headers,
    body: form,
  });
  const response = await uploadFileRoute(request, {
    params: Promise.resolve({ petId: targetPetId }),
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
  return { status: response.status, headers: response.headers, json: json as any };
}

async function callJson(
  handler: RouteHandler,
  method: string,
  url: string,
  token: string | null,
  body?: unknown,
  params?: Record<string, string>,
) {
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

async function callBinary(
  handler: RouteHandler,
  targetPetId: string,
  fileId: string,
  token: string | null,
) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const request = new Request(
    `http://localhost/api/v1/pets/${targetPetId}/files/${fileId}/content`,
    { headers },
  );
  const response = await handler(request, {
    params: Promise.resolve({ petId: targetPetId, fileId }),
  });
  return response;
}

async function getFileRow(fileId: string) {
  const rows = await db.select().from(petFiles).where(eq(petFiles.id, fileId));
  return rows[0]!;
}

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  regular = await makeUser("regular");
  property = await createProperty(admin.actor, {
    name: `Pet File Property ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  createdPropertyIds.push(property.id);
  await addMember(admin.actor, property.id, regular.id, "owner");

  writeToken = (
    await createTokenKey(regular.actor, { name: "pfiles-write", scopes: ["read", "write"] })
  ).token;
  readToken = (
    await createTokenKey(regular.actor, { name: "pfiles-read", scopes: ["read"] })
  ).token;
  adminToken = (
    await createTokenKey(admin.actor, { name: "pfiles-admin", scopes: ["read", "write"] })
  ).token;
  propertyToken = (
    await createTokenKey(regular.actor, {
      name: "pfiles-property",
      scopes: ["read", "write"],
      propertyId: property.id,
    })
  ).token;

  petId = await makePet("File Pet");
  otherPetId = await makePet("Other File Pet");
  const record = await createHealthRecord(regular.actor, petId, {
    procedureType: "checkup",
    performedOn: "2026-01-05",
    notes: "Wellness",
  });
  recordId = record.id;

  gpsJpegBytes = await readFile(path.join(fixtureDir, "gps-photo.jpg"));
  pngBytes = await sharp({
    create: {
      width: 600,
      height: 400,
      channels: 3,
      background: { r: 240, g: 200, b: 160 },
    },
  })
    .png()
    .toBuffer();
  pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("pet file uploads, retrieval, and access control", () => {
  it("validates uploads and enforces tokens", async () => {
    const missingFile = await upload(petId, writeToken, { kind: "document" }, null);
    expect(missingFile.status).toBe(400);
    expect(missingFile.json.error.issues.file).toBeTruthy();

    const invalidKind = await upload(
      petId,
      writeToken,
      { kind: "spreadsheet" },
      new File([new Uint8Array(pdfBytes)], "a.pdf", { type: "application/pdf" }),
    );
    expect(invalidKind.status).toBe(400);
    expect(invalidKind.json.error.issues.kind).toBeTruthy();

    const photoText = await upload(
      petId,
      writeToken,
      { kind: "photo" },
      new File([new Uint8Array(Buffer.from("not an image"))], "a.txt", { type: "text/plain" }),
    );
    expect(photoText.status).toBe(400);
    expect(photoText.json.error.issues.file).toBeTruthy();

    const svg = await upload(
      petId,
      writeToken,
      { kind: "document" },
      new File([new Uint8Array(Buffer.from("<svg/>"))], "a.svg", { type: "image/svg+xml" }),
    );
    expect(svg.status).toBe(400);
    expect(svg.json.error.issues.file).toBeTruthy();

    const empty = await upload(
      petId,
      writeToken,
      { kind: "document" },
      new File([new Uint8Array(0)], "empty.pdf", { type: "application/pdf" }),
    );
    expect(empty.status).toBe(400);
    expect(empty.json.error.issues.file).toBeTruthy();

    const longCaption = await upload(
      petId,
      writeToken,
      { kind: "document", caption: "x".repeat(501) },
      new File([new Uint8Array(pdfBytes)], "a.pdf", { type: "application/pdf" }),
    );
    expect(longCaption.status).toBe(400);
    expect(longCaption.json.error.issues.caption).toBeTruthy();

    const maxBytes = config.MAX_UPLOAD_MB * 1024 * 1024;
    const oversized = await upload(
      petId,
      writeToken,
      { kind: "document" },
      new File([new Uint8Array(maxBytes + 1)], "big.pdf", { type: "application/pdf" }),
    );
    expect(oversized.status).toBe(400);
    expect(oversized.json.error.issues.file).toBeTruthy();

    const primaryWithRecord = await upload(
      petId,
      writeToken,
      { kind: "photo", healthRecordId: recordId, isPrimary: "true" },
      new File([new Uint8Array(gpsJpegBytes)], "gps.jpg", { type: "image/jpeg" }),
    );
    expect(primaryWithRecord.status).toBe(400);
    expect(primaryWithRecord.json.error.issues.isPrimary).toBeTruthy();

    const badRecord = await upload(
      petId,
      writeToken,
      { kind: "medical_record", healthRecordId: "nope" },
      new File([new Uint8Array(pdfBytes)], "a.pdf", { type: "application/pdf" }),
    );
    expect(badRecord.status).toBe(400);
    expect(badRecord.json.error.issues.healthRecordId).toBeTruthy();

    const wrongPetRecord = await upload(
      petId,
      writeToken,
      { kind: "medical_record", healthRecordId: recordId },
      new File([new Uint8Array(pdfBytes)], "a.pdf", { type: "application/pdf" }),
    );
    expect(wrongPetRecord.status).toBe(201);

    const otherRecord = await createHealthRecord(regular.actor, otherPetId, {
      procedureType: "checkup",
      performedOn: "2026-01-05",
    });
    const crossPetRecord = await upload(
      petId,
      writeToken,
      { kind: "medical_record", healthRecordId: otherRecord.id },
      new File([new Uint8Array(pdfBytes)], "b.pdf", { type: "application/pdf" }),
    );
    expect(crossPetRecord.status).toBe(404);

    const missingPet = await upload(randomUUID(), writeToken, { kind: "document" }, new File([new Uint8Array(pdfBytes)], "a.pdf", { type: "application/pdf" }));
    expect(missingPet.status).toBe(404);

    const noAuth = await upload(petId, null, { kind: "document" }, new File([new Uint8Array(pdfBytes)], "a.pdf", { type: "application/pdf" }));
    expect(noAuth.status).toBe(401);

    const readOnlyUpload = await upload(petId, readToken, { kind: "document" }, new File([new Uint8Array(pdfBytes)], "a.pdf", { type: "application/pdf" }));
    expect(readOnlyUpload.status).toBe(403);

    const propertyUpload = await upload(petId, propertyToken, { kind: "document" }, new File([new Uint8Array(pdfBytes)], "a.pdf", { type: "application/pdf" }));
    expect(propertyUpload.status).toBe(403);

    const created = await upload(
      petId,
      writeToken,
      { kind: "photo", caption: "  Sunbeam  " },
      new File([new Uint8Array(gpsJpegBytes)], "../../etc/passwd.jpg", { type: "image/jpeg" }),
    );
    expect(created.status).toBe(201);
    expect(created.json.file.filename).toBe("passwd.jpg");
    expect(created.json.file.caption).toBe("Sunbeam");
    expect(created.json.file.thumbnailUrl).toBeTruthy();

    const propertyList = await callJson(
      listFilesRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/files`,
      propertyToken,
      undefined,
      { petId },
    );
    expect(propertyList.status).toBe(403);

    const readContent = await callBinary(contentRoute as unknown as RouteHandler, petId, created.json.file.id, readToken);
    expect(readContent.status).toBe(200);

    const badKind = await callJson(
      listFilesRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/files?kind=bogus`,
      writeToken,
      undefined,
      { petId },
    );
    expect(badKind.status).toBe(400);
    expect(badKind.json.error.issues.kind).toBeTruthy();

    const badRecordFilter = await callJson(
      listFilesRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/files?healthRecordId=nope`,
      writeToken,
      undefined,
      { petId },
    );
    expect(badRecordFilter.status).toBe(400);
    expect(badRecordFilter.json.error.issues.healthRecordId).toBeTruthy();
  });

  it("strips EXIF, creates thumbnails, and serves content only to authorized callers", async () => {
    const created = await upload(
      petId,
      writeToken,
      { kind: "photo", isPrimary: "true", caption: "Garden" },
      new File([new Uint8Array(gpsJpegBytes)], "garden.jpg", { type: "image/jpeg" }),
    );
    expect(created.status).toBe(201);
    const file = created.json.file;
    expect(Object.keys(file).sort()).toEqual(
      [
        "id",
        "petId",
        "healthRecordId",
        "kind",
        "filename",
        "caption",
        "mimeType",
        "sizeBytes",
        "isPrimary",
        "uploadedBy",
        "createdAt",
        "updatedAt",
        "contentUrl",
        "thumbnailUrl",
      ].sort(),
    );
    expect(file.petId).toBe(petId);
    expect(file.mimeType).toBe("image/jpeg");
    expect(file.thumbnailUrl).toBe(`/api/v1/pets/${petId}/files/${file.id}/thumbnail`);
    expect(file.contentUrl).toBe(`/api/v1/pets/${petId}/files/${file.id}/content`);
    expect(file.uploadedBy).toBe(regular.id);

    const row = await getFileRow(file.id);
    expect(JSON.stringify(created.json)).not.toContain(row.storageKey);
    expect(row.thumbnailStorageKey).toBeTruthy();
    expect(row.storageKey.startsWith(`pets/${petId}/`)).toBe(true);
    expect(row.storageKey).toContain(row.storageKey.split("/").at(-1)!);

    const stored = await readStoredFile(row.storageKey);
    const storedMeta = await sharp(stored).metadata();
    expect(storedMeta.exif).toBeUndefined();
    expect(storedMeta.width).toBeGreaterThan(0);
    expect(file.sizeBytes).toBe(stored.length);

    const thumb = await readStoredFile(row.thumbnailStorageKey!);
    const thumbMeta = await sharp(thumb).metadata();
    expect(thumbMeta.format).toBe("jpeg");
    expect(thumbMeta.width).toBeLessThanOrEqual(320);
    expect(thumbMeta.height).toBeLessThanOrEqual(320);

    const detail = await callJson(
      getFileRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/files/${file.id}`,
      readToken,
      undefined,
      { petId, fileId: file.id },
    );
    expect(detail.status).toBe(200);
    expect(detail.json.file.id).toBe(file.id);

    const list = await callJson(
      listFilesRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/files?kind=photo`,
      readToken,
      undefined,
      { petId },
    );
    expect(list.status).toBe(200);
    expect(list.json.files.some((entry: { id: string }) => entry.id === file.id)).toBe(true);
    const listEntry = list.json.files.find((entry: { id: string }) => entry.id === file.id);
    expect(Object.keys(listEntry)).not.toContain("storageKey");
    expect(Object.keys(listEntry)).not.toContain("thumbnailStorageKey");

    const noAuthContent = await callBinary(contentRoute as unknown as RouteHandler, petId, file.id, null);
    expect(noAuthContent.status).toBe(401);

    const noAuthThumb = await thumbnailRoute(
      new Request(`http://localhost/api/v1/pets/${petId}/files/${file.id}/thumbnail`),
      { params: Promise.resolve({ petId, fileId: file.id }) },
    );
    expect(noAuthThumb.status).toBe(401);

    const content = await callBinary(contentRoute as unknown as RouteHandler, petId, file.id, readToken);
    expect(content.status).toBe(200);
    expect(content.headers.get("content-type")).toBe("image/jpeg");
    expect(content.headers.get("content-disposition")).toBe('inline; filename="garden.jpg"; filename*=UTF-8\'\'garden.jpg');
    expect(content.headers.get("cache-control")).toBe("private, no-store");
    expect(content.headers.get("x-content-type-options")).toBe("nosniff");
    expect(content.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    const contentBytes = Buffer.from(await content.arrayBuffer());
    expect(contentBytes.equals(stored)).toBe(true);

    const thumbResponse = await thumbnailRoute(
      new Request(`http://localhost/api/v1/pets/${petId}/files/${file.id}/thumbnail`, {
        headers: { authorization: `Bearer ${readToken}` },
      }),
      { params: Promise.resolve({ petId, fileId: file.id }) },
    );
    expect(thumbResponse.status).toBe(200);
    expect(thumbResponse.headers.get("content-type")).toBe("image/jpeg");
    expect(thumbResponse.headers.get("content-disposition")).toBe("inline");
    expect(thumbResponse.headers.get("cache-control")).toBe("private, no-store");
    expect((await thumbResponse.arrayBuffer()).byteLength).toBe(thumb.length);

    const wrongPet = await callBinary(contentRoute as unknown as RouteHandler, otherPetId, file.id, readToken);
    expect(wrongPet.status).toBe(404);

    const missing = await callBinary(contentRoute as unknown as RouteHandler, petId, randomUUID(), readToken);
    expect(missing.status).toBe(404);
  });

  it("attaches documents to health records and updates file metadata", async () => {
    const uploaded = await upload(
      petId,
      writeToken,
      { kind: "medical_record", healthRecordId: recordId, caption: "  Bloodwork  " },
      new File([new Uint8Array(pdfBytes)], "bloodwork.pdf", { type: "application/pdf" }),
    );
    expect(uploaded.status).toBe(201);
    const file = uploaded.json.file;
    expect(file.kind).toBe("medical_record");
    expect(file.healthRecordId).toBe(recordId);
    expect(file.caption).toBe("Bloodwork");
    expect(file.thumbnailUrl).toBeNull();
    expect(file.mimeType).toBe("application/pdf");
    expect(file.sizeBytes).toBe(pdfBytes.length);

    const recordDetail = await getHealthRecord(regular.actor, petId, recordId);
    expect(recordDetail.healthRecord.fileCount).toBeGreaterThanOrEqual(1);
    expect(recordDetail.files.some((entry) => entry.id === file.id)).toBe(true);

    const noThumb = await thumbnailRoute(
      new Request(`http://localhost/api/v1/pets/${petId}/files/${file.id}/thumbnail`, {
        headers: { authorization: `Bearer ${readToken}` },
      }),
      { params: Promise.resolve({ petId, fileId: file.id }) },
    );
    expect(noThumb.status).toBe(404);

    const pdfContent = await callBinary(contentRoute as unknown as RouteHandler, petId, file.id, readToken);
    expect(pdfContent.status).toBe(200);
    expect(pdfContent.headers.get("content-type")).toBe("application/pdf");
    expect(pdfContent.headers.get("content-disposition")).toContain('inline; filename="bloodwork.pdf"');
    expect(Buffer.from(await pdfContent.arrayBuffer()).equals(pdfBytes)).toBe(true);

    const emptyPatch = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${file.id}`,
      writeToken,
      {},
      { petId, fileId: file.id },
    );
    expect(emptyPatch.status).toBe(400);
    expect(emptyPatch.json.error.message).toBe("Nothing to update.");

    const captionUpdate = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${file.id}`,
      writeToken,
      { caption: "  Updated caption " },
      { petId, fileId: file.id },
    );
    expect(captionUpdate.status).toBe(200);
    expect(captionUpdate.json.file.caption).toBe("Updated caption");

    const clearCaption = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${file.id}`,
      writeToken,
      { caption: null },
      { petId, fileId: file.id },
    );
    expect(clearCaption.status).toBe(200);
    expect(clearCaption.json.file.caption).toBeNull();

    const primaryOnDocument = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${file.id}`,
      writeToken,
      { isPrimary: true },
      { petId, fileId: file.id },
    );
    expect(primaryOnDocument.status).toBe(400);
    expect(primaryOnDocument.json.error.issues.isPrimary).toBeTruthy();

    const badCaption = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${file.id}`,
      writeToken,
      { caption: "x".repeat(501) },
      { petId, fileId: file.id },
    );
    expect(badCaption.status).toBe(400);
    expect(badCaption.json.error.issues.caption).toBeTruthy();

    const badPrimaryType = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${file.id}`,
      writeToken,
      { isPrimary: "yes" },
      { petId, fileId: file.id },
    );
    expect(badPrimaryType.status).toBe(400);
    expect(badPrimaryType.json.error.issues.isPrimary).toBeTruthy();

    const otherFileId = randomUUID();
    const wrongPetPatch = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${otherPetId}/files/${file.id}`,
      writeToken,
      { caption: "Nope" },
      { petId: otherPetId, fileId: file.id },
    );
    expect(wrongPetPatch.status).toBe(404);

    const row = await getFileRow(file.id);
    const deleted = await callJson(
      deleteFileRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/files/${file.id}`,
      writeToken,
      undefined,
      { petId, fileId: file.id },
    );
    expect(deleted.status).toBe(200);
    expect(deleted.json).toEqual({ ok: true });
    expect(await storedFileExists(row.storageKey)).toBe(false);
    const afterDelete = await callJson(
      getFileRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/files/${file.id}`,
      writeToken,
      undefined,
      { petId, fileId: file.id },
    );
    expect(afterDelete.status).toBe(404);
    const contentAfterDelete = await callBinary(contentRoute as unknown as RouteHandler, petId, file.id, readToken);
    expect(contentAfterDelete.status).toBe(404);
    const detailAfterDelete = await getHealthRecord(regular.actor, petId, recordId);
    expect(detailAfterDelete.files.some((entry) => entry.id === file.id)).toBe(false);
    const missingDelete = await callJson(
      deleteFileRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/files/${otherFileId}`,
      writeToken,
      undefined,
      { petId, fileId: otherFileId },
    );
    expect(missingDelete.status).toBe(404);
  });

  it("keeps a single primary profile photo and rejects primary on linked photos", async () => {
    const first = await upload(
      petId,
      writeToken,
      { kind: "photo", isPrimary: "true" },
      new File([new Uint8Array(pngBytes)], "first.png", { type: "image/png" }),
    );
    expect(first.status).toBe(201);
    const firstId = first.json.file.id as string;

    const second = await upload(
      petId,
      writeToken,
      { kind: "photo", isPrimary: "true" },
      new File([new Uint8Array(pngBytes)], "second.png", { type: "image/png" }),
    );
    expect(second.status).toBe(201);
    const secondId = second.json.file.id as string;

    const firstAfter = await getFileRow(firstId);
    expect(firstAfter.isPrimary).toBe(false);
    expect((await getFileRow(secondId)).isPrimary).toBe(true);

    const petAfterSecond = await db.select().from(pets).where(eq(pets.id, petId));
    expect(petAfterSecond[0]!.id).toBe(petId);
    const petDetail = await getPetPet(regular.actor, petId);
    expect(petDetail.primaryPhoto?.fileId).toBe(secondId);

    const demoted = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${secondId}`,
      writeToken,
      { isPrimary: false },
      { petId, fileId: secondId },
    );
    expect(demoted.status).toBe(200);
    expect(demoted.json.file.isPrimary).toBe(false);
    const petNoPrimary = await getPetPet(regular.actor, petId);
    expect(petNoPrimary.primaryPhoto).toBeNull();

    const promoted = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${firstId}`,
      writeToken,
      { isPrimary: true },
      { petId, fileId: firstId },
    );
    expect(promoted.status).toBe(200);
    expect(promoted.json.file.isPrimary).toBe(true);
    expect((await getFileRow(secondId)).isPrimary).toBe(false);

    const linkedPhoto = await upload(
      petId,
      writeToken,
      { kind: "photo", healthRecordId: recordId },
      new File([new Uint8Array(pngBytes)], "linked.png", { type: "image/png" }),
    );
    expect(linkedPhoto.status).toBe(201);
    const linkedPromote = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${linkedPhoto.json.file.id}`,
      writeToken,
      { isPrimary: true },
      { petId, fileId: linkedPhoto.json.file.id },
    );
    expect(linkedPromote.status).toBe(400);
    expect(linkedPromote.json.error.issues.isPrimary).toBeTruthy();

    const linkedList = await callJson(
      listFilesRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/files?healthRecordId=${recordId}`,
      writeToken,
      undefined,
      { petId },
    );
    expect(linkedList.json.files.every((entry: { healthRecordId: string | null }) => entry.healthRecordId === recordId)).toBe(true);
    expect(linkedList.json.total).toBeGreaterThanOrEqual(2);

    const deletePrimary = await callJson(
      deleteFileRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/files/${firstId}`,
      writeToken,
      undefined,
      { petId, fileId: firstId },
    );
    expect(deletePrimary.status).toBe(200);
    const petAfterDeletePrimary = await getPetPet(regular.actor, petId);
    expect(petAfterDeletePrimary.primaryPhoto).toBeNull();
  });

  it("audits uploads/deletes with field names only and keeps pet file audit property-free", async () => {
    const events = await db
      .select()
      .from(auditEvents)
      .where(inArray(auditEvents.actorId, [regular.id, admin.id]));
    const fileEvents = events.filter((event) => event.entityType === "pet_file");
    expect(fileEvents.length).toBeGreaterThan(0);
    expect(fileEvents.some((event) => event.action === "pet_file.create")).toBe(true);
    expect(fileEvents.some((event) => event.action === "pet_file.delete")).toBe(true);
    for (const event of fileEvents) {
      expect(event.propertyId).toBeNull();
      const diff = event.diff as { fields?: unknown };
      expect(Object.keys(diff)).toEqual(["fields"]);
      expect(JSON.stringify(diff)).not.toContain("bloodwork.pdf");
      expect(JSON.stringify(diff)).not.toContain("Bloodwork");
      expect(JSON.stringify(diff)).not.toContain("Garden");
    }
  });

  it("blocks writes to archived pets and archived health records but allows reads", async () => {
    const created = await upload(
      petId,
      writeToken,
      { kind: "photo" },
      new File([new Uint8Array(pngBytes)], "keep.png", { type: "image/png" }),
    );
    expect(created.status).toBe(201);
    const fileId = created.json.file.id as string;

    const record = await createHealthRecord(regular.actor, petId, {
      procedureType: "dental",
      performedOn: "2026-01-06",
    });
    const archivedRecord = await callJson(
      deleteHealthRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/health-records/${record.id}`,
      writeToken,
      undefined,
      { petId, recordId: record.id },
    );
    expect(archivedRecord.status).toBe(200);
    const uploadToArchivedRecord = await upload(
      petId,
      writeToken,
      { kind: "medical_record", healthRecordId: record.id },
      new File([new Uint8Array(pdfBytes)], "archived.pdf", { type: "application/pdf" }),
    );
    expect(uploadToArchivedRecord.status).toBe(404);

    const archivePet = await callJson(
      deletePetRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}`,
      writeToken,
      undefined,
      { petId },
    );
    expect(archivePet.status).toBe(200);

    const uploadToArchivedPet = await upload(
      petId,
      writeToken,
      { kind: "photo" },
      new File([new Uint8Array(pngBytes)], "later.png", { type: "image/png" }),
    );
    expect(uploadToArchivedPet.status).toBe(409);
    expect(uploadToArchivedPet.json.error.message).toBe("This pet is archived. It's read-only.");

    const patchArchivedPetFile = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${fileId}`,
      writeToken,
      { caption: "Nope" },
      { petId, fileId },
    );
    expect(patchArchivedPetFile.status).toBe(409);

    const deleteArchivedPetFile = await callJson(
      deleteFileRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/files/${fileId}`,
      writeToken,
      undefined,
      { petId, fileId },
    );
    expect(deleteArchivedPetFile.status).toBe(409);

    const readArchivedPetFile = await callBinary(contentRoute as unknown as RouteHandler, petId, fileId, readToken);
    expect(readArchivedPetFile.status).toBe(200);
  });

  it("purges health record files only for admins and removes blobs", async () => {
    const targetPetId = await makePet("Purge Record Pet");
    const record = await createHealthRecord(regular.actor, targetPetId, {
      procedureType: "surgery",
      performedOn: "2026-01-07",
    });
    const uploaded = await upload(
      targetPetId,
      writeToken,
      { kind: "medical_record", healthRecordId: record.id },
      new File([new Uint8Array(pdfBytes)], "vet-bill.pdf", { type: "application/pdf" }),
    );
    expect(uploaded.status).toBe(201);
    const row = await getFileRow(uploaded.json.file.id);

    const nonAdminPurge = await callJson(
      deleteHealthRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${targetPetId}/health-records/${record.id}?purge=true`,
      writeToken,
      undefined,
      { petId: targetPetId, recordId: record.id },
    );
    expect(nonAdminPurge.status).toBe(403);

    const adminPurge = await callJson(
      deleteHealthRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${targetPetId}/health-records/${record.id}?purge=true`,
      adminToken,
      undefined,
      { petId: targetPetId, recordId: record.id },
    );
    expect(adminPurge.status).toBe(200);
    expect(await db.select().from(petFiles).where(eq(petFiles.id, uploaded.json.file.id))).toHaveLength(0);
    expect(await storedFileExists(row.storageKey)).toBe(false);
    const content = await callBinary(contentRoute as unknown as RouteHandler, targetPetId, uploaded.json.file.id, readToken);
    expect(content.status).toBe(404);
  });

  it("purges all pet files and blobs when the pet is purged", async () => {
    const targetPetId = await makePet("Purge Pet Files");
    const uploaded = await upload(
      targetPetId,
      writeToken,
      { kind: "photo" },
      new File([new Uint8Array(pngBytes)], "last.png", { type: "image/png" }),
    );
    expect(uploaded.status).toBe(201);
    const row = await getFileRow(uploaded.json.file.id);

    const adminPurge = await callJson(
      deletePetRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${targetPetId}?purge=true`,
      adminToken,
      undefined,
      { petId: targetPetId },
    );
    expect(adminPurge.status).toBe(200);
    expect(await storedFileExists(row.storageKey)).toBe(false);
    expect(await storedFileExists(row.thumbnailStorageKey!)).toBe(false);
    expect(await db.select().from(petFiles).where(eq(petFiles.petId, targetPetId))).toHaveLength(0);
    const content = await callBinary(contentRoute as unknown as RouteHandler, targetPetId, uploaded.json.file.id, readToken);
    expect(content.status).toBe(404);
  });
});

async function getPetPet(actor: Actor, targetPetId: string) {
  const { getPet } = await import("@/server/services/pets/pets");
  return getPet(actor, targetPetId);
}
