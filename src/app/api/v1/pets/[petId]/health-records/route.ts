import { getActor } from "@/server/auth/actor";
import { ValidationError } from "@/server/http/errors";
import { jsonOk, requireActor } from "@/server/http/response";
import { apiHandler } from "@/server/http/api";
import {
  createHealthRecord,
  listHealthRecords,
} from "@/server/services/pets/healthRecords";
import {
  createHealthRecordSchema,
  healthProcedureTypeSchema,
  parseDateQueryParam,
  parseIncludeArchived,
  parsePagination,
} from "@/server/validation/pets";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ petId: string }>;
}

export const GET = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const url = new URL(request.url);
  const { page, limit } = parsePagination(url.searchParams);

  const rawProcedure = url.searchParams.get("procedureType");
  let procedureType = null;
  if (rawProcedure) {
    const parsed = healthProcedureTypeSchema.safeParse(rawProcedure);
    if (!parsed.success) {
      throw new ValidationError("Choose a valid procedure type.", {
        procedureType: ["Choose a valid procedure type."],
      });
    }
    procedureType = parsed.data;
  }

  const result = await listHealthRecords(actor, petId, {
    from: parseDateQueryParam(url.searchParams, "from"),
    to: parseDateQueryParam(url.searchParams, "to"),
    procedureType,
    includeArchived: parseIncludeArchived(url.searchParams),
    page,
    limit,
  });
  return jsonOk(result);
});

export const POST = apiHandler(async (request: Request, context: RouteContext) => {
  const actor = await getActor(request);
  requireActor(actor);
  const { petId } = await context.params;
  const input = parseBody(createHealthRecordSchema, await readJson(request));
  const healthRecord = await createHealthRecord(actor, petId, input);
  return jsonOk({ healthRecord }, 201);
});
