import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  archiveFieldDefinition,
  updateFieldDefinition,
} from "@/server/services/inventory/fieldDefinitions";
import { updateFieldDefinitionSchema } from "@/server/validation/inventory";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ definitionId: string }>;
}

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { definitionId } = await context.params;
  const input = parseBody(updateFieldDefinitionSchema, await readJson(request));
  const fieldDefinition = await updateFieldDefinition(actor, definitionId, input);
  return jsonOk({ fieldDefinition });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { definitionId } = await context.params;
  await archiveFieldDefinition(actor, definitionId);
  return jsonOk({ ok: true });
});
