import { getActor } from "@/server/auth/actor";
import { requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { exportBookletJson } from "@/server/services/booklets";

interface RouteContext {
  params: Promise<{ propertyId: string; bookletId: string }>;
}

function safeFilename(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "hearth-share-booklet";
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId, bookletId } = await context.params;
  const booklet = await exportBookletJson(actor, propertyId, bookletId);
  const stamp = booklet.exportMetadata.exportedAt.slice(0, 10);
  const baseName = safeFilename(`${booklet.manifest.title}-share-booklet`);

  return new Response(JSON.stringify(booklet, null, 2), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${baseName}-${stamp}.json"`,
      "cache-control": "no-store",
    },
  });
});
