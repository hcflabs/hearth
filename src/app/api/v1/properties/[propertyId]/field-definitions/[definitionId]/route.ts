import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import {
  archiveFieldDefinition,
  updateFieldDefinition,
} from "@/server/services/inventory/fieldDefinitions";
import { updateFieldDefinitionSchema } from "@/server/validation/inventory";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ definitionId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { definitionId } = await context.params;
    const input = parseBody(updateFieldDefinitionSchema, await readJson(request));
    const fieldDefinition = await updateFieldDefinition(actor, definitionId, input);
    return jsonOk({ fieldDefinition });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { definitionId } = await context.params;
    await archiveFieldDefinition(actor, definitionId);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
