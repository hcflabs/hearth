import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  deleteEmergencyVet,
  getEmergencyVet,
  updateEmergencyVet,
} from "@/server/services/pets/emergencyVets";
import { updateEmergencyVetSchema } from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string; vetId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, vetId } = await context.params;
  const emergencyVet = await getEmergencyVet(actor, petId, vetId);
  return jsonOk({ emergencyVet });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, vetId } = await context.params;
  const input = parseBody(updateEmergencyVetSchema, await readJson(request));
  const emergencyVet = await updateEmergencyVet(actor, petId, vetId, input);
  return jsonOk({ emergencyVet });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, vetId } = await context.params;
  const purge = new URL(request.url).searchParams.get("purge") === "true";
  await deleteEmergencyVet(actor, petId, vetId, purge);
  return jsonOk({ ok: true });
});
