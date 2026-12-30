import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { getItemLabel } from "@/server/services/inventory/labels";

interface RouteContext {
  params: Promise<{ itemId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { itemId } = await context.params;
    const label = await getItemLabel(actor, itemId);
    return jsonOk({ label });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { itemId } = await context.params;
    const label = await getItemLabel(actor, itemId);
    return jsonOk({ label });
  } catch (error) {
    return jsonError(error);
  }
}
