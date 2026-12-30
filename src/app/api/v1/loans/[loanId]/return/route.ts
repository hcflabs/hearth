import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { returnLoan } from "@/server/services/inventory/loans";
import { returnLoanSchema } from "@/server/validation/loans";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ loanId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { loanId } = await context.params;
    const input = parseBody(returnLoanSchema, await readJson(request).catch(() => ({})));
    const loan = await returnLoan(actor, loanId, {
      returnedOn: input.returnedOn,
      notes: input.notes,
    });
    return jsonOk({ loan });
  } catch (error) {
    return jsonError(error);
  }
}
