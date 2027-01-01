import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createDesignEntry, listDesignEntries } from "@/server/services/rooms";
import { createDesignEntrySchema, designEntryListQuerySchema } from "@/server/validation/rooms";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const url = new URL(request.url);
  const query = parseBody(designEntryListQuerySchema, {
    status: url.searchParams.get("status") ?? undefined,
    includeArchived: url.searchParams.get("includeArchived") === "true",
  });
  const designEntries = await listDesignEntries(actor, roomId, query);
  return jsonOk({ designEntries });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId } = await context.params;
  const input = parseBody(createDesignEntrySchema, await readJson(request));
  const designEntry = await createDesignEntry(actor, roomId, input);
  return jsonOk({ designEntry }, 201);
});
