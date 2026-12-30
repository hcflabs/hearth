import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { archiveMetric, getMetric, updateMetric } from "@/server/services/metrics";
import { updateMetricSchema } from "@/server/validation/metrics";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ metricId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { metricId } = await context.params;
    const metric = await getMetric(actor, metricId);
    return jsonOk({ metric });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { metricId } = await context.params;
    const input = parseBody(updateMetricSchema, await readJson(request));
    const metric = await updateMetric(actor, metricId, input);
    return jsonOk({ metric });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { metricId } = await context.params;
    const metric = await archiveMetric(actor, metricId);
    return jsonOk({ metric });
  } catch (error) {
    return jsonError(error);
  }
}
