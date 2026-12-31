import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { listGlobalAggregation } from "@/server/services/aggregation";

/**
 * GET /api/v1/global
 *
 * Cross-property aggregation for the unified global view. Returns:
 *   { properties, projects, metrics, meta }
 * where every project and metric is tagged with its propertyId.
 *
 * Query parameters:
 *   - property_id: optional UUID; narrows every collection to one property the
 *     caller can access. Unauthorized IDs return empty collections.
 *   - limit: optional integer 1..500 (default 200); caps projects and metrics.
 *
 * Authentication: requires a session or bearer token with read access.
 * Token-scoped keys only see their scoped property.
 */
export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const url = new URL(request.url);
  const aggregation = await listGlobalAggregation(actor, {
    propertyId: url.searchParams.get("property_id"),
    limit: url.searchParams.get("limit"),
  });
  return jsonOk(aggregation);
});
