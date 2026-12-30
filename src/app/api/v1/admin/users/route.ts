import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { adminCreateUser, adminListUsers } from "@/server/services/users";
import { adminCreateUserSchema } from "@/server/validation/admin";
import { parseBody, readJson } from "@/server/validation/properties";

export async function GET(request: Request) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const url = new URL(request.url);
    const search = url.searchParams.get("q") ?? undefined;
    const users = await adminListUsers(actor, { search });
    return jsonOk({ users });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const input = parseBody(adminCreateUserSchema, await readJson(request));
    const user = await adminCreateUser(actor, input);
    return jsonOk({ user }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
