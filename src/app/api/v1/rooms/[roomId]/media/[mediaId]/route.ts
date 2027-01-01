import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { deleteRoomMedia, getRoomMedia, updateRoomMedia } from "@/server/services/rooms";
import { updateRoomMediaSchema } from "@/server/validation/rooms";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ roomId: string; mediaId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId, mediaId } = await context.params;
  const media = await getRoomMedia(actor, roomId, mediaId);
  return jsonOk({ media });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId, mediaId } = await context.params;
  const input = parseBody(updateRoomMediaSchema, await readJson(request));
  const media = await updateRoomMedia(actor, roomId, mediaId, input);
  return jsonOk({ media });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId, mediaId } = await context.params;
  await deleteRoomMedia(actor, roomId, mediaId);
  return jsonOk({ ok: true });
});
