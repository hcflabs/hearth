import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createItem, listItems } from "@/server/services/inventory/items";
import { createItemSchema, itemListQuerySchema } from "@/server/validation/items";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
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
  
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(createItemSchema, await readJson(request));
  const item = await createItem(actor, propertyId, input);
  return jsonOk({ item }, 201);
});
