import { AppError, InsufficientScopeError, RateLimitError, UnauthenticatedError, ValidationError } from "./errors";
import { logger } from "@/server/logger";

export function jsonOk(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

const CODE_MAP: Record<string, string> = {
  UNAUTHENTICATED: "unauthorized",
  FORBIDDEN: "forbidden",
  NOT_FOUND: "not_found",
  BAD_REQUEST: "bad_request",
  CONFLICT: "conflict",
  RATE_LIMITED: "rate_limited",
  INSUFFICIENT_SCOPE: "insufficient_scope",
  INTERNAL: "internal",
  EMAIL_NOT_CONFIGURED: "email_not_configured",
};

export function jsonError(error: unknown): Response {
  if (error instanceof AppError) {
    const code = error instanceof ValidationError
      ? "validation_error"
      : (CODE_MAP[error.code] ?? error.code.toLowerCase());
    const body: Record<string, unknown> = { code, message: error.message };
    if (error instanceof ValidationError && error.issues) {
      body.issues = error.issues;
      body.details = error.issues;
    }
    if (error instanceof RateLimitError && error.retryAfterSeconds !== undefined) {
      body.retryAfterSeconds = error.retryAfterSeconds;
    }
    if (error instanceof InsufficientScopeError) {
      body.required_scopes = error.requiredScopes;
      body.missing_scopes = error.missingScopes;
    }
    const response = Response.json({ error: body }, { status: error.status });
    if (error instanceof RateLimitError && error.retryAfterSeconds !== undefined) {
      response.headers.set("retry-after", String(error.retryAfterSeconds));
    }
    if (error instanceof InsufficientScopeError && error.missingScopes.length > 0) {
      response.headers.set(
        "www-authenticate",
        `Bearer error="insufficient_scope", scope="${error.missingScopes.join(" ")}"`,
      );
    }
    return response;
  }

  logger.error({ err: error }, "Unhandled API error");
  return Response.json(
    { error: { code: "internal", message: "Something went wrong on our side. Try again." } },
    { status: 500 },
  );
}

export function requireActor(actor: unknown): asserts actor is NonNullable<typeof actor> {
  if (!actor) throw new UnauthenticatedError();
}
