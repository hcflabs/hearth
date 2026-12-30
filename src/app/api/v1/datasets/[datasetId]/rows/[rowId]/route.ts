import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { archiveRow, updateRow } from "@/server/services/datasets";
import { updateRowSchema } from "@/server/validation/datasets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ datasetId: string; rowId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { datasetId, rowId } = await context.params;
    const input = parseBody(updateRowSchema, await readJson(request));
    const row = await updateRow(actor, rowId, { ...input, datasetId });
    return jsonOk({ row });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { datasetId, rowId } = await context.params;
    const row = await archiveRow(actor, rowId, datasetId);
    return jsonOk({ row });
  } catch (error) {
    return jsonError(error);
  }
}
