import { getActor } from "@/server/auth/actor";
import { apiHandler } from "@/server/http/api";
import { requireActor } from "@/server/http/response";
import { exportSittingInstructionsPdf } from "@/server/services/pets/sittingInstructions";

export const GET = apiHandler(async (request: Request) => {
  const actor = await getActor(request);
  requireActor(actor);
  const exported = await exportSittingInstructionsPdf(actor);

  return new Response(new Uint8Array(exported.pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${exported.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
