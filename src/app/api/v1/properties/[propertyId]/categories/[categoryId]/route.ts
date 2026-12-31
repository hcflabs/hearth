import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { archiveCategory, updateCategory } from "@/server/services/inventory/categories";
import { updateCategorySchema } from "@/server/validation/inventory";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ categoryId: string }>;
}

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { categoryId } = await context.params;
  const input = parseBody(updateCategorySchema, await readJson(request));
  const category = await updateCategory(actor, categoryId, input);
  return jsonOk({ category });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { categoryId } = await context.params;
  await archiveCategory(actor, categoryId);
  return jsonOk({ ok: true });
});
