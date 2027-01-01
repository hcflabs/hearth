import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { config } from "@/server/config";
import { createVaccination, listVaccinations } from "@/server/services/pets/vaccinations";
import {
  createVaccinationSchema,
  parseIncludeArchived,
  parsePagination,
  parseVaccinationStatusQuery,
  parseWithinDays,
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
  const result = await listVaccinations(actor, petId, {
    status: parseVaccinationStatusQuery(url.searchParams),
    withinDays: parseWithinDays(url.searchParams, config.VACCINATION_ALERT_DAYS),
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
  const input = parseBody(createVaccinationSchema, await readJson(request));
  const vaccination = await createVaccination(actor, petId, input);
  return jsonOk({ vaccination }, 201);
});
