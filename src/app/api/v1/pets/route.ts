import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createPet, listPets } from "@/server/services/pets/pets";
import {
  createPetSchema,
  parseIncludeArchived,
  parsePagination,
  parsePetSortQuery,
} from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const url = new URL(request.url);
  const { page, limit } = parsePagination(url.searchParams);
  const result = await listPets(actor, {
    q: url.searchParams.get("q") ?? undefined,
    species: url.searchParams.get("species") ?? undefined,
    includeArchived: parseIncludeArchived(url.searchParams),
    sort: parsePetSortQuery(url.searchParams),
    page,
    limit,
  });
  return jsonOk(result);
});

export const POST = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const input = parseBody(createPetSchema, await readJson(request));
  const pet = await createPet(actor, input);
  return jsonOk({ pet }, 201);
});
