import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { archiveMetric, getMetric, updateMetric } from "@/server/services/metrics";
import { updateMetricSchema } from "@/server/validation/metrics";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ metricId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { metricId } = await context.params;
  const metric = await getMetric(actor, metricId);
  return jsonOk({ metric });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { metricId } = await context.params;
  const input = parseBody(updateMetricSchema, await readJson(request));
  const metric = await updateMetric(actor, metricId, input);
  return jsonOk({ metric });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { metricId } = await context.params;
  const metric = await archiveMetric(actor, metricId);
  return jsonOk({ metric });
});
