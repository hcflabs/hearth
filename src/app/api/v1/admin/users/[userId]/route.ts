import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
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

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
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
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { userId } = await context.params;
  const revoked = await adminRevokeSessions(actor, userId);
  return jsonOk({ ok: true, userId, revoked });
});
