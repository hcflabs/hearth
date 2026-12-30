import { getActor } from "@/server/auth/actor";
import { NotFoundError } from "@/server/http/errors";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { getItem } from "@/server/services/inventory/items";
import { createLoan, listPropertyLoans } from "@/server/services/inventory/loans";
import { createLoanSchema } from "@/server/validation/loans";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const loans = await listPropertyLoans(actor, propertyId);
    return jsonOk({ loans });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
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
  } catch (error) {
    return jsonError(error);
  }
}
