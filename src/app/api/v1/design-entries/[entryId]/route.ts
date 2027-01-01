import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  archiveDesignEntry,
  getDesignEntry,
  updateDesignEntry,
} from "@/server/services/rooms";
import { updateDesignEntrySchema } from "@/server/validation/rooms";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ entryId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { entryId } = await context.params;
  const designEntry = await getDesignEntry(actor, entryId);
  return jsonOk({ designEntry });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { entryId } = await context.params;
  const input = parseBody(updateDesignEntrySchema, await readJson(request));
  const designEntry = await updateDesignEntry(actor, entryId, input);
  return jsonOk({ designEntry });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { entryId } = await context.params;
  await archiveDesignEntry(actor, entryId);
  return jsonOk({ ok: true });
});
