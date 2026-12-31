import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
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

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const property = await getProperty(actor, propertyId);
  return jsonOk({ property });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(updatePropertySchema, await readJson(request));
  const property = await updateProperty(actor, propertyId, input);
  return jsonOk({ property });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const property = await archiveProperty(actor, propertyId);
  return jsonOk({ property });
});
