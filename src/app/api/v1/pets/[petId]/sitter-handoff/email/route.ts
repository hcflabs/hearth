import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import { emailSitterHandoff } from "@/server/services/pets/sitterHandoff";
import { parseBody, readJson } from "@/server/validation/properties";
import { sitterHandoffEmailSchema } from "@/server/validation/pets";

interface RouteContext {
  params: Promise<{ petId: string }>;
}

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const input = parseBody(sitterHandoffEmailSchema, await readJson(request));
  const result = await emailSitterHandoff(actor, petId, input);
  return jsonOk(result);
});
