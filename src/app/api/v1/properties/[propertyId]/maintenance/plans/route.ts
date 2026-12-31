import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createPlan, listPlans, type PlanFilter } from "@/server/services/inventory/maintenance";
import {
  createMaintenancePlanSchema,
  planFilterSchema,
} from "@/server/validation/maintenance";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

function parseFilter(value: string | null): PlanFilter {
  if (!value) return "all";
  const parsed = planFilterSchema.safeParse(value);
  return parsed.success ? parsed.data : "all";
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const url = new URL(request.url);
  const filter = parseFilter(url.searchParams.get("filter"));
  const itemId = url.searchParams.get("itemId") ?? undefined;
  const plans = await listPlans(actor, propertyId, filter, itemId);
  return jsonOk({ plans });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(createMaintenancePlanSchema, await readJson(request));
  const plan = await createPlan(actor, propertyId, input);
  return jsonOk({ plan }, 201);
});
