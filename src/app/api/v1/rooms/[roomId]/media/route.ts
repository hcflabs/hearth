import { getActor } from "@/server/auth/actor";
import { ValidationError } from "@/server/http/errors";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { listRoomMedia, uploadRoomMedia } from "@/server/services/rooms";
import { roomMediaListQuerySchema } from "@/server/validation/rooms";
import { parseBody } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

function requireFormFile(value: FormDataEntryValue | null): File {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value.arrayBuffer !== "function" ||
    typeof value.size !== "number" ||
    typeof value.type !== "string"
  ) {
    throw new ValidationError("Choose a photo to upload.", {
      file: ["A file is required."],
    });
  }
  return value;
}

function formString(form: FormData, key: string): string | undefined {
  const value = form.get(key);
  return typeof value === "string" ? value : undefined;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const url = new URL(request.url);
  const query = parseBody(roomMediaListQuerySchema, {
    category: url.searchParams.get("category") ?? undefined,
    includeArchived: url.searchParams.get("includeArchived") === "true",
  });
  const media = await listRoomMedia(actor, roomId, query);
  return jsonOk({ media });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ValidationError("Upload a photo using the upload form.");
  }

  const file = requireFormFile(form.get("file"));
  const category = formString(form, "category") ?? "";
  const caption = formString(form, "caption") ?? null;

  const media = await uploadRoomMedia(actor, roomId, { file, category, caption });
  return jsonOk({ media }, 201);
});
