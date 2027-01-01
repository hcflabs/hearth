import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { archiveRoom, getRoomDesign, updateRoom } from "@/server/services/rooms";
import { updateRoomSchema } from "@/server/validation/rooms";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const room = await getRoomDesign(actor, roomId);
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
  await archiveRoom(actor, roomId);
  return jsonOk({ ok: true });
});
