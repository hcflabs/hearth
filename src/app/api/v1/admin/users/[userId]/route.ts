import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import {
  adminBanUser,
  adminResetPassword,
  adminRevokeSessions,
  adminSetRole,
  adminUnbanUser,
} from "@/server/services/users";
import { adminUpdateUserSchema } from "@/server/validation/admin";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ userId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { userId } = await context.params;
    const input = parseBody(adminUpdateUserSchema, await readJson(request));

    if (input.role !== undefined) {
      await adminSetRole(actor, userId, input.role);
    }
    if (input.password !== undefined) {
      await adminResetPassword(actor, userId, input.password);
    }
    if (input.banned === true) {
      await adminBanUser(actor, userId, input.banReason);
    } else if (input.banned === false) {
      await adminUnbanUser(actor, userId);
    }

    return jsonOk({ ok: true, userId });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { userId } = await context.params;
    const revoked = await adminRevokeSessions(actor, userId);
    return jsonOk({ ok: true, userId, revoked });
  } catch (error) {
    return jsonError(error);
  }
}
