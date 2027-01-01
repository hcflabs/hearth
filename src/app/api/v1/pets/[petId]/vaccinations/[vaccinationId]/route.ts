import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  deleteVaccination,
  getVaccination,
  updateVaccination,
} from "@/server/services/pets/vaccinations";
import { updateVaccinationSchema } from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string; vaccinationId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, vaccinationId } = await context.params;
  const vaccination = await getVaccination(actor, petId, vaccinationId);
  return jsonOk({ vaccination });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, vaccinationId } = await context.params;
  const input = parseBody(updateVaccinationSchema, await readJson(request));
  const vaccination = await updateVaccination(actor, petId, vaccinationId, input);
  return jsonOk({ vaccination });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, vaccinationId } = await context.params;
  const purge = new URL(request.url).searchParams.get("purge") === "true";
  await deleteVaccination(actor, petId, vaccinationId, purge);
  return jsonOk({ ok: true });
});
