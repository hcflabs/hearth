import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { createItem, listItems } from "@/server/services/inventory/items";
import { createItemSchema, itemListQuerySchema } from "@/server/validation/items";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;

    const url = new URL(request.url);
    const raw: Record<string, string> = {};
    for (const [key, value] of url.searchParams) {
      if (value !== "") raw[key] = value;
    }
    const query = parseBody(itemListQuerySchema, raw);
    const result = await listItems(actor, propertyId, query);
    return jsonOk({
      items: result.rows,
      total: result.total,
      page: result.page,
      limit: result.limit,
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(createItemSchema, await readJson(request));
    const item = await createItem(actor, propertyId, input);
    return jsonOk({ item }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
