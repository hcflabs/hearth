import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import {
  archiveProperty,
  getProperty,
  updateProperty,
} from "@/server/services/properties";
import {
  parseBody,
  readJson,
  updatePropertySchema,
} from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const property = await getProperty(actor, propertyId);
    return jsonOk({ property });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(updatePropertySchema, await readJson(request));
    const property = await updateProperty(actor, propertyId, input);
    return jsonOk({ property });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const property = await archiveProperty(actor, propertyId);
    return jsonOk({ property });
  } catch (error) {
    return jsonError(error);
  }
}
