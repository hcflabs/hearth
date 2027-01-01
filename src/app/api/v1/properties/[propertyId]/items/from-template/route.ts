import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { instantiateItemFromTemplate } from "@/server/services/inventory/templates";
import { instantiateItemSchema } from "@/server/validation/templates";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(instantiateItemSchema, await readJson(request));
  const item = await instantiateItemFromTemplate(actor, propertyId, input);
  return jsonOk({ item }, 201);
});
