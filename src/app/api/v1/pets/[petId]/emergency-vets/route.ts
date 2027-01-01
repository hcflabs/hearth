import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  createEmergencyVet,
  listEmergencyVets,
} from "@/server/services/pets/emergencyVets";
import {
  createEmergencyVetSchema,
  parseIncludeArchived,
  parsePagination,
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
  const { page, limit } = parsePagination(url.searchParams);
  const result = await listEmergencyVets(actor, petId, {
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
  const input = parseBody(createEmergencyVetSchema, await readJson(request));
  const emergencyVet = await createEmergencyVet(actor, petId, input);
  return jsonOk({ emergencyVet }, 201);
});
