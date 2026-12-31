import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import { unlinkProjectFromRoom } from "@/server/services/rooms";

interface RouteContext {
  params: Promise<{ roomId: string; projectId: string }>;
}

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId, projectId } = await context.params;
  await unlinkProjectFromRoom(actor, roomId, projectId);
  return jsonOk({ ok: true });
});
