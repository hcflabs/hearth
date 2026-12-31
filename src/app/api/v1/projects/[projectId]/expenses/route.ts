import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createExpense, listExpenses } from "@/server/services/projects";
import { createExpenseSchema } from "@/server/validation/projects";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { projectId } = await context.params;
  const expenses = await listExpenses(actor, projectId);
  return jsonOk({ expenses });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { projectId } = await context.params;
  const input = parseBody(createExpenseSchema, await readJson(request));
  const expense = await createExpense(actor, projectId, input);
  return jsonOk({ expense }, 201);
});
