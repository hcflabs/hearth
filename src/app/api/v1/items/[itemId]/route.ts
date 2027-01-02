import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { archiveItem, getItem, purgeItem, updateItem } from "@/server/services/inventory/items";
import { listItemRooms } from "@/server/services/inventory/rooms";
import { updateItemSchema } from "@/server/validation/items";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ itemId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { itemId } = await context.params;
  const item = await getItem(actor, itemId);
  const roomLinks = await listItemRooms(actor, itemId, { requiredScopes: ["read:item"] });
  return jsonOk({ item, roomLinks });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { itemId } = await context.params;
  const input = parseBody(updateItemSchema, await readJson(request));
  const item = await updateItem(actor, itemId, input);
  return jsonOk({ item });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { itemId } = await context.params;
  const url = new URL(request.url);
  if (url.searchParams.get("purge") === "true") {
    await purgeItem(actor, itemId);
  } else {
    await archiveItem(actor, itemId);
  }
  return jsonOk({ ok: true });
});
