import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  createInsurancePolicy,
  listInsurancePolicies,
} from "@/server/services/pets/insurance";
import {
  createInsurancePolicySchema,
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
  const result = await listInsurancePolicies(actor, petId, {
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
  const input = parseBody(createInsurancePolicySchema, await readJson(request));
  const insurancePolicy = await createInsurancePolicy(actor, petId, input);
  return jsonOk({ insurancePolicy }, 201);
});
