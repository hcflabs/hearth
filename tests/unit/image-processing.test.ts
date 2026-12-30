import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { validateUpload } from "@/server/services/inventory/attachments";
import { THUMBNAIL_MAX_EDGE, stripExif } from "@/server/storage/images";

const FIXTURE_DIR = path.join(process.cwd(), "tests", "fixtures");

describe("validateUpload", () => {
  it("accepts allowed MIME types under the size cap", () => {
    expect(() => validateUpload({ size: 100, type: "image/png" })).not.toThrow();
    expect(() => validateUpload({ size: 100, type: "application/pdf" })).not.toThrow();
    expect(() => validateUpload({ size: 100, type: "text/csv" })).not.toThrow();
    expect(() => validateUpload({ size: 100, type: "application/json" })).not.toThrow();
  });

  it("rejects disallowed and oversized uploads", () => {
    expect(() => validateUpload({ size: 100, type: "text/html" })).toThrow();
    expect(() => validateUpload({ size: 100, type: "image/svg+xml" })).toThrow();
    expect(() => validateUpload({ size: 26 * 1024 * 1024, type: "image/png" })).toThrow();
  });

  it("rejects empty and missing sizes", () => {
    expect(() => validateUpload({ size: 0, type: "image/png" })).toThrow();
    expect(() => validateUpload({ size: Number.NaN, type: "image/png" })).toThrow();
  });
});

describe("stripExif", () => {
  it("strips EXIF metadata from images and creates a small clean thumbnail", async () => {
    const input = await readFile(path.join(FIXTURE_DIR, "gps-photo.jpg"));
    const initialMeta = await sharp(input).metadata();
    expect(initialMeta.exif).toBeDefined();

    const { buffer, thumbnail, mimeType } = await stripExif(input);
    expect(mimeType).toBe("image/jpeg");

    const meta = await sharp(buffer).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();

    const thumbMeta = await sharp(thumbnail).metadata();
    expect(thumbMeta.exif).toBeUndefined();
    expect(thumbMeta.width).toBeLessThanOrEqual(THUMBNAIL_MAX_EDGE);
    expect(thumbMeta.height).toBeLessThanOrEqual(THUMBNAIL_MAX_EDGE);
    expect(thumbMeta.format).toBe("jpeg");
  });

  it("keeps PNG uploads as PNG while stripping metadata", async () => {
    const png = await sharp({
      create: { width: 40, height: 30, channels: 4, background: { r: 100, g: 140, b: 110, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const processed = await stripExif(png);
    expect(processed.mimeType).toBe("image/png");
    const meta = await sharp(processed.buffer).metadata();
    expect(meta.format).toBe("png");
    expect(meta.exif).toBeUndefined();
  });

  it("raises a calm validation error for corrupt image bytes", async () => {
    await expect(stripExif(Buffer.from("not an image"))).rejects.toThrow(
      /couldn't be read/i,
    );
  });
});
