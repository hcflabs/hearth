import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  deleteHandlingInstructions,
  getHandlingInstructions,
  putHandlingInstructions,
} from "@/server/services/pets/handlingInstructions";
import { handlingInstructionsSchema } from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const handlingInstructions = await getHandlingInstructions(actor, petId);
  return jsonOk({ handlingInstructions });
});

export const PUT = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const input = parseBody(handlingInstructionsSchema, await readJson(request));
  const handlingInstructions = await putHandlingInstructions(actor, petId, input);
  return jsonOk({ handlingInstructions });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const purge = new URL(request.url).searchParams.get("purge") === "true";
  await deleteHandlingInstructions(actor, petId, purge);
  return jsonOk({ ok: true });
});
