import { assertScopes } from "@/server/auth/scopes";
import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { COMMON_ITEM_FIELD_KEYS, getTemplate } from "@/server/services/inventory/templates";

interface RouteContext {
  params: Promise<{ templateId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  assertScopes(actor, ["read:item"]);
  const { templateId } = await context.params;
  const template = getTemplate(templateId);
  return jsonOk({ template, commonFields: [...COMMON_ITEM_FIELD_KEYS] });
});
