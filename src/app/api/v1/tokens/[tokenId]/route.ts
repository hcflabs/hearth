import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { revokeTokenKey } from "@/server/services/tokens";

interface RouteContext {
  params: Promise<{ tokenId: string }>;
}

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { tokenId } = await context.params;
  const key = await revokeTokenKey(actor, tokenId);
  return jsonOk({ ok: true, key });
});
