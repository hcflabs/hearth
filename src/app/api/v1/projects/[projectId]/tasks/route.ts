import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { createTask, listTasks } from "@/server/services/projects";
import { createTaskSchema } from "@/server/validation/projects";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { projectId } = await context.params;
    const tasks = await listTasks(actor, projectId);
    return jsonOk({ tasks });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { projectId } = await context.params;
    const input = parseBody(createTaskSchema, await readJson(request));
    const task = await createTask(actor, projectId, input);
    return jsonOk({ task }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
