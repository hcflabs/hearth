import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { previewBooklet } from "@/server/services/booklets";
import { previewBookletSchema } from "@/server/validation/booklets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(previewBookletSchema, await readJson(request));
  const preview = await previewBooklet(actor, propertyId, input);
  return jsonOk({ preview });
});
