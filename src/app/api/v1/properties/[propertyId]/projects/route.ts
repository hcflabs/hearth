import { getActor } from "@/server/auth/actor";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import { createProject, listProjects } from "@/server/services/projects";
import { createProjectSchema } from "@/server/validation/projects";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const url = new URL(request.url);
  const projects = await listProjects(actor, propertyId, {
    status: url.searchParams.get("status"),
    priority: url.searchParams.get("priority"),
    search: url.searchParams.get("search"),
    includeArchived: url.searchParams.get("includeArchived") === "true",
  });
  return jsonOk({ projects });
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { propertyId } = await context.params;
  const input = parseBody(createProjectSchema, await readJson(request));
  const project = await createProject(actor, propertyId, input);
  return jsonOk({ project }, 201);
});
