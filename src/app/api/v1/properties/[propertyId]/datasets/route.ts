import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { createDataset, listDatasets } from "@/server/services/datasets";
import { createDatasetSchema } from "@/server/validation/datasets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const datasets = await listDatasets(actor, propertyId);
    return jsonOk({ datasets });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(createDatasetSchema, await readJson(request));
    const dataset = await createDataset(actor, propertyId, input);
    return jsonOk({ dataset }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
