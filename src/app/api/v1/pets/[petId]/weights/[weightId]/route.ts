import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  deleteWeight,
  getWeight,
  updateWeight,
} from "@/server/services/pets/weights";
import { updateWeightSchema } from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string; weightId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, weightId } = await context.params;
  const weight = await getWeight(actor, petId, weightId);
  return jsonOk({ weight });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, weightId } = await context.params;
  const input = parseBody(updateWeightSchema, await readJson(request));
  const weight = await updateWeight(actor, petId, weightId, input);
  return jsonOk({ weight });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, weightId } = await context.params;
  const purge = new URL(request.url).searchParams.get("purge") === "true";
  await deleteWeight(actor, petId, weightId, purge);
  return jsonOk({ ok: true });
});
