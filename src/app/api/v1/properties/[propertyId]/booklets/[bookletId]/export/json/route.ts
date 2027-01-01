import { getActor } from "@/server/auth/actor";
import { requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { exportBookletJson } from "@/server/services/booklets";
import { bookletExportFileName } from "@/lib/booklets";

interface RouteContext {
  params: Promise<{ propertyId: string; bookletId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId, bookletId } = await context.params;
  const booklet = await exportBookletJson(actor, propertyId, bookletId);
  const filename = bookletExportFileName(
    booklet.manifest.title,
    booklet.exportMetadata.exportedAt,
    "json",
  );

  return new Response(JSON.stringify(booklet, null, 2), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
});
