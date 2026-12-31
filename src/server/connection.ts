import { connection as nextConnection } from "next/server";

/**
 * `connection()` requests a dynamic render. Static exports have no request
 * to bind to, so demo/export builds skip it; every other build keeps the
 * original per-request behaviour.
 */
export async function connection(): Promise<void> {
  if (process.env.STATIC_EXPORT === "1" || process.env.DEMO_MODE === "true" || process.env.DEMO_MODE === "1") {
    return;
  }
  await nextConnection();
}
