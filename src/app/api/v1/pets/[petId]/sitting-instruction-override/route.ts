import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import {
  deletePetSittingInstructionOverride,
  getPetSittingInstructionOverride,
  putPetSittingInstructionOverride,
} from "@/server/services/pets/sittingInstructions";
import { petSittingInstructionOverrideSchema } from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const override = await getPetSittingInstructionOverride(actor, petId);
  return jsonOk({ override });
});

export const PUT = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const input = parseBody(petSittingInstructionOverrideSchema, await readJson(request));
  const override = await putPetSittingInstructionOverride(actor, petId, input);
  return jsonOk({ override });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const purge = new URL(request.url).searchParams.get("purge") === "true";
  await deletePetSittingInstructionOverride(actor, petId, purge);
  return jsonOk({ ok: true });
});
