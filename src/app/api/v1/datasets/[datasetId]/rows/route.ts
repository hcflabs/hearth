import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createRow, listRows } from "@/server/services/datasets";
import { createRowSchema, listRowsQuerySchema } from "@/server/validation/datasets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ datasetId: string }>;
}

function queryObject(url: URL): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    if (value.trim() !== "") raw[key] = value;
  }
  return raw;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { datasetId } = await context.params;
  const url = new URL(request.url);
  const query = parseBody(listRowsQuerySchema, queryObject(url));
  const page = await listRows(actor, datasetId, {
    search: query.search,
    limit: query.limit,
    offset: query.offset,
  });
  return jsonOk(page);
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { datasetId } = await context.params;
  const input = parseBody(createRowSchema, await readJson(request));
  const row = await createRow(actor, datasetId, input);
  return jsonOk({ row }, 201);
});
