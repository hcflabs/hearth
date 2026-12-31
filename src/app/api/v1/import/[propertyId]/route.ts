import { getActor } from "@/server/auth/actor";
import { AppError } from "@/server/http/errors";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { commitImport, dryRunImport } from "@/server/services/importExport/import";
import { importBundle, type Bundle } from "@/server/services/importExport/bundle";
import { importRequestSchema } from "@/server/validation/import";
import { parseBody, readJson } from "@/server/validation/properties";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const body = await readJson(request);
    const url = new URL(request.url);

    if (
      body &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      ("schemaVersion" in body || "bundle" in body)
    ) {
      const raw = body as Record<string, unknown>;
      const bundle = ("bundle" in raw ? raw.bundle : raw) as Bundle;
      const updateProperty =
        raw.updateProperty === true || url.searchParams.get("updateProperty") === "true";
      const onConflict =
        raw.onConflict === "update" || url.searchParams.get("onConflict") === "update"
          ? "update"
          : "skip";
      const result = await importBundle(actor, propertyId, bundle, {
        updateProperty,
        onConflict,
      });
      return jsonOk(result);
    }

    const input = parseBody(importRequestSchema, body);

    if (input.previewToken) {
      const result = await commitImport(actor, propertyId, {
        module: input.module,
        csv: input.csv,
        datasetId: input.datasetId,
        onConflict: input.onConflict,
        previewToken: input.previewToken,
      });
      return jsonOk(result);
    }

    const result = await dryRunImport(actor, propertyId, {
      module: input.module,
      csv: input.csv,
      datasetId: input.datasetId,
      onConflict: input.onConflict,
    });
    return jsonOk(result);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return jsonError(error);
  }
}
