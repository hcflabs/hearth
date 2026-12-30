import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import {
  createProperty,
  listAccessibleProperties,
} from "@/server/services/properties";
import {
  createPropertySchema,
  parseBody,
  readJson,
} from "@/server/validation/properties";

export async function GET(request: Request) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const items = await listAccessibleProperties(actor);
    return jsonOk({ properties: items });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const input = parseBody(createPropertySchema, await readJson(request));
    const property = await createProperty(actor, input);
    return jsonOk({ property }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
