import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { linkItemRoom, listItemRooms } from "@/server/services/inventory/rooms";
import { linkItemRoomSchema } from "@/server/validation/items";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ itemId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { itemId } = await context.params;
  const rooms = await listItemRooms(actor, itemId);
  return jsonOk({ rooms, total: rooms.length });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { itemId } = await context.params;
  const input = parseBody(linkItemRoomSchema, await readJson(request));
  const room = await linkItemRoom(actor, itemId, { roomId: input.roomId });
  return jsonOk({ room }, 201);
});
