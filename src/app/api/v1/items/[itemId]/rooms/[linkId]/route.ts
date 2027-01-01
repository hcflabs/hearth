import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { unlinkItemRoom } from "@/server/services/inventory/rooms";

interface RouteContext {
  params: Promise<{ itemId: string; linkId: string }>;
}

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { itemId, linkId } = await context.params;
  await unlinkItemRoom(actor, itemId, linkId);
  return jsonOk({ ok: true });
});
