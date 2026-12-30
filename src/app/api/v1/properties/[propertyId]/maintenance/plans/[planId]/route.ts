import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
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

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { planId } = await context.params;
    const plan = await getPlan(actor, planId);
    return jsonOk({ plan });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { planId } = await context.params;
    const input = parseBody(updateMaintenancePlanSchema, await readJson(request));
    const plan = await updatePlan(actor, planId, input);
    return jsonOk({ plan });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { planId } = await context.params;
    await archivePlan(actor, planId);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
