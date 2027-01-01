import { describe, expect, it } from "vitest";
import {
  newScopedStorageKey,
  newStorageKey,
  readStoredFile,
  putStoredFile,
  removeStoredFile,
  resolveStoragePath,
  uploadRoot,
} from "@/server/storage/files";

describe("storage path safety", () => {
  it("keeps resolved paths inside the upload root", () => {
    expect(resolveStoragePath("property-id/photo.jpg").startsWith(uploadRoot())).toBe(true);
  });

  it("rejects traversal, absolute, and malformed keys", () => {
    expect(() => resolveStoragePath("../etc/passwd")).toThrow(/unsafe/i);
    expect(() => resolveStoragePath("property/../../etc/passwd")).toThrow(/unsafe/i);
    expect(() => resolveStoragePath("/etc/passwd")).toThrow(/unsafe/i);
    expect(() => resolveStoragePath("property//photo.jpg")).toThrow(/unsafe/i);
    expect(() => resolveStoragePath("property/photo.jpg\0")).toThrow(/unsafe/i);
    expect(() => resolveStoragePath("property\\photo.jpg")).toThrow(/unsafe/i);
  });

  it("round-trips a stored file and removes it", async () => {
    const key = newStorageKey("test-property");
    expect(key.startsWith("test-property/")).toBe(true);
    await putStoredFile(key, Buffer.from("hello"));
    expect((await readStoredFile(key)).toString()).toBe("hello");
    await removeStoredFile(key);
    await expect(readStoredFile(key)).rejects.toThrow();
  });

  it("builds scoped keys under a UUID owner and sanitizes scope and suffix", () => {
    const owner = "3f0c1c1e-2a1f-4a1c-9c11-7f9c4a4b2e11";
    const key = newScopedStorageKey("pets", owner, ".jpg");
    expect(key.startsWith(`pets/${owner}/`)).toBe(true);
    expect(key.endsWith(".jpg")).toBe(true);
    expect(resolveStoragePath(key).startsWith(uploadRoot())).toBe(true);

    expect(() => newScopedStorageKey("pets", "not-a-uuid")).toThrow(/owner/i);
    expect(() => newScopedStorageKey("..", owner)).toThrow(/scope/i);
    const dirty = newScopedStorageKey("pets!", owner.toUpperCase(), "../../x.jpg");
    expect(dirty.split("/")).toHaveLength(3);
    expect(dirty.startsWith(`pets/${owner}/`)).toBe(true);
    expect(dirty.endsWith(".jpg")).toBe(true);
    expect(resolveStoragePath(dirty).startsWith(uploadRoot())).toBe(true);
  });
});
