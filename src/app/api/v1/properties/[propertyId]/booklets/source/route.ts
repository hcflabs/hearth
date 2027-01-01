import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { getBookletSource } from "@/server/services/booklets";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const source = await getBookletSource(actor, propertyId);
  return jsonOk({ source });
});
