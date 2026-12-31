import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  createFieldDefinition,
  listFieldDefinitions,
} from "@/server/services/inventory/fieldDefinitions";
import { createFieldDefinitionSchema } from "@/server/validation/inventory";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const fieldDefinitions = await listFieldDefinitions(actor, propertyId);
  return jsonOk({ fieldDefinitions });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(createFieldDefinitionSchema, await readJson(request));
  const fieldDefinition = await createFieldDefinition(actor, propertyId, input);
  return jsonOk({ fieldDefinition }, 201);
});
