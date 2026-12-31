import { RateLimitError } from "./errors";

export interface RateLimitOptions {
  /** Bucket identifier — usually caller IP + route. */
  key: string;
  /** Maximum requests allowed inside the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

function prune(now: number): void {
  if (buckets.size <= MAX_BUCKETS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

/**
 * Cheap in-memory fixed-window limiter. Good enough for a single instance:
 * auth, import, and token endpoints are the expensive/abusable ones.
 */
export async function rateLimit({
  key,
  limit,
  windowMs,
}: RateLimitOptions): Promise<void> {
  if (limit <= 0 || windowMs <= 0) return;
  const now = Date.now();
  prune(now);

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }

  existing.count += 1;
  if (existing.count > limit) {
    const retryAfterMs = Math.max(0, existing.resetAt - now);
    throw new RateLimitError(
      "Too many requests. Take a breath and try again shortly.",
      Math.ceil(retryAfterMs / 1000),
    );
  }
}

/** Test helper: clears every bucket. */
export function resetRateLimits(): void {
  buckets.clear();
}

export function clientKey(request: Request, scope: string): string {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const ip = forwarded.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  return `${scope}:${ip}`;
}
