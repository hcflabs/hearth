import { config } from "@/server/config";
import { ValidationError } from "@/server/http/errors";

export const ALLOWED_UPLOAD_MIME_TYPES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/json",
];

export const IMAGE_MIME_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export const MAX_FILENAME_LENGTH = 180;
export const MAX_CAPTION_LENGTH = 500;

export function normalizeMimeType(type: string): string {
  return (type || "").split(";")[0]?.trim().toLowerCase() ?? "";
}

/**
 * Enforces the upload allow-list and size cap. Rejects HTML/SVG payloads,
 * unknown types, empty files, and anything over MAX_UPLOAD_MB.
 */
export function validateUpload(file: { size: number; type: string }): void {
  const type = normalizeMimeType(file.type);
  if (!ALLOWED_UPLOAD_MIME_TYPES.includes(type)) {
    throw new ValidationError(
      "That file type isn't supported. Add an image, PDF, text, CSV, or JSON file.",
      { file: ["Choose a JPG, PNG, WebP, GIF, PDF, TXT, CSV, or JSON file."] },
    );
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new ValidationError("That file looks empty. Choose a file with something in it.", {
      file: ["The file is empty."],
    });
  }

  const maxBytes = config.MAX_UPLOAD_MB * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new ValidationError(
      `That file is too large. Keep it under ${config.MAX_UPLOAD_MB} MB, or choose a smaller one.`,
      { file: [`Maximum size is ${config.MAX_UPLOAD_MB} MB.`] },
    );
  }
}

export function normalizeFilename(value: string): string {
  const base = (value || "")
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    ?.replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  if (!base) return "file";
  return base.length > MAX_FILENAME_LENGTH ? base.slice(-MAX_FILENAME_LENGTH) : base;
}

export function normalizeCaption(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_CAPTION_LENGTH) {
    throw new ValidationError("That caption is a little too long.", {
      caption: [`Keep captions under ${MAX_CAPTION_LENGTH} characters.`],
    });
  }
  return trimmed;
}
