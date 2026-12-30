import { getActor } from "@/server/auth/actor";
import { BadRequestError } from "@/server/http/errors";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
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

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const members = await listMembers(actor, propertyId);
    return jsonOk({ members });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(addMemberSchema, await readJson(request));
    const member = await addMember(actor, propertyId, input.userId, input.role);
    return jsonOk({ member }, 201);
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(updateMemberSchema, await readJson(request));
    const member = await addMember(actor, propertyId, input.userId, input.role);
    return jsonOk({ member });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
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
  } catch (error) {
    return jsonError(error);
  }
}
