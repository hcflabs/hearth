import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { previewBookletDraft } from "@/server/services/booklets";

interface RouteContext {
  params: Promise<{ propertyId: string; bookletId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId, bookletId } = await context.params;
  const preview = await previewBookletDraft(actor, propertyId, bookletId);
  return jsonOk({ preview });
});
