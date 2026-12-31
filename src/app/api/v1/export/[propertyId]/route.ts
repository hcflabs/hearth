import { Readable } from "node:stream";
import { getActor } from "@/server/auth/actor";
import { AppError } from "@/server/http/errors";
import { jsonError, requireActor } from "@/server/http/response";
import { exportBundle } from "@/server/services/importExport/bundle";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

function safeFilename(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "hearth-property";
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const url = new URL(request.url);
    const wantsZip = url.searchParams.get("attachments") === "zip";
    const { bundle, zip } = await exportBundle(actor, propertyId, {
      includeAttachmentsZip: wantsZip,
    });

    const baseName = safeFilename(`${bundle.property.slug ?? "hearth-property"}-bundle`);
    const stamp = bundle.exportedAt.slice(0, 10);

    if (wantsZip && zip) {
      return new Response(Readable.toWeb(zip as unknown as Readable) as ReadableStream, {
        status: 200,
        headers: {
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="${baseName}-${stamp}.zip"`,
          "cache-control": "no-store",
        },
      });
    }

    return new Response(JSON.stringify(bundle, null, 2), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${baseName}-${stamp}.json"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return jsonError(error);
  }
}
