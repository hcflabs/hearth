import { AppError, UnauthenticatedError } from "./errors";
import { logger } from "@/server/logger";

export function jsonOk(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function jsonError(error: unknown): Response {
  if (error instanceof AppError) {
    return Response.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(typeof error === "object" && error !== null && "issues" in error
            ? { issues: (error as { issues?: Record<string, string[]> }).issues }
            : {}),
        },
      },
      { status: error.status },
    );
  }

  logger.error({ err: error }, "Unhandled API error");
  return Response.json(
    { error: { code: "INTERNAL", message: "Something went wrong on our side. Try again." } },
    { status: 500 },
  );
}

export function requireActor(actor: unknown): asserts actor is NonNullable<typeof actor> {
  if (!actor) throw new UnauthenticatedError();
}
