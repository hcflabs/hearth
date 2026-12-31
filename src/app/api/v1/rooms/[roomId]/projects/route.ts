import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import { linkProjectToRoom, listRoomProjects } from "@/server/services/rooms";
import { parseBody, readJson } from "@/server/validation/properties";
import { linkRoomProjectSchema } from "@/server/validation/rooms";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const projects = await listRoomProjects(actor, roomId);
  return jsonOk({ projects });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const input = parseBody(linkRoomProjectSchema, await readJson(request));
  const link = await linkProjectToRoom(actor, roomId, input.projectId);
  return jsonOk({ link }, 201);
});
