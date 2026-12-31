import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import { archiveRoom, getRoom, updateRoom } from "@/server/services/rooms";
import { parseBody, readJson } from "@/server/validation/properties";
import { updateRoomSchema } from "@/server/validation/rooms";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const room = await getRoom(actor, roomId);
  return jsonOk({ room });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const input = parseBody(updateRoomSchema, await readJson(request));
  const room = await updateRoom(actor, roomId, input);
  return jsonOk({ room });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const room = await archiveRoom(actor, roomId);
  return jsonOk({ room, ok: true });
});
