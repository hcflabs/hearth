import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createWeight, listWeights } from "@/server/services/pets/weights";
import {
  createWeightSchema,
  parseDateQueryParam,
  parseIncludeArchived,
  parsePagination,
  parseWeightOrderQuery,
} from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const url = new URL(request.url);
  const { page, limit } = parsePagination(url.searchParams, 100);
  const result = await listWeights(actor, petId, {
    from: parseDateQueryParam(url.searchParams, "from"),
    to: parseDateQueryParam(url.searchParams, "to"),
    order: parseWeightOrderQuery(url.searchParams),
    includeArchived: parseIncludeArchived(url.searchParams),
    page,
    limit,
  });
  return jsonOk(result);
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const input = parseBody(createWeightSchema, await readJson(request));
  const weight = await createWeight(actor, petId, input);
  return jsonOk({ weight }, 201);
});
