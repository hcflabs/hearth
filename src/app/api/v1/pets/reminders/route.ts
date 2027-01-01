import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { config } from "@/server/config";
import { listVaccinationReminders } from "@/server/services/pets/pets";
import { parseWithinDays } from "@/server/validation/pets";

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const url = new URL(request.url);
  const withinDays = parseWithinDays(url.searchParams, config.VACCINATION_ALERT_DAYS);
  const reminders = await listVaccinationReminders(actor, withinDays);
  return jsonOk({ reminders });
});
