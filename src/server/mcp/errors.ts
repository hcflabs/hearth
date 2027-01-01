import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  InsufficientScopeError,
  NotFoundError,
  RateLimitError,
  UnauthenticatedError,
  ValidationError,
} from "@/server/http/errors";

export type McpErrorCode =
  | "validation_error"
  | "unauthorized"
  | "forbidden"
  | "insufficient_scope"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "internal";

export interface McpErrorInfo {
  code: McpErrorCode;
  message: string;
  issues?: Record<string, string[]>;
  requiredScopes?: string[];
  missingScopes?: string[];
}

const INTERNAL_MESSAGE = "Something went wrong on our side. Try again.";

const APP_ERROR_CODES: Record<string, McpErrorCode> = {
  BAD_REQUEST: "validation_error",
  UNAUTHENTICATED: "unauthorized",
  FORBIDDEN: "forbidden",
  INSUFFICIENT_SCOPE: "insufficient_scope",
  NOT_FOUND: "not_found",
  CONFLICT: "conflict",
  RATE_LIMITED: "rate_limited",
  INTERNAL: "internal",
};

/** Maps a thrown service error to the structured, secret-free MCP error shape. */
export function mapError(error: unknown): McpErrorInfo {
  if (error instanceof InsufficientScopeError) {
    return {
      code: "insufficient_scope",
      message: error.message,
      requiredScopes: [...error.requiredScopes],
      missingScopes: [...error.missingScopes],
    };
  }

  if (error instanceof ValidationError) {
    const info: McpErrorInfo = {
      code: "validation_error",
      message: error.message || "Please check the highlighted fields.",
    };
    if (error.issues && Object.keys(error.issues).length > 0) {
      info.issues = error.issues;
    }
    return info;
  }

  if (error instanceof NotFoundError) return { code: "not_found", message: error.message };
  if (error instanceof ForbiddenError) return { code: "forbidden", message: error.message };
  if (error instanceof UnauthenticatedError) {
    return { code: "unauthorized", message: error.message };
  }
  if (error instanceof ConflictError) return { code: "conflict", message: error.message };
  if (error instanceof RateLimitError) return { code: "rate_limited", message: error.message };

  if (error instanceof AppError) {
    return {
      code: APP_ERROR_CODES[error.code] ?? "internal",
      message: error.code === "INTERNAL" ? INTERNAL_MESSAGE : error.message,
    };
  }

  return { code: "internal", message: INTERNAL_MESSAGE };
}

export function errorPayload(info: McpErrorInfo): Record<string, unknown> {
  const error: Record<string, unknown> = {
    code: info.code,
    message: info.message,
  };
  if (info.issues && Object.keys(info.issues).length > 0) {
    error.issues = info.issues;
  }
  if (info.requiredScopes) error.required_scopes = info.requiredScopes;
  if (info.missingScopes) error.missing_scopes = info.missingScopes;
  return { error };
}

/** Builds an MCP tool error result: `isError: true` plus one JSON text block. */
export function errorResult(info: McpErrorInfo): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(errorPayload(info)) }],
  };
}
