import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { archiveCategory, updateCategory } from "@/server/services/inventory/categories";
import { updateCategorySchema } from "@/server/validation/inventory";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ categoryId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { categoryId } = await context.params;
    const input = parseBody(updateCategorySchema, await readJson(request));
    const category = await updateCategory(actor, categoryId, input);
    return jsonOk({ category });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { categoryId } = await context.params;
    await archiveCategory(actor, categoryId);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
