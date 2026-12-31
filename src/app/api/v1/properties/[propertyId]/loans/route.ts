import { getActor } from "@/server/auth/actor";
import { NotFoundError } from "@/server/http/errors";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { getItem } from "@/server/services/inventory/items";
import { createLoan, listPropertyLoans } from "@/server/services/inventory/loans";
import { createLoanSchema } from "@/server/validation/loans";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const loans = await listPropertyLoans(actor, propertyId);
  return jsonOk({ loans });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(createLoanSchema, await readJson(request));
  const item = await getItem(actor, input.itemId);
  if (item.propertyId !== propertyId) {
    throw new NotFoundError("We couldn't find that item at this property.");
  }
  const loan = await createLoan(actor, item.id, {
    borrowerName: input.borrowerName,
    borrowerContact: input.borrowerContact,
    dueOn: input.dueOn,
    notes: input.notes,
  });
  return jsonOk({ loan }, 201);
});
