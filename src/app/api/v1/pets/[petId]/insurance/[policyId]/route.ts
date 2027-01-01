import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  deleteInsurancePolicy,
  getInsurancePolicy,
  updateInsurancePolicy,
} from "@/server/services/pets/insurance";
import { updateInsurancePolicySchema } from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string; policyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, policyId } = await context.params;
  const insurancePolicy = await getInsurancePolicy(actor, petId, policyId);
  return jsonOk({ insurancePolicy });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, policyId } = await context.params;
  const input = parseBody(updateInsurancePolicySchema, await readJson(request));
  const insurancePolicy = await updateInsurancePolicy(actor, petId, policyId, input);
  return jsonOk({ insurancePolicy });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, policyId } = await context.params;
  const purge = new URL(request.url).searchParams.get("purge") === "true";
  await deleteInsurancePolicy(actor, petId, policyId, purge);
  return jsonOk({ ok: true });
});
