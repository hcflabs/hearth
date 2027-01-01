export type AppErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INSUFFICIENT_SCOPE"
  | "INTERNAL"
  | "EMAIL_NOT_CONFIGURED";

export class AppError extends Error {
  readonly status: number;
  readonly code: AppErrorCode;

  constructor(status: number, code: AppErrorCode, message: string) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
  }
}

export class BadRequestError extends AppError {
  constructor(message = "That request wasn't valid.") {
    super(400, "BAD_REQUEST", message);
  }
}

export class UnauthenticatedError extends AppError {
  constructor(message = "Please sign in to continue.") {
    super(401, "UNAUTHENTICATED", message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You don't have access to this property.") {
    super(403, "FORBIDDEN", message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "We couldn't find that record.") {
    super(404, "NOT_FOUND", message);
  }
}

export class ConflictError extends AppError {
  constructor(message = "That change conflicts with an existing record.") {
    super(409, "CONFLICT", message);
  }
}

export class ValidationError extends BadRequestError {
  readonly issues?: Record<string, string[]>;

  constructor(message = "Please check the highlighted fields.", issues?: Record<string, string[]>) {
    super(message);
    this.issues = issues;
  }
}

export class RateLimitError extends AppError {
  readonly retryAfterSeconds?: number;

  constructor(message = "Too many requests. Take a breath and try again shortly.", retryAfterSeconds?: number) {
    super(429, "RATE_LIMITED", message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class InsufficientScopeError extends AppError {
  readonly requiredScopes: string[];
  readonly missingScopes: string[];

  constructor(
    message = "This API key doesn't have permission for that.",
    requiredScopes: readonly string[] = [],
    missingScopes: readonly string[] = [],
  ) {
    super(403, "INSUFFICIENT_SCOPE", message);
    this.requiredScopes = [...requiredScopes];
    this.missingScopes = [...missingScopes];
  }
}

/** Alias used by the HTTP layer and docs. */
export { UnauthenticatedError as UnauthorizedError };
