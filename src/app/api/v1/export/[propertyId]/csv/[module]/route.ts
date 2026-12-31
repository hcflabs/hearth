import { getActor } from "@/server/auth/actor";
import { requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { exportModuleCsv } from "@/server/services/importExport/csv";

interface RouteContext {
  params: Promise<{ propertyId: string; module: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId, module } = await context.params;
  const url = new URL(request.url);
  const datasetId = url.searchParams.get("datasetId") ?? undefined;
  const { filename, csv } = await exportModuleCsv(actor, propertyId, module, { datasetId });

  return new Response(csv, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename.replace(/["\r\n]/g, "")}"`,
      "cache-control": "no-store",
    },
});
  
});
