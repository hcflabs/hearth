import { randomUUID } from "node:crypto";
import { logger } from "@/server/logger";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  InsufficientScopeError,
  NotFoundError,
  RateLimitError,
  UnauthenticatedError,
  ValidationError,
} from "./errors";
import { clientKey, rateLimit } from "./rate-limit";

export type RouteContext<TParams = Record<string, string>> = {
  params: Promise<TParams>;
};

type Handler<TParams> = (
  request: Request,
  context: RouteContext<TParams>,
) => Promise<Response>;

type WrappedHandler<TParams> = (
  request: Request,
  context?: RouteContext<TParams>,
) => Promise<Response>;

export interface ApiHandlerOptions {
  rateLimit?: { limit: number; windowMs: number };
  /** Override for tests; defaults to generated UUID per request. */
  requestId?: string;
}

const ERROR_CODES: Record<string, string> = {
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

function envelopeCode(code: string): string {
  return ERROR_CODES[code] ?? code.toLowerCase();
}

export function errorEnvelope(error: AppError, requestId: string): Response {
  const code = error instanceof ValidationError ? "validation_error" : envelopeCode(error.code);
  const body: Record<string, unknown> = {
    code,
    message: error.message,
  };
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
  response.headers.set("x-request-id", requestId);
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

/** Success envelope: `{ data, meta? }`. */
export function ok(data: unknown, meta?: Record<string, unknown>, status = 200): Response {
  return Response.json(
    { data, ...(meta !== undefined ? { meta } : {}) },
    { status },
  );
}

/**
 * Wraps an API route handler with request ids, structured logging, rate
 * limiting, and consistent error envelopes. Never leaks stack traces.
 */
export function apiHandler<TParams = Record<string, string>>(
  handler: Handler<TParams>,
  options: ApiHandlerOptions = {},
): WrappedHandler<TParams> {
  return async (request: Request, context?: RouteContext<TParams>) => {
    const requestId = options.requestId ?? randomUUID();
    const routeContext: RouteContext<TParams> =
      context ?? { params: Promise.resolve({} as TParams) };

    if (options.rateLimit) {
      try {
        await rateLimit({
          key: clientKey(request, `route:${new URL(request.url).pathname}`),
          limit: options.rateLimit.limit,
          windowMs: options.rateLimit.windowMs,
        });
      } catch (error) {
        if (error instanceof RateLimitError) {
          logger.warn(
            { requestId, path: new URL(request.url).pathname, status: 429 },
            "rate limited",
          );
          return errorEnvelope(error, requestId);
        }
        throw error;
      }
    }

    try {
      const response = await handler(request, routeContext);
      response.headers.set("x-request-id", requestId);
      return response;
    } catch (error) {
      if (error instanceof AppError) {
        const status =
          error instanceof NotFoundError
            ? 404
            : error instanceof ForbiddenError
              ? 403
              : error instanceof ValidationError
                ? 400
                : error instanceof ConflictError
                  ? 409
                  : error instanceof UnauthenticatedError
                    ? 401
                    : error instanceof RateLimitError
                      ? 429
                      : error.status;
        logger.warn(
          { requestId, method: request.method, path: new URL(request.url).pathname, status },
          "api error",
        );
        return errorEnvelope(error, requestId);
      }

      logger.error(
        { requestId, method: request.method, path: new URL(request.url).pathname, err: error },
        "Unhandled API error",
      );
      const response = Response.json(
        { error: { code: "internal", message: "Something went wrong on our side. Try again." } },
        { status: 500 },
      );
      response.headers.set("x-request-id", requestId);
      return response;
    }
  };
}
