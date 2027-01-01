import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import { getPetSittingInstructions } from "@/server/services/pets/sittingInstructions";
import { parseSittingInstructionKindQuery } from "@/server/validation/pets";

interface RouteContext {
  params: Promise<{ petId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const kind = parseSittingInstructionKindQuery(new URL(request.url).searchParams);
  const result = await getPetSittingInstructions(actor, petId, kind);
  return jsonOk(result);
});
