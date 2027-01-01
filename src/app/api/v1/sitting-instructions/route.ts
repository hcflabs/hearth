import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import {
  createSittingInstruction,
  listSittingInstructions,
} from "@/server/services/pets/sittingInstructions";
import {
  createSittingInstructionSchema,
  parseIncludeArchived,
  parsePagination,
  parseSittingInstructionKindQuery,
  parseSittingInstructionPetQuery,
  parseSittingInstructionScopeQuery,
} from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const url = new URL(request.url);
  const { page, limit } = parsePagination(url.searchParams);
  const result = await listSittingInstructions(actor, {
    kind: parseSittingInstructionKindQuery(url.searchParams),
    scope: parseSittingInstructionScopeQuery(url.searchParams),
    petId: parseSittingInstructionPetQuery(url.searchParams),
    includeArchived: parseIncludeArchived(url.searchParams),
    page,
    limit,
  });
  return jsonOk(result);
});

export const POST = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const input = parseBody(createSittingInstructionSchema, await readJson(request));
  const sittingInstruction = await createSittingInstruction(actor, input);
  return jsonOk({ sittingInstruction }, 201);
});
