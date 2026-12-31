import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import { createRoomChange, listRoomChanges } from "@/server/services/rooms";
import { parseBody, readJson } from "@/server/validation/properties";
import { createRoomChangeSchema } from "@/server/validation/rooms";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const changes = await listRoomChanges(actor, roomId);
  return jsonOk({ changes });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const input = parseBody(createRoomChangeSchema, await readJson(request));
  const change = await createRoomChange(actor, roomId, input);
  return jsonOk({ change }, 201);
});
