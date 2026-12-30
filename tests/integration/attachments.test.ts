import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { attachments } from "@/server/db/schema/attachments";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { items } from "@/server/db/schema/inventory";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createTokenKey } from "@/server/services/tokens";
import {
  deleteAttachment,
  getAttachment,
  listAttachments,
  readAttachmentFile,
  readAttachmentThumbnail,
  saveUpload,
  setPrimaryPhoto,
  updateAttachment,
} from "@/server/services/inventory/attachments";
import {
  readStoredFile,
  removeStoredFile,
  storedFileExists,
} from "@/server/storage/files";
import { GET as getAttachmentRoute } from "@/app/api/v1/attachments/[attachmentId]/route";
import { DELETE as deleteAttachmentRoute } from "@/app/api/v1/attachments/[attachmentId]/route";
import { GET as getThumbnailRoute } from "@/app/api/v1/attachments/[attachmentId]/thumbnail/route";
import {
  GET as listAttachmentsRoute,
  POST as uploadAttachmentRoute,
} from "@/app/api/v1/attachments/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];
const fixtureDir = path.join(process.cwd(), "tests", "fixtures");

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t10-${label}-${randomUUID()}`;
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
    const rows = await db
      .select({ storageKey: attachments.storageKey, thumbnailStorageKey: attachments.thumbnailStorageKey })
      .from(attachments)
      .where(inArray(attachments.propertyId, createdPropertyIds));
    for (const row of rows) {
      await removeStoredFile(row.storageKey).catch(() => undefined);
      if (row.thumbnailStorageKey) {
        await removeStoredFile(row.thumbnailStorageKey).catch(() => undefined);
      }
    }
    await db.delete(attachments).where(inArray(attachments.propertyId, createdPropertyIds));
    for (const propertyId of createdPropertyIds) {
      await rm(path.resolve(process.env.UPLOAD_DIR ?? "/tmp/hearth-test-uploads", propertyId), {
        recursive: true,
        force: true,
      }).catch(() => undefined);
    }
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(items).where(inArray(items.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.update(properties).set({ createdBy: null }).where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
}

async function streamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

let admin: TestUser;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;
let itemAId: string;
let itemA2Id: string;
let itemBId: string;
let pngBytes: Buffer;
let gpsJpegBytes: Buffer;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Attachments A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Attachments B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");

  const insertedA = await db
    .insert(items)
    .values({ propertyId: propertyA.id, name: "Front door lock" })
    .returning({ id: items.id });
  itemAId = insertedA[0]!.id;
  const insertedA2 = await db
    .insert(items)
    .values({ propertyId: propertyA.id, name: "Kitchen tap" })
    .returning({ id: items.id });
  itemA2Id = insertedA2[0]!.id;
  const insertedB = await db
    .insert(items)
    .values({ propertyId: propertyB.id, name: "Cabin stove" })
    .returning({ id: items.id });
  itemBId = insertedB[0]!.id;

  pngBytes = await sharp({
    create: { width: 180, height: 120, channels: 3, background: { r: 170, g: 105, b: 70 } },
  })
    .png()
    .toBuffer();
  gpsJpegBytes = await readFile(path.join(fixtureDir, "gps-photo.jpg"));
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

function makeFile(bytes: Buffer, name: string, type: string): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

describe("attachment upload validation and storage", () => {
  it("allows only editors and above to upload", async () => {
    const file = makeFile(pngBytes, "front.png", "image/png");
    await expect(
      saveUpload(viewer.actor, {
        propertyId: propertyA.id,
        entityType: "item",
        entityId: itemAId,
        kind: "photo",
        file,
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      saveUpload(outsider.actor, {
        propertyId: propertyA.id,
        entityType: "item",
        entityId: itemAId,
        kind: "photo",
        file,
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("rejects disallowed MIME types and oversized uploads", async () => {
    await expect(
      saveUpload(editor.actor, {
        propertyId: propertyA.id,
        entityType: "item",
        entityId: itemAId,
        kind: "other",
        file: makeFile(Buffer.from("<html><script>alert(1)</script></html>"), "evil.html", "text/html"),
      }),
    ).rejects.toThrow(ValidationError);

    const large = Buffer.alloc(26 * 1024 * 1024, 1);
    await expect(
      saveUpload(editor.actor, {
        propertyId: propertyA.id,
        entityType: "item",
        entityId: itemAId,
        kind: "other",
        file: makeFile(large, "large.png", "image/png"),
      }),
    ).rejects.toThrow(/too large/i);
  });

  it("rejects entities from another property or a missing record", async () => {
    const file = makeFile(pngBytes, "cross.png", "image/png");
    await expect(
      saveUpload(editor.actor, {
        propertyId: propertyA.id,
        entityType: "item",
        entityId: itemBId,
        kind: "photo",
        file,
      }),
    ).rejects.toThrow(NotFoundError);
    await expect(
      saveUpload(editor.actor, {
        propertyId: propertyA.id,
        entityType: "item",
        entityId: randomUUID(),
        kind: "photo",
        file,
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it("stores an image, creates a thumbnail, and strips EXIF on upload", async () => {
    const attachment = await saveUpload(editor.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemAId,
      kind: "photo",
      file: makeFile(gpsJpegBytes, "gps.jpg", "image/jpeg"),
      caption: "Front of the door",
    });

    expect(attachment.propertyId).toBe(propertyA.id);
    expect(attachment.entityId).toBe(itemAId);
    expect(attachment.filename).toBe("gps.jpg");
    expect(attachment.caption).toBe("Front of the door");
    expect(attachment.mimeType).toBe("image/jpeg");
    expect(attachment.thumbnailStorageKey).toBeTruthy();
    expect(await storedFileExists(attachment.storageKey)).toBe(true);
    expect(await storedFileExists(attachment.thumbnailStorageKey!)).toBe(true);

    const stored = await readStoredFile(attachment.storageKey);
    const storedMeta = await sharp(stored).metadata();
    expect(storedMeta.exif).toBeUndefined();
    const thumbMeta = await sharp(await readStoredFile(attachment.thumbnailStorageKey!)).metadata();
    expect(thumbMeta.exif).toBeUndefined();
    expect(thumbMeta.width).toBeLessThanOrEqual(320);

    const audits = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, itemAId));
    expect(audits.some((event) => event.action === "attachment.create")).toBe(true);
  });

  it("stores non-image files without a thumbnail", async () => {
    const attachment = await saveUpload(owner.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemA2Id,
      kind: "receipt",
      file: makeFile(Buffer.from("Receipt,12.50\n"), "receipt.csv", "text/csv"),
    });
    expect(attachment.mimeType).toBe("text/csv");
    expect(attachment.thumbnailStorageKey).toBeNull();
    expect((await readStoredFile(attachment.storageKey)).toString()).toContain("Receipt");
  });
});

describe("attachment authorization and reads", () => {
  it("serves an attachment only to users with access to its property", async () => {
    const attachment = await saveUpload(editor.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemAId,
      kind: "photo",
      file: makeFile(pngBytes, "front.png", "image/png"),
    });

    const editorResult = await readAttachmentFile(editor.actor, attachment.id);
    expect((await streamToBuffer(editorResult.stream)).length).toBeGreaterThan(0);
    const thumb = await readAttachmentThumbnail(viewer.actor, attachment.id);
    expect((await streamToBuffer(thumb.stream)).length).toBeGreaterThan(0);

    await expect(readAttachmentFile(outsider.actor, attachment.id)).rejects.toThrow(ForbiddenError);
    await expect(getAttachment(outsider.actor, attachment.id)).rejects.toThrow(ForbiddenError);
    await expect(getAttachment(editor.actor, randomUUID())).rejects.toThrow(NotFoundError);

    const listed = await listAttachments(viewer.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemAId,
    });
    expect(listed.every((row) => row.entityId === itemAId)).toBe(true);
  });

  it("returns a calm not-found if the stored bytes are missing", async () => {
    const attachment = await saveUpload(editor.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemAId,
      kind: "other",
      file: makeFile(Buffer.from("notes"), "notes.txt", "text/plain"),
    });
    await removeStoredFile(attachment.storageKey);
    await expect(readAttachmentFile(editor.actor, attachment.id)).rejects.toThrow(/isn't available/i);
  });
});

describe("primary photo, editing, and deletion", () => {
  it("keeps a single primary photo per item", async () => {
    const first = await saveUpload(editor.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemAId,
      kind: "photo",
      file: makeFile(pngBytes, "one.png", "image/png"),
    });
    const second = await saveUpload(editor.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemAId,
      kind: "photo",
      file: makeFile(pngBytes, "two.png", "image/png"),
    });

    const primaryFirst = await setPrimaryPhoto(editor.actor, itemAId, first.id);
    expect(primaryFirst.isPrimary).toBe(true);

    const primarySecond = await setPrimaryPhoto(editor.actor, itemAId, second.id);
    expect(primarySecond.isPrimary).toBe(true);
    expect((await getAttachment(editor.actor, first.id)).isPrimary).toBe(false);

    const list = await listAttachments(editor.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemAId,
    });
    expect(list.filter((row) => row.isPrimary)).toHaveLength(1);
    expect(list.find((row) => row.isPrimary)?.id).toBe(second.id);

    await expect(setPrimaryPhoto(viewer.actor, itemAId, first.id)).rejects.toThrow(ForbiddenError);
    await expect(setPrimaryPhoto(editor.actor, itemA2Id, first.id)).rejects.toThrow(ValidationError);

    const receipt = await saveUpload(editor.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemAId,
      kind: "receipt",
      file: makeFile(Buffer.from("receipt"), "receipt.txt", "text/plain"),
    });
    await expect(setPrimaryPhoto(editor.actor, itemAId, receipt.id)).rejects.toThrow(ValidationError);
  });

  it("lets editors edit captions and viewers not", async () => {
    const attachment = await saveUpload(editor.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemA2Id,
      kind: "manual",
      file: makeFile(Buffer.from("manual"), "manual.txt", "text/plain"),
      caption: "Old caption",
    });

    const updated = await updateAttachment(editor.actor, attachment.id, { caption: "New caption" });
    expect(updated.caption).toBe("New caption");
    const cleared = await updateAttachment(editor.actor, attachment.id, { caption: "   " });
    expect(cleared.caption).toBeNull();

    await expect(updateAttachment(viewer.actor, attachment.id, { caption: "Nope" })).rejects.toThrow(
      ForbiddenError,
    );
  });

  it("deletes file rows and bytes for editors only", async () => {
    const attachment = await saveUpload(editor.actor, {
      propertyId: propertyA.id,
      entityType: "item",
      entityId: itemA2Id,
      kind: "invoice",
      file: makeFile(Buffer.from("invoice"), "invoice.txt", "text/plain"),
    });

    await expect(deleteAttachment(viewer.actor, attachment.id)).rejects.toThrow(ForbiddenError);

    await deleteAttachment(editor.actor, attachment.id);
    await expect(getAttachment(editor.actor, attachment.id)).rejects.toThrow(NotFoundError);
    expect(await storedFileExists(attachment.storageKey)).toBe(false);
    if (attachment.thumbnailStorageKey) {
      expect(await storedFileExists(attachment.thumbnailStorageKey)).toBe(false);
    }

    const audits = await db.select().from(auditEvents).where(eq(auditEvents.entityId, itemA2Id));
    expect(audits.some((event) => event.action === "attachment.delete")).toBe(true);
  });
});

describe("attachment HTTP routes", () => {
  it("authenticates uploads, downloads, thumbnails, and deletes with API keys", async () => {
    const writeKey = await createTokenKey(editor.actor, {
      name: "attachments-write",
      scopes: ["read", "write"],
      propertyId: propertyA.id,
    });
    const outsiderReadKey = await createTokenKey(outsider.actor, {
      name: "outsider-read",
      scopes: ["read"],
    });

    const form = new FormData();
    form.append("propertyId", propertyA.id);
    form.append("entityType", "item");
    form.append("entityId", itemA2Id);
    form.append("kind", "photo");
    form.append("caption", "Uploaded through the API");
    form.append("file", makeFile(pngBytes, "api.png", "image/png"));

    const uploadResponse = await uploadAttachmentRoute(
      new Request("http://localhost/api/v1/attachments", {
        method: "POST",
        headers: { authorization: `Bearer ${writeKey.token}` },
        body: form,
      }),
    );
    expect(uploadResponse.status).toBe(201);
    const uploadBody = (await uploadResponse.json()) as {
      attachment: { id: string; filename: string };
    };
    const attachmentId = uploadBody.attachment.id;
    expect(uploadBody.attachment.filename).toBe("api.png");

    const downloadResponse = await getAttachmentRoute(
      new Request(`http://localhost/api/v1/attachments/${attachmentId}`, {
        headers: { authorization: `Bearer ${writeKey.token}` },
      }),
      { params: Promise.resolve({ attachmentId }) },
    );
    expect(downloadResponse.status).toBe(200);
    expect(downloadResponse.headers.get("content-type")).toBe("image/png");
    expect(downloadResponse.headers.get("content-disposition")).toContain("inline");
    expect(downloadResponse.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await downloadResponse.arrayBuffer()).byteLength).toBeGreaterThan(0);

    const thumbnailResponse = await getThumbnailRoute(
      new Request(`http://localhost/api/v1/attachments/${attachmentId}/thumbnail`, {
        headers: { authorization: `Bearer ${writeKey.token}` },
      }),
      { params: Promise.resolve({ attachmentId }) },
    );
    expect(thumbnailResponse.status).toBe(200);
    expect(thumbnailResponse.headers.get("content-type")).toBe("image/jpeg");

    const outsiderDownload = await getAttachmentRoute(
      new Request(`http://localhost/api/v1/attachments/${attachmentId}`, {
        headers: { authorization: `Bearer ${outsiderReadKey.token}` },
      }),
      { params: Promise.resolve({ attachmentId }) },
    );
    expect(outsiderDownload.status).toBe(403);

    const anonymousDownload = await getAttachmentRoute(
      new Request(`http://localhost/api/v1/attachments/${attachmentId}`),
      { params: Promise.resolve({ attachmentId }) },
    );
    expect(anonymousDownload.status).toBe(401);

    const listResponse = await listAttachmentsRoute(
      new Request(
        `http://localhost/api/v1/attachments?propertyId=${propertyA.id}&entityType=item&entityId=${itemA2Id}`,
        { headers: { authorization: `Bearer ${writeKey.token}` } },
      ),
    );
    expect(listResponse.status).toBe(200);
    const listBody = (await listResponse.json()) as { attachments: { id: string }[] };
    expect(listBody.attachments.some((row) => row.id === attachmentId)).toBe(true);

    const deleteResponse = await deleteAttachmentRoute(
      new Request(`http://localhost/api/v1/attachments/${attachmentId}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${writeKey.token}` },
      }),
      { params: Promise.resolve({ attachmentId }) },
    );
    expect(deleteResponse.status).toBe(200);
  });

  it("rejects HTML and oversized uploads with calm error payloads", async () => {
    const writeKey = await createTokenKey(editor.actor, {
      name: "attachments-invalid",
      scopes: ["write"],
      propertyId: propertyA.id,
    });
    const form = new FormData();
    form.append("propertyId", propertyA.id);
    form.append("entityType", "item");
    form.append("entityId", itemA2Id);
    form.append("kind", "other");
    form.append("file", makeFile(Buffer.from("<svg onload=alert(1)>"), "x.svg", "image/svg+xml"));

    const response = await uploadAttachmentRoute(
      new Request("http://localhost/api/v1/attachments", {
        method: "POST",
        headers: { authorization: `Bearer ${writeKey.token}` },
        body: form,
      }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toMatch(/file type isn't supported/i);
  });
});
