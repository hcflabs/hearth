import { getActor } from "@/server/auth/actor";
import { ValidationError } from "@/server/http/errors";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import {
  deleteAttachment,
  readAttachmentFile,
  updateAttachment,
} from "@/server/services/inventory/attachments";
import { canPreviewInline } from "@/lib/attachments";

interface RouteContext {
  params: Promise<{ attachmentId: string }>;
}

function contentDisposition(filename: string, inline: boolean): string {
  const fallback = filename
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\;]/g, "_")
    .slice(0, 160);
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${inline ? "inline" : "attachment"}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { attachmentId } = await context.params;
    const { attachment, stream } = await readAttachmentFile(actor, attachmentId);

    const inline = canPreviewInline(attachment.mimeType);
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType || "application/octet-stream",
        "Content-Length": String(attachment.sizeBytes),
        "Content-Disposition": contentDisposition(attachment.filename, inline),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { attachmentId } = await context.params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ValidationError("The request body must be valid JSON.");
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new ValidationError("Tell us what to change.");
    }

    const record = body as Record<string, unknown>;
    const input: { caption?: string | null; isPrimary?: boolean } = {};

    if ("caption" in record) {
      if (record.caption !== null && typeof record.caption !== "string") {
        throw new ValidationError("That caption isn't valid.", {
          caption: ["Caption must be text."],
        });
      }
      input.caption = record.caption as string | null;
    }
    if ("isPrimary" in record) {
      if (typeof record.isPrimary !== "boolean") {
        throw new ValidationError("That primary choice isn't valid.", {
          isPrimary: ["Choose true or false."],
        });
      }
      input.isPrimary = record.isPrimary;
    }
    if (!("caption" in input) && !("isPrimary" in input)) {
      throw new ValidationError("Nothing to update.");
    }

    const attachment = await updateAttachment(actor, attachmentId, input);
    return jsonOk({ attachment });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { attachmentId } = await context.params;
    await deleteAttachment(actor, attachmentId);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
