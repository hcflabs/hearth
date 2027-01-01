import { getActor } from "@/server/auth/actor";
import { ValidationError } from "@/server/http/errors";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { listFiles, uploadPetFile } from "@/server/services/pets/files";
import {
  parsePagination,
  parseUuidQueryParam,
  petFileKindSchema,
} from "@/server/validation/pets";
import type { PetFileKind } from "@/server/db/schema/pets";

interface RouteContext {
  params: Promise<{ petId: string }>;
}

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

function parseBooleanForm(value: string | undefined, field: string): boolean | undefined {
  if (value === undefined || value === "") return undefined;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new ValidationError("Choose true or false.", { [field]: ["Choose true or false."] });
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const url = new URL(request.url);
  const { page, limit } = parsePagination(url.searchParams);

  const rawKind = url.searchParams.get("kind");
  let kind: PetFileKind | null = null;
  if (rawKind) {
    const parsed = petFileKindSchema.safeParse(rawKind);
    if (!parsed.success) {
      throw new ValidationError("Choose a valid file kind.", {
        kind: ["Choose photo, document, medical record, insurance, or other."],
      });
    }
    kind = parsed.data;
  }

  const result = await listFiles(actor, petId, {
    healthRecordId: parseUuidQueryParam(url.searchParams, "healthRecordId"),
    kind,
    page,
    limit,
  });
  return jsonOk(result);
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ValidationError("Upload a file using the upload form.");
  }

  const file = requireFormFile(form.get("file"));
  const kind = formString(form, "kind") ?? "";
  const healthRecordId = formString(form, "healthRecordId") || null;
  const caption = formString(form, "caption") ?? null;
  const isPrimary = parseBooleanForm(formString(form, "isPrimary"), "isPrimary");

  const created = await uploadPetFile(actor, petId, {
    file,
    kind,
    healthRecordId,
    caption,
    isPrimary,
  });
  return jsonOk({ file: created }, 201);
});
