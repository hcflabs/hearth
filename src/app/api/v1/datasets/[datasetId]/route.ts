import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { archiveDataset, getDataset, updateDataset } from "@/server/services/datasets";
import { updateDatasetSchema } from "@/server/validation/datasets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ datasetId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { datasetId } = await context.params;
    const dataset = await getDataset(actor, datasetId);
    return jsonOk({ dataset });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { datasetId } = await context.params;
    const input = parseBody(updateDatasetSchema, await readJson(request));
    const dataset = await updateDataset(actor, datasetId, input);
    return jsonOk({ dataset });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { datasetId } = await context.params;
    const dataset = await archiveDataset(actor, datasetId);
    return jsonOk({ dataset });
  } catch (error) {
    return jsonError(error);
  }
}
