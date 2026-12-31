import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { archiveLocation, updateLocation } from "@/server/services/inventory/locations";
import { updateLocationSchema } from "@/server/validation/inventory";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ locationId: string }>;
}

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { locationId } = await context.params;
  const input = parseBody(updateLocationSchema, await readJson(request));
  const location = await updateLocation(actor, locationId, input);
  return jsonOk({ location });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { locationId } = await context.params;
  await archiveLocation(actor, locationId);
  return jsonOk({ ok: true });
});
