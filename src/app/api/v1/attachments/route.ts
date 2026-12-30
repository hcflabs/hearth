import { getActor } from "@/server/auth/actor";
import { ValidationError } from "@/server/http/errors";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { listAttachments, saveUpload } from "@/server/services/inventory/attachments";
import type { AttachmentEntityType, AttachmentKind } from "@/server/db/schema/attachments";

function requireFormFile(value: FormDataEntryValue | null): File {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value.arrayBuffer !== "function" ||
    typeof value.size !== "number" ||
    typeof value.type !== "string"
  ) {
    throw new ValidationError("Choose a file to upload.", {
      file: ["A file is required."],
    });
  }
  return value;
}

function formString(form: FormData, key: string): string | undefined {
  const value = form.get(key);
  return typeof value === "string" ? value : undefined;
}

export async function GET(request: Request) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const url = new URL(request.url);
    const propertyId = url.searchParams.get("propertyId") ?? "";
    const entityType = (url.searchParams.get("entityType") ?? "") as AttachmentEntityType;
    const entityId = url.searchParams.get("entityId") ?? "";
    const attachments = await listAttachments(actor, { propertyId, entityType, entityId });
    return jsonOk({ attachments });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await getActor(request);
    requireActor(actor);

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new ValidationError("Upload a file using the upload form.");
    }

    const file = requireFormFile(form.get("file"));
    const propertyId = formString(form, "propertyId") ?? "";
    const entityType = (formString(form, "entityType") ?? "") as AttachmentEntityType;
    const entityId = formString(form, "entityId") ?? "";
    const kind = (formString(form, "kind") ?? "") as AttachmentKind;
    const caption = formString(form, "caption") ?? null;

    const attachment = await saveUpload(actor, {
      propertyId,
      entityType,
      entityId,
      kind,
      file,
      caption,
    });
    return jsonOk({ attachment }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
