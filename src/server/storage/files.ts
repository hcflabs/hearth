import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { config } from "@/server/config";

const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;
const MAX_STORAGE_KEY_LENGTH = 300;

/** Resolved upload root that every stored path must stay inside. */
export function uploadRoot(): string {
  return path.resolve(config.UPLOAD_DIR);
}

function assertSafeStorageKey(storageKey: string): string {
  if (
    typeof storageKey !== "string" ||
    storageKey.length === 0 ||
    storageKey.length > MAX_STORAGE_KEY_LENGTH ||
    storageKey.includes("\0") ||
    storageKey.includes("\\") ||
    storageKey.startsWith("/")
  ) {
    throw new Error("Unsafe storage key");
  }

  const segments = storageKey.split("/");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === ".." || !SAFE_SEGMENT.test(segment)) {
      throw new Error("Unsafe storage key");
    }
  }
  return segments.join(path.sep);
}

/** Maps a storage key to an absolute path, rejecting traversal or absolute escapes. */
export function resolveStoragePath(storageKey: string): string {
  const root = uploadRoot();
  const full = path.resolve(root, assertSafeStorageKey(storageKey));
  if (full !== root && !full.startsWith(`${root}${path.sep}`)) {
    throw new Error("Unsafe storage key");
  }
  return full;
}

/** Generates a random, non-guessable key namespaced under the property id. */
export function newStorageKey(propertyId: string, suffix = ""): string {
  const safeProperty = propertyId.replace(/[^A-Za-z0-9_-]/g, "");
  if (!safeProperty) throw new Error("Invalid property id for storage key");
  const safeSuffix = suffix.replace(/[^A-Za-z0-9._-]/g, "");
  return `${safeProperty}/${randomUUID()}${safeSuffix}`;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Generates a non-guessable key under a named scope and a UUID owner. Used by
 * household-level records (for example pets) that are not property-scoped.
 */
export function newScopedStorageKey(scope: string, ownerId: string, suffix = ""): string {
  const safeScope = scope.replace(/[^A-Za-z0-9_-]/g, "");
  if (!safeScope) throw new Error("Invalid scope for storage key");
  if (!UUID_PATTERN.test(ownerId)) throw new Error("Invalid owner id for storage key");
  const safeSuffix = suffix.replace(/[^A-Za-z0-9._-]/g, "");
  return `${safeScope}/${ownerId.toLowerCase()}/${randomUUID()}${safeSuffix}`;
}

export async function putStoredFile(storageKey: string, data: Uint8Array): Promise<void> {
  const full = resolveStoragePath(storageKey);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data, { mode: 0o600 });
}

export async function readStoredFile(storageKey: string): Promise<Buffer> {
  return readFile(resolveStoragePath(storageKey));
}

export async function storedFileExists(storageKey: string): Promise<boolean> {
  try {
    await stat(resolveStoragePath(storageKey));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export async function storedFileSize(storageKey: string): Promise<number | null> {
  try {
    const info = await stat(resolveStoragePath(storageKey));
    return info.size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Opens a stored file as a web ReadableStream suitable for a route Response. */
export async function openStoredFileStream(storageKey: string): Promise<ReadableStream<Uint8Array>> {
  const full = resolveStoragePath(storageKey);
  await stat(full);
  return Readable.toWeb(createReadStream(full)) as ReadableStream<Uint8Array>;
}

/** Deletes a stored file; missing files are treated as already gone. */
export async function removeStoredFile(storageKey: string): Promise<void> {
  const full = resolveStoragePath(storageKey);
  await rm(full, { force: true });
}
