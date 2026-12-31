import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  createProperty,
  listAccessibleProperties,
} from "@/server/services/properties";
import {
  createPropertySchema,
  parseBody,
  readJson,
} from "@/server/validation/properties";

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const items = await listAccessibleProperties(actor);
  return jsonOk({ properties: items });
});

export const POST = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const input = parseBody(createPropertySchema, await readJson(request));
  const property = await createProperty(actor, input);
  return jsonOk({ property }, 201);
});
