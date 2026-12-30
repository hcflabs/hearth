import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { createTokenKey, listTokenKeys } from "@/server/services/tokens";
import { parseBody, readJson } from "@/server/validation/properties";
import { createTokenSchema } from "@/server/validation/tokens";

export async function GET(request: Request) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const keys = await listTokenKeys(actor);
    return jsonOk({ keys });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const input = parseBody(createTokenSchema, await readJson(request));
    const { token, record } = await createTokenKey(actor, input);
    return jsonOk(
      {
        token,
        key: {
          id: record.id,
          name: record.name,
          tokenPrefix: record.tokenPrefix,
          scopes: record.scopes,
          propertyId: record.propertyId,
          lastUsedAt: record.lastUsedAt,
          expiresAt: record.expiresAt,
          revokedAt: record.revokedAt,
          createdAt: record.createdAt,
          status: "active",
        },
      },
      201,
    );
  } catch (error) {
    return jsonError(error);
  }
}
