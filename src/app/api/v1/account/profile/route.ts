import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { updateOwnProfile } from "@/server/services/account";
import { readJson } from "@/server/validation/properties";

export async function PATCH(request: Request) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const body = await readJson(request);
    const name =
      body && typeof body === "object" && "name" in body
        ? (body as { name?: unknown }).name
        : undefined;
    const profile = await updateOwnProfile(actor, name);
    return jsonOk({ profile });
  } catch (error) {
    return jsonError(error);
  }
}
