import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { archiveRow, updateRow } from "@/server/services/datasets";
import { updateRowSchema } from "@/server/validation/datasets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ datasetId: string; rowId: string }>;
}

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { datasetId, rowId } = await context.params;
  const input = parseBody(updateRowSchema, await readJson(request));
  const row = await updateRow(actor, rowId, { ...input, datasetId });
  return jsonOk({ row });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { datasetId, rowId } = await context.params;
  const row = await archiveRow(actor, rowId, datasetId);
  return jsonOk({ row });
});
