import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { requireActor } from "@/server/http/response";
import { exportSitterHandoff } from "@/server/services/pets/sitterHandoff";
import { parseSitterHandoffFormat } from "@/server/validation/pets";

interface RouteContext {
  params: Promise<{ petId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const url = new URL(request.url);
  const format = parseSitterHandoffFormat(url.searchParams);
  const exported = await exportSitterHandoff(actor, petId, format);

  return new Response(exported.body, {
    status: 200,
    headers: {
      "Content-Type": exported.contentType,
      "Content-Disposition": `${exported.dispositionType}; filename="${exported.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
