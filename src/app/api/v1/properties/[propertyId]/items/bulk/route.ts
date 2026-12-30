import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { bulkUpdateItems } from "@/server/services/inventory/items";
import { bulkItemsSchema } from "@/server/validation/items";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(bulkItemsSchema, await readJson(request));
    await bulkUpdateItems(actor, propertyId, input);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
