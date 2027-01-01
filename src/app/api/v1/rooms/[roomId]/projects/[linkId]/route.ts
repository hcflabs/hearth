import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { deleteRoomProjectLink } from "@/server/services/rooms";

interface RouteContext {
  params: Promise<{ roomId: string; linkId: string }>;
}

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId, linkId } = await context.params;
  await deleteRoomProjectLink(actor, roomId, linkId);
  return jsonOk({ ok: true });
});
