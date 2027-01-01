import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { listSelectableRooms } from "@/server/services/rooms";

/**
 * GET /api/v1/rooms/selectable
 *
 * Inventory room picker source: active catalog rooms grouped by house. Only
 * properties the caller can read are returned; a property-scoped API token
 * sees only its house.
 *
 * Query parameters:
 *   - propertyId: optional UUID; narrows to one house the caller can access.
 *   - search: optional substring matching room name or paint colour.
 */
export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const url = new URL(request.url);
  const result = await listSelectableRooms(actor, {
    propertyId: url.searchParams.get("propertyId"),
    search: url.searchParams.get("search"),
  });
  return jsonOk({ houses: result.houses, total: result.total });
});
