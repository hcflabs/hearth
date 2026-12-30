import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { revokeTokenKey } from "@/server/services/tokens";

interface RouteContext {
  params: Promise<{ tokenId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { tokenId } = await context.params;
    const key = await revokeTokenKey(actor, tokenId);
    return jsonOk({ ok: true, key });
  } catch (error) {
    return jsonError(error);
  }
}
