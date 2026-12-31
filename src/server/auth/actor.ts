import { headers } from "next/headers";
import { config } from "@/server/config";
import { DEMO_ADMIN } from "@/demo/constants";
import { auth } from "@/server/auth";
import { verifyApiToken } from "@/server/services/tokens";
import type { Actor } from "./types";

/** The signed-in person shown in the static demo. */
const DEMO_ACTOR: Actor = { userId: DEMO_ADMIN.id, isAdmin: true };

async function actorFromHeaders(requestHeaders: Headers): Promise<Actor | null> {
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) return null;

  return {
    userId: session.user.id,
    isAdmin: session.user.role === "admin",
  };
}

function bearerToken(requestHeaders: Headers): string | null {
  const header = requestHeaders.get("authorization") ?? requestHeaders.get("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

/** Reads the Better Auth session from the current Next.js request. */
export async function getSessionActor(): Promise<Actor | null> {
  if (config.DEMO_MODE) return DEMO_ACTOR;
  return actorFromHeaders(await headers());
}

/**
 * Resolves the caller for a route handler: session cookie first, then an
 * `Authorization: Bearer *** API token. Invalid tokens resolve to null.
 */
export async function getActor(request: Request): Promise<Actor | null> {
  if (config.DEMO_MODE) return DEMO_ACTOR;
  const sessionActor = await actorFromHeaders(request.headers);
  if (sessionActor) return sessionActor;

  const rawToken = bearerToken(request.headers);
  if (!rawToken) return null;

  return verifyApiToken(rawToken);
}
