/**
 * Static exports must not read request-bound `searchParams` during
 * prerendering (Next marks the route dynamic). Demo builds render every page
 * with its default filters instead; dynamic servers keep query support.
 */
export async function readSearchParams<T>(searchParams: Promise<T> | T): Promise<Partial<T>> {
  if (
    process.env.STATIC_EXPORT === "1" ||
    process.env.DEMO_MODE === "true" ||
    process.env.DEMO_MODE === "1"
  ) {
    return {};
  }
  return (await searchParams) as Partial<T>;
}
