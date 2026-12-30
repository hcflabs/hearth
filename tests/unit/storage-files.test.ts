import { describe, expect, it } from "vitest";
import {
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
});
