import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { deleteReading, updateReading } from "@/server/services/metrics";
import { updateReadingSchema } from "@/server/validation/metrics";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ metricId: string; readingId: string }>;
}

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { metricId, readingId } = await context.params;
  const input = parseBody(updateReadingSchema, await readJson(request));
  const reading = await updateReading(actor, metricId, readingId, input);
  return jsonOk({ reading });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { metricId, readingId } = await context.params;
  const reading = await deleteReading(actor, metricId, readingId);
  return jsonOk({ reading });
});
