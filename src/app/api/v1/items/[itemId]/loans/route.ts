import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { createLoan, listLoans } from "@/server/services/inventory/loans";
import { loanFieldsSchema } from "@/server/validation/loans";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ itemId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { itemId } = await context.params;
    const loans = await listLoans(actor, itemId);
    return jsonOk({ loans });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { itemId } = await context.params;
    const input = parseBody(loanFieldsSchema, await readJson(request));
    const loan = await createLoan(actor, itemId, {
      borrowerName: input.borrowerName,
      borrowerContact: input.borrowerContact,
      dueOn: input.dueOn,
      notes: input.notes,
    });
    return jsonOk({ loan }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
