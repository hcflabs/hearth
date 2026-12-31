import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  archivePlan,
  getPlan,
  updatePlan,
} from "@/server/services/inventory/maintenance";
import { updateMaintenancePlanSchema } from "@/server/validation/maintenance";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string; planId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { planId } = await context.params;
  const plan = await getPlan(actor, planId);
  return jsonOk({ plan });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { planId } = await context.params;
  const input = parseBody(updateMaintenancePlanSchema, await readJson(request));
  const plan = await updatePlan(actor, planId, input);
  return jsonOk({ plan });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { planId } = await context.params;
  await archivePlan(actor, planId);
  return jsonOk({ ok: true });
});
