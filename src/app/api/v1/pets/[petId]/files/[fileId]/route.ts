import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  deletePetFile,
  getFile,
  updatePetFile,
} from "@/server/services/pets/files";
import { updateFileSchema } from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string; fileId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, fileId } = await context.params;
  const file = await getFile(actor, petId, fileId);
  return jsonOk({ file });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, fileId } = await context.params;
  const input = parseBody(updateFileSchema, await readJson(request));
  const file = await updatePetFile(actor, petId, fileId, input);
  return jsonOk({ file });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, fileId } = await context.params;
  await deletePetFile(actor, petId, fileId);
  return jsonOk({ ok: true });
});
