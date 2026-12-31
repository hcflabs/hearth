import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";
import { apiHandler } from "@/server/http/api";

const handlers = toNextJsHandler(auth);

export const GET = apiHandler<{ all: string[] }>(
  async (request: Request) => handlers.GET(request as never),
  { rateLimit: { limit: 60, windowMs: 60_000 } },
);
export const POST = apiHandler<{ all: string[] }>(
  async (request: Request) => handlers.POST(request as never),
  { rateLimit: { limit: 60, windowMs: 60_000 } },
);
