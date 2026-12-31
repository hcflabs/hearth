import { auth } from "@/server/auth";
import { getActor } from "@/server/auth/actor";
import { BadRequestError } from "@/server/http/errors";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  listOwnSessions,
  revokeOtherOwnSessions,
  revokeOwnSession,
} from "@/server/services/account";

async function currentSessionId(headers: Headers): Promise<string | null> {
  const session = await auth.api.getSession({ headers });
  return session?.session.id ?? null;
}

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const sessions = await listOwnSessions(actor);
  const currentId = await currentSessionId(request.headers);
  return jsonOk({
    sessions: sessions.map((item) => ({
      ...item,
      current: item.id === currentId,
    })),
});
  
});

export const DELETE = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);

  const url = new URL(request.url);
  const others = url.searchParams.get("others") === "true";
  let sessionId = url.searchParams.get("sessionId") ?? "";

  if (!sessionId && !others) {
    const body = await request.json().catch(() => null);
    if (body && typeof body === "object") {
      const candidate = (body as { sessionId?: unknown; others?: unknown }).sessionId;
      if (typeof candidate === "string") sessionId = candidate;
    }
  }

  if (others) {
    const currentId = await currentSessionId(request.headers);
    const revoked = await revokeOtherOwnSessions(actor, currentId);
    return jsonOk({ ok: true, revoked });
  }

  if (!sessionId) {
    throw new BadRequestError("Tell us which session to sign out.");
  }

  const revoked = await revokeOwnSession(actor, sessionId);
  if (!revoked) throw new BadRequestError("We couldn't find that session.");
  return jsonOk({ ok: true, revoked: 1 });
});
