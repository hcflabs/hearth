import { getActor } from "@/server/auth/actor";
import { BadRequestError } from "@/server/http/errors";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  addMember,
  listMembers,
  removeMember,
} from "@/server/services/properties";
import {
  addMemberSchema,
  parseBody,
  readJson,
  updateMemberSchema,
} from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const members = await listMembers(actor, propertyId);
  return jsonOk({ members });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(addMemberSchema, await readJson(request));
  const member = await addMember(actor, propertyId, input.userId, input.role);
  return jsonOk({ member }, 201);
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(updateMemberSchema, await readJson(request));
  const member = await addMember(actor, propertyId, input.userId, input.role);
  return jsonOk({ member });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;

  const url = new URL(request.url);
  let userId = url.searchParams.get("userId") ?? "";
  if (!userId) {
    const body = await readJson(request).catch(() => null);
    if (body && typeof body === "object" && "userId" in body) {
      const candidate = (body as { userId?: unknown }).userId;
      if (typeof candidate === "string") userId = candidate;
    }
  }
  if (!userId) {
    throw new BadRequestError("Tell us which member to remove.");
  }

  await removeMember(actor, propertyId, userId);
  return jsonOk({ ok: true });
});
