import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { ValidationError } from "@/server/http/errors";
import {
  addReading,
  getMetricSeries,
  listReadings,
} from "@/server/services/metrics";
import { createReadingSchema, metricReadingsQuerySchema } from "@/server/validation/metrics";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ metricId: string }>;
}

function queryObject(url: URL): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    if (value.trim() !== "") raw[key] = value;
  }
  return raw;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { metricId } = await context.params;
    const url = new URL(request.url);
    const query = parseBody(metricReadingsQuerySchema, queryObject(url));

    if (query.bucket) {
      if (!query.from || !query.to) {
        throw new ValidationError("Choose a start and end date for the series.", {
          from: ["Pick a start and end date for the series."],
        });
      }
      const series = await getMetricSeries(actor, metricId, {
        from: query.from,
        to: query.to,
        bucket: query.bucket,
      });
      return jsonOk({ series });
    }

    const readings = await listReadings(actor, metricId, {
      from: query.from,
      to: query.to,
    });
    return jsonOk({ readings });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { metricId } = await context.params;
    const input = parseBody(createReadingSchema, await readJson(request));
    const reading = await addReading(actor, metricId, input);
    return jsonOk({ reading }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
