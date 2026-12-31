import { getActor } from "@/server/auth/actor";
import { requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { readAttachmentThumbnail } from "@/server/services/inventory/attachments";

interface RouteContext {
  params: Promise<{ attachmentId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { attachmentId } = await context.params;
  const { stream } = await readAttachmentThumbnail(actor, attachmentId);

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
});
  
});
