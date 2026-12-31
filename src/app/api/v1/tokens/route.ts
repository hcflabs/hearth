import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createTokenKey, listTokenKeys } from "@/server/services/tokens";
import { parseBody, readJson } from "@/server/validation/properties";
import { createTokenSchema } from "@/server/validation/tokens";

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const keys = await listTokenKeys(actor);
  return jsonOk({ keys });
});

export const POST = apiHandler(async (request: Request) => {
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
}, { rateLimit: { limit: 30, windowMs: 60_000 } });
