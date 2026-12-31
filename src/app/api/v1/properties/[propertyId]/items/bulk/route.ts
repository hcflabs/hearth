import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { bulkUpdateItems } from "@/server/services/inventory/items";
import { bulkItemsSchema } from "@/server/validation/items";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(bulkItemsSchema, await readJson(request));
  await bulkUpdateItems(actor, propertyId, input);
  return jsonOk({ ok: true });
});
