import { getActor } from "@/server/auth/actor";
import { BadRequestError } from "@/server/http/errors";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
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

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const invitations = await listInvitations(actor, propertyId);
  return jsonOk({ invitations });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(createInvitationSchema, await readJson(request));
  const { invitation, token, url } = await createInvitation(actor, propertyId, input);
  return jsonOk({ invitation: toInvitationView(invitation), token, url }, 201);
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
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
});
