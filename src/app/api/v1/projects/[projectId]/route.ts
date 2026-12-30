import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import {
  archiveProject,
  getProject,
  getProjectSummary,
  updateProject,
} from "@/server/services/projects";
import { updateProjectSchema } from "@/server/validation/projects";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { projectId } = await context.params;
    const project = await getProject(actor, projectId);
    const summary = await getProjectSummary(actor, projectId);
    return jsonOk({ project, summary });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { projectId } = await context.params;
    const input = parseBody(updateProjectSchema, await readJson(request));
    const project = await updateProject(actor, projectId, input);
    return jsonOk({ project });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { projectId } = await context.params;
    await archiveProject(actor, projectId);
    return jsonOk({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
