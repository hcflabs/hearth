import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { listLogs, logMaintenance } from "@/server/services/inventory/maintenance";
import { maintenanceLogSchema } from "@/server/validation/maintenance";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string; planId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { planId } = await context.params;
    const logs = await listLogs(actor, planId);
    return jsonOk({ logs });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { planId } = await context.params;
    const input = parseBody(maintenanceLogSchema, await readJson(request));
    const result = await logMaintenance(actor, planId, input);
    return jsonOk({ log: result.log, plan: result.plan }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
