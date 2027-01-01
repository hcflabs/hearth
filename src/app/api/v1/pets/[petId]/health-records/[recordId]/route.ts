import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  deleteHealthRecord,
  getHealthRecord,
  updateHealthRecord,
} from "@/server/services/pets/healthRecords";
import { updateHealthRecordSchema } from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string; recordId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, recordId } = await context.params;
  const result = await getHealthRecord(actor, petId, recordId);
  return jsonOk(result);
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, recordId } = await context.params;
  const input = parseBody(updateHealthRecordSchema, await readJson(request));
  const healthRecord = await updateHealthRecord(actor, petId, recordId, input);
  return jsonOk({ healthRecord });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, recordId } = await context.params;
  const purge = new URL(request.url).searchParams.get("purge") === "true";
  await deleteHealthRecord(actor, petId, recordId, purge);
  return jsonOk({ ok: true });
});
