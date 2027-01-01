import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createRoom, listRooms } from "@/server/services/rooms";
import { createRoomSchema, roomListQuerySchema } from "@/server/validation/rooms";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const url = new URL(request.url);
  const query = parseBody(roomListQuerySchema, {
    search: url.searchParams.get("search") ?? undefined,
    roomType: url.searchParams.get("roomType") ?? undefined,
    includeArchived: url.searchParams.get("includeArchived") === "true",
  });
  const rooms = await listRooms(actor, propertyId, query);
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
