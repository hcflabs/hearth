import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { archiveTask, getTask, updateTask } from "@/server/services/projects";
import { updateTaskSchema } from "@/server/validation/projects";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ taskId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { taskId } = await context.params;
    const task = await getTask(actor, taskId);
    return jsonOk({ task });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { taskId } = await context.params;
    const input = parseBody(updateTaskSchema, await readJson(request));
    const task = await updateTask(actor, taskId, input);
    return jsonOk({ task });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { taskId } = await context.params;
    await archiveTask(actor, taskId);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
