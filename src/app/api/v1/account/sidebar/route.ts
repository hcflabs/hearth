import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { parseBody, readJson } from "@/server/validation/properties";
import { navLayoutSchema } from "@/server/validation/nav-layout";
import { getNavLayout, resetNavLayout, saveNavLayout } from "@/server/services/navLayout";

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const layout = await getNavLayout(actor);
  return jsonOk({ layout });
});

export const PUT = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const body = await readJson(request);
  const parsed = parseBody(navLayoutSchema, body);
  const layout = await saveNavLayout(actor, parsed);
  return jsonOk({ layout });
});

export const DELETE = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const layout = await resetNavLayout(actor);
  return jsonOk({ layout });
});
