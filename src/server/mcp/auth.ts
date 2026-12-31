import type { Actor } from "@/server/auth/types";
import { verifyApiToken } from "@/server/services/tokens";

/** Safe startup failure: message never contains the token or a stack trace. */
export class McpAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpAuthError";
  }
}

/**
 * Resolves HEARTH_API_TOKEN once for the MCP session. Prints nothing itself;
 * the entrypoint writes the error to stderr and exits non-zero.
 */
export async function resolveMcpActor(
  env: NodeJS.ProcessEnv = process.env,
): Promise<Actor> {
  const rawToken =
    typeof env.HEARTH_API_TOKEN === "string" ? env.HEARTH_API_TOKEN.trim() : "";

  if (!rawToken) {
    throw new McpAuthError(
      "HEARTH_API_TOKEN is not set. Create an API token in Settings → API tokens and pass it as HEARTH_API_TOKEN.",
    );
  }

  let actor: Actor | null;
  try {
    actor = await verifyApiToken(rawToken);
  } catch {
    throw new McpAuthError(
      "Could not verify HEARTH_API_TOKEN. Check DATABASE_URL and that the database is reachable.",
    );
  }

  if (!actor) {
    throw new McpAuthError("HEARTH_API_TOKEN is invalid, revoked, expired, or belongs to a banned user.");
  }

  const scopes = actor.token?.scopes ?? [];
  if (!scopes.includes("read") && !scopes.includes("write")) {
    throw new McpAuthError("HEARTH_API_TOKEN needs read or write scope.");
  }

  return actor;
}
