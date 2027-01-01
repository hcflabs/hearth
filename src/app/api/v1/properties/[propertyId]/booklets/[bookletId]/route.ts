import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { getBookletDraft, updateBookletDraft } from "@/server/services/booklets";
import { updateBookletDraftSchema } from "@/server/validation/booklets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string; bookletId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId, bookletId } = await context.params;
  const draft = await getBookletDraft(actor, propertyId, bookletId);
  return jsonOk({ draft });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId, bookletId } = await context.params;
  const input = parseBody(updateBookletDraftSchema, await readJson(request));
  const draft = await updateBookletDraft(actor, propertyId, bookletId, input);
  return jsonOk({ draft });
});
