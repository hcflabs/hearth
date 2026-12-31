import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { getItemLabel } from "@/server/services/inventory/labels";

interface RouteContext {
  params: Promise<{ itemId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { itemId } = await context.params;
  const label = await getItemLabel(actor, itemId);
  return jsonOk({ label });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { itemId } = await context.params;
  const label = await getItemLabel(actor, itemId);
  return jsonOk({ label });
});
