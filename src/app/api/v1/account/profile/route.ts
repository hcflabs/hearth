import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { updateOwnProfile } from "@/server/services/account";
import { readJson } from "@/server/validation/properties";

export const PATCH = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const body = await readJson(request);
  const name =
    body && typeof body === "object" && "name" in body
      ? (body as { name?: unknown }).name
      : undefined;
  const profile = await updateOwnProfile(actor, name);
  return jsonOk({ profile });
});
