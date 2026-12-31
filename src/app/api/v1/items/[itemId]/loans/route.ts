import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createLoan, listLoans } from "@/server/services/inventory/loans";
import { loanFieldsSchema } from "@/server/validation/loans";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ itemId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { itemId } = await context.params;
  const loans = await listLoans(actor, itemId);
  return jsonOk({ loans });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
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
});
