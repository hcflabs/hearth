import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { archiveItem, getItem, purgeItem, updateItem } from "@/server/services/inventory/items";
import { updateItemSchema } from "@/server/validation/items";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ itemId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { itemId } = await context.params;
    const item = await getItem(actor, itemId);
    return jsonOk({ item });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { itemId } = await context.params;
    const input = parseBody(updateItemSchema, await readJson(request));
    const item = await updateItem(actor, itemId, input);
    return jsonOk({ item });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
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
  } catch (error) {
    return jsonError(error);
  }
}
