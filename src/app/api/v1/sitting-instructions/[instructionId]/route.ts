import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { jsonOk, requireActor } from "@/server/http/response";
import {
  deleteSittingInstruction,
  getSittingInstruction,
  updateSittingInstruction,
} from "@/server/services/pets/sittingInstructions";
import { updateSittingInstructionSchema } from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ instructionId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { instructionId } = await context.params;
  const sittingInstruction = await getSittingInstruction(actor, instructionId);
  return jsonOk({ sittingInstruction });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { instructionId } = await context.params;
  const input = parseBody(updateSittingInstructionSchema, await readJson(request));
  const sittingInstruction = await updateSittingInstruction(actor, instructionId, input);
  return jsonOk({ sittingInstruction });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { instructionId } = await context.params;
  const purge = new URL(request.url).searchParams.get("purge") === "true";
  await deleteSittingInstruction(actor, instructionId, purge);
  return jsonOk({ ok: true });
});
