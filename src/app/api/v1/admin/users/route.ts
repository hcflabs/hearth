import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { adminCreateUser, adminListUsers } from "@/server/services/users";
import { adminCreateUserSchema } from "@/server/validation/admin";
import { parseBody, readJson } from "@/server/validation/properties";

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const url = new URL(request.url);
  const search = url.searchParams.get("q") ?? undefined;
  const users = await adminListUsers(actor, { search });
  return jsonOk({ users });
});

export const POST = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const input = parseBody(adminCreateUserSchema, await readJson(request));
  const user = await adminCreateUser(actor, input);
  return jsonOk({ user }, 201);
});
