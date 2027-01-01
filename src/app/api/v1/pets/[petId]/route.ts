import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  archivePet,
  getPet,
  purgePet,
  updatePet,
} from "@/server/services/pets/pets";
import { updatePetSchema } from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const pet = await getPet(actor, petId);
  return jsonOk({ pet });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const input = parseBody(updatePetSchema, await readJson(request));
  const pet = await updatePet(actor, petId, input);
  return jsonOk({ pet });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const url = new URL(request.url);
  if (url.searchParams.get("purge") === "true") {
    await purgePet(actor, petId);
  } else {
    await archivePet(actor, petId);
  }
  return jsonOk({ ok: true });
});
