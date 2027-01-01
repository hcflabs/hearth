import { getActor } from "@/server/auth/actor";
import { requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { exportBookletPdf } from "@/server/services/booklets";
import { bookletExportFileName } from "@/lib/booklets";

interface RouteContext {
  params: Promise<{ propertyId: string; bookletId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId, bookletId } = await context.params;
  const { pdf, booklet } = await exportBookletPdf(actor, propertyId, bookletId);
  const filename = bookletExportFileName(
    booklet.manifest.title,
    booklet.exportMetadata.exportedAt,
    "pdf",
  );

  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
});
