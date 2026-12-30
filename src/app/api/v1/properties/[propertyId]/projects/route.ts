import { getActor } from "@/server/auth/actor";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { createProject, listProjects } from "@/server/services/projects";
import { createProjectSchema } from "@/server/validation/projects";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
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
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const input = parseBody(createProjectSchema, await readJson(request));
    const project = await createProject(actor, propertyId, input);
    return jsonOk({ project }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
