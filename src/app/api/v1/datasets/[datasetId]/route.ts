import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { archiveDataset, getDataset, updateDataset } from "@/server/services/datasets";
import { updateDatasetSchema } from "@/server/validation/datasets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ datasetId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { datasetId } = await context.params;
  const dataset = await getDataset(actor, datasetId);
  return jsonOk({ dataset });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { datasetId } = await context.params;
  const input = parseBody(updateDatasetSchema, await readJson(request));
  const dataset = await updateDataset(actor, datasetId, input);
  return jsonOk({ dataset });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { datasetId } = await context.params;
  const dataset = await archiveDataset(actor, datasetId);
  return jsonOk({ dataset });
});
