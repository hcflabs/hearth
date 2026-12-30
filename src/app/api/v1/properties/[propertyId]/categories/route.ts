import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { createCategory, listCategories } from "@/server/services/inventory/categories";
import { createCategorySchema } from "@/server/validation/inventory";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const categories = await listCategories(actor, propertyId);
    return jsonOk({ categories });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(createCategorySchema, await readJson(request));
    const category = await createCategory(actor, propertyId, input);
    return jsonOk({ category }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
