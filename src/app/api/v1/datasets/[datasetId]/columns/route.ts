import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { updateColumns } from "@/server/services/datasets";
import { updateColumnsSchema } from "@/server/validation/datasets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ datasetId: string }>;
}

async function handleUpdate(request: Request, context: RouteContext) {
  const actor = await getActor(request);
  requireActor(actor);
  const { datasetId } = await context.params;
  const input = parseBody(updateColumnsSchema, await readJson(request));
  const dataset = await updateColumns(actor, datasetId, input.columns);
  return jsonOk({ dataset });
}

export const PUT = apiHandler(async (request: Request, context: RouteContext) => {
  return handleUpdate(request, context);
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  return handleUpdate(request, context);
});
