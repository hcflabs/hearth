import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { getEffectiveFieldSet } from "@/server/services/inventory/fieldDefinitions";
import { effectiveFieldQuerySchema } from "@/server/validation/inventory";
import { parseBody } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const url = new URL(request.url);
  const query = parseBody(effectiveFieldQuerySchema, {
    template: url.searchParams.get("template") ?? url.searchParams.get("type") ?? undefined,
  });
  const effective = await getEffectiveFieldSet(actor, propertyId, query.template);
  return jsonOk(effective);
});
