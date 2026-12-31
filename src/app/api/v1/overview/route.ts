import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { getPortfolioOverview } from "@/server/services/overview";

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const overview = await getPortfolioOverview(actor);
  return jsonOk({ overview });
});
