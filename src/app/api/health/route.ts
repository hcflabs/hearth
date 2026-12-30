import { sql } from "drizzle-orm";
import { db } from "@/server/db";
import { logger } from "@/server/logger";

export async function GET(request: Request) {
  // Touch a request property so Cache Components prerender this handler at request time.
  void request.url;

  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "ok", db: "up" });
  } catch (error) {
    logger.error({ err: error }, "health check failed");
    return Response.json({ status: "degraded", db: "down" }, { status: 503 });
  }
}
