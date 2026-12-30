import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { linkItems, listLinks, unlinkItem } from "@/server/services/inventory/links";
import { linkItemSchema, unlinkItemSchema } from "@/server/validation/loans";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ itemId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { itemId } = await context.params;
    const links = await listLinks(actor, itemId);
    return jsonOk({ links });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { itemId } = await context.params;
    const input = parseBody(linkItemSchema, await readJson(request));
    const link = await linkItems(actor, itemId, {
      relatedItemId: input.relatedItemId,
      relation: input.relation,
      notes: input.notes,
    });
    return jsonOk({ link }, 201);
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    await context.params;
    const url = new URL(request.url);
    let linkId = url.searchParams.get("linkId") ?? "";
    if (!linkId) {
      const body = await readJson(request).catch(() => ({}));
      if (body && typeof body === "object" && "linkId" in body) {
        const candidate = (body as { linkId?: unknown }).linkId;
        if (typeof candidate === "string") linkId = candidate;
      }
    }
    const input = parseBody(unlinkItemSchema, { linkId });
    await unlinkItem(actor, input.linkId);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
