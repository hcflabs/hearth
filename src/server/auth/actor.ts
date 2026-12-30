import { headers } from "next/headers";
import { auth } from "@/server/auth";
import type { Actor } from "./types";

async function actorFromHeaders(requestHeaders: Headers): Promise<Actor | null> {
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) return null;

  return {
    userId: session.user.id,
    isAdmin: session.user.role === "admin",
  };
}

/** Reads the Better Auth session from the current Next.js request. */
export async function getSessionActor(): Promise<Actor | null> {
  return actorFromHeaders(await headers());
}

/**
 * Resolves the caller for a route handler from the session cookie. Bearer API
 * token handling is layered on in Task 6.
 */
export async function getActor(request: Request): Promise<Actor | null> {
  return actorFromHeaders(request.headers);
}
