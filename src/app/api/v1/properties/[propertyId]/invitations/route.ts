import { getActor } from "@/server/auth/actor";
import { BadRequestError } from "@/server/http/errors";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import {
  createInvitation,
  listInvitations,
  revokeInvitation,
  toInvitationView,
} from "@/server/services/invitations";
import { parseBody, readJson } from "@/server/validation/properties";
import { createInvitationSchema } from "@/server/validation/invitations";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const invitations = await listInvitations(actor, propertyId);
    return jsonOk({ invitations });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(createInvitationSchema, await readJson(request));
    const { invitation, token, url } = await createInvitation(actor, propertyId, input);
    return jsonOk({ invitation: toInvitationView(invitation), token, url }, 201);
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
    let invitationId = url.searchParams.get("invitationId") ?? "";
    if (!invitationId) {
      const body = await readJson(request).catch(() => null);
      if (body && typeof body === "object" && "invitationId" in body) {
        const candidate = (body as { invitationId?: unknown }).invitationId;
        if (typeof candidate === "string") invitationId = candidate;
      }
    }
    if (!invitationId) {
      throw new BadRequestError("Tell us which invitation to revoke.");
    }

    const invitation = await revokeInvitation(actor, invitationId, propertyId);
    return jsonOk({ ok: true, invitation });
  } catch (error) {
    return jsonError(error);
  }
}
