import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { returnLoan } from "@/server/services/inventory/loans";
import { returnLoanSchema } from "@/server/validation/loans";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ loanId: string }>;
}

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { loanId } = await context.params;
  const input = parseBody(returnLoanSchema, await readJson(request).catch(() => ({})));
  const loan = await returnLoan(actor, loanId, {
    returnedOn: input.returnedOn,
    notes: input.notes,
  });
  return jsonOk({ loan });
});
