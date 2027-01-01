import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createBookletDraft, listBookletDrafts } from "@/server/services/booklets";
import { createBookletDraftSchema } from "@/server/validation/booklets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const drafts = await listBookletDrafts(actor, propertyId);
  return jsonOk({ drafts });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(createBookletDraftSchema, await readJson(request));
  const draft = await createBookletDraft(actor, propertyId, input);
  return jsonOk({ draft }, 201);
});
