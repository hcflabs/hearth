import sharp from "sharp";
import { ValidationError } from "@/server/http/errors";

export const THUMBNAIL_MAX_EDGE = 320;

export interface ImageProcessingResult {
  buffer: Buffer;
  thumbnail: Buffer;
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
}

type SharpPipeline = ReturnType<typeof sharp>;

function outputForFormat(format: string | undefined): {
  encode: (pipeline: SharpPipeline) => SharpPipeline;
  mimeType: ImageProcessingResult["mimeType"];
} {
  switch (format) {
    case "png":
      return { encode: (pipeline) => pipeline.png(), mimeType: "image/png" };
    case "webp":
      return { encode: (pipeline) => pipeline.webp({ quality: 86 }), mimeType: "image/webp" };
    case "gif":
      return { encode: (pipeline) => pipeline.gif(), mimeType: "image/gif" };
    default:
      // JPEG is the default; metadata is dropped unless withMetadata() is called.
      return { encode: (pipeline) => pipeline.jpeg({ quality: 86 }), mimeType: "image/jpeg" };
  }
}

/**
 * Auto-orients pixels, strips all EXIF/GPS metadata from the stored image, and
 * produces a small JPEG thumbnail. Metadata is intentionally not re-attached:
 * `.withMetadata()` would retain Make, Model, and GPS tags.
 */
export async function stripExif(input: Buffer): Promise<ImageProcessingResult> {
  try {
    const metadata = await sharp(input).metadata();
    const { encode, mimeType } = outputForFormat(metadata.format);

    const buffer = await encode(sharp(input).rotate()).toBuffer();
    const thumbnail = await sharp(input)
      .rotate()
      .resize({
        width: THUMBNAIL_MAX_EDGE,
        height: THUMBNAIL_MAX_EDGE,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 80 })
      .toBuffer();

    return { buffer, thumbnail, mimeType };
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError("That image couldn't be read. Try a JPG, PNG, or WebP instead.");
  }
}
