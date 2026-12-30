import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { createMetric, listMetrics } from "@/server/services/metrics";
import { createMetricSchema } from "@/server/validation/metrics";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const metrics = await listMetrics(actor, propertyId);
    return jsonOk({ metrics });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(createMetricSchema, await readJson(request));
    const metric = await createMetric(actor, propertyId, input);
    return jsonOk({ metric }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
