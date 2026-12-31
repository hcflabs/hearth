import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import { archiveRoomChange, updateRoomChange } from "@/server/services/rooms";
import { parseBody, readJson } from "@/server/validation/properties";
import { updateRoomChangeSchema } from "@/server/validation/rooms";

interface RouteContext {
  params: Promise<{ roomId: string; changeId: string }>;
}

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { changeId } = await context.params;
  const input = parseBody(updateRoomChangeSchema, await readJson(request));
  const change = await updateRoomChange(actor, changeId, input);
  return jsonOk({ change });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { changeId } = await context.params;
  const change = await archiveRoomChange(actor, changeId);
  return jsonOk({ change, ok: true });
});
