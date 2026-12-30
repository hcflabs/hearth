import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { createLocation, listLocations } from "@/server/services/inventory/locations";
import { createLocationSchema } from "@/server/validation/inventory";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const locations = await listLocations(actor, propertyId);
    return jsonOk({ locations });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(createLocationSchema, await readJson(request));
    const location = await createLocation(actor, propertyId, input);
    return jsonOk({ location }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
