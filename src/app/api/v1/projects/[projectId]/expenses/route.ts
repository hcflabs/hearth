import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { createExpense, listExpenses } from "@/server/services/projects";
import { createExpenseSchema } from "@/server/validation/projects";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { projectId } = await context.params;
    const expenses = await listExpenses(actor, projectId);
    return jsonOk({ expenses });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { projectId } = await context.params;
    const input = parseBody(createExpenseSchema, await readJson(request));
    const expense = await createExpense(actor, projectId, input);
    return jsonOk({ expense }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
