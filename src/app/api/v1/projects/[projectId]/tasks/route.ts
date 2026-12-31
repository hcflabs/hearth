import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createTask, listTasks } from "@/server/services/projects";
import { createTaskSchema } from "@/server/validation/projects";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { projectId } = await context.params;
  const tasks = await listTasks(actor, projectId);
  return jsonOk({ tasks });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { projectId } = await context.params;
  const input = parseBody(createTaskSchema, await readJson(request));
  const task = await createTask(actor, projectId, input);
  return jsonOk({ task }, 201);
});
