import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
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

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { projectId } = await context.params;
  const project = await getProject(actor, projectId);
  const summary = await getProjectSummary(actor, projectId);
  return jsonOk({ project, summary });
});

export const PATCH = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { projectId } = await context.params;
  const input = parseBody(updateProjectSchema, await readJson(request));
  const project = await updateProject(actor, projectId, input);
  return jsonOk({ project });
});

export const DELETE = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { projectId } = await context.params;
  await archiveProject(actor, projectId);
  return jsonOk({ ok: true });
});
