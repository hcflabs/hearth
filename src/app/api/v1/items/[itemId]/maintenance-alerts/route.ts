import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { listItemMaintenanceAlerts } from "@/server/services/inventory/maintenance";

interface RouteContext {
  params: Promise<{ itemId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { itemId } = await context.params;
  const alerts = await listItemMaintenanceAlerts(actor, itemId);
  return jsonOk({ alerts });
});
