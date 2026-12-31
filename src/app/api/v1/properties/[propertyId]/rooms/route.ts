import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import { createRoom, listRooms } from "@/server/services/rooms";
import { parseBody, readJson } from "@/server/validation/properties";
import { createRoomSchema } from "@/server/validation/rooms";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const roomType = new URL(request.url).searchParams.get("type") ?? undefined;
  const rooms = await listRooms(actor, propertyId, { roomType });
  return jsonOk({ rooms });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(createRoomSchema, await readJson(request));
  const room = await createRoom(actor, propertyId, input);
  return jsonOk({ room }, 201);
});
