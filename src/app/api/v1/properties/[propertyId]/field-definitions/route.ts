import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import {
  createFieldDefinition,
  listFieldDefinitions,
} from "@/server/services/inventory/fieldDefinitions";
import { createFieldDefinitionSchema } from "@/server/validation/inventory";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const fieldDefinitions = await listFieldDefinitions(actor, propertyId);
    return jsonOk({ fieldDefinitions });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(createFieldDefinitionSchema, await readJson(request));
    const fieldDefinition = await createFieldDefinition(actor, propertyId, input);
    return jsonOk({ fieldDefinition }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
