import { getActor } from "@/server/auth/actor";
import { requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { readRoomMediaThumbnail } from "@/server/services/rooms";

interface RouteContext {
  params: Promise<{ roomId: string; mediaId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { roomId, mediaId } = await context.params;
  const { stream } = await readRoomMediaThumbnail(actor, roomId, mediaId);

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
