import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createRoomProjectLink, listRoomProjectLinks } from "@/server/services/rooms";
import { createRoomProjectLinkSchema } from "@/server/validation/rooms";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const projectLinks = await listRoomProjectLinks(actor, roomId);
  return jsonOk({ projectLinks });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const input = parseBody(createRoomProjectLinkSchema, await readJson(request));
  const projectLink = await createRoomProjectLink(actor, roomId, input);
  return jsonOk({ projectLink }, 201);
});
