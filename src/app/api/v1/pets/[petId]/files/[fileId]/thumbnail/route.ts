import { getActor } from "@/server/auth/actor";
import { requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { readPetFileThumbnail } from "@/server/services/pets/files";

interface RouteContext {
  params: Promise<{ petId: string; fileId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId, fileId } = await context.params;
  const { stream } = await readPetFileThumbnail(actor, petId, fileId);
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
