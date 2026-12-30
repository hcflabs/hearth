import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { archiveLocation, updateLocation } from "@/server/services/inventory/locations";
import { updateLocationSchema } from "@/server/validation/inventory";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ locationId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { locationId } = await context.params;
    const input = parseBody(updateLocationSchema, await readJson(request));
    const location = await updateLocation(actor, locationId, input);
    return jsonOk({ location });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { locationId } = await context.params;
    await archiveLocation(actor, locationId);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
