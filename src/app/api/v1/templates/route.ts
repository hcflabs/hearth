import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { listTemplates } from "@/server/services/inventory/templates";

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  return jsonOk({ templates: listTemplates() });
});
