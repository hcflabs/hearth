import { getActor } from "@/server/auth/actor";
import { AppError } from "@/server/http/errors";
import { jsonError, jsonOk, requireActor } from "@/server/http/response";
import { writeAudit } from "@/server/services/audit";
import { requirePropertyAccess } from "@/server/services/authorization";
import { getInsuranceReport } from "@/server/services/inventory/reports";
import { buildInsuranceReportCsv } from "@/lib/reports";
import { parseBody } from "@/server/validation/properties";
import { insuranceReportQuerySchema } from "@/server/validation/reports";

interface RouteContext {
  params: Promise<{ propertyId: string }>;
}

function queryObject(url: URL): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    if (value.trim() !== "") raw[key] = value;
  }
  return raw;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getActor(request);
    requireActor(actor);
    const { propertyId } = await context.params;
    const url = new URL(request.url);
    const query = parseBody(insuranceReportQuerySchema, queryObject(url));
    const report = await getInsuranceReport(actor, propertyId, {
      locationId: query.locationId,
      categoryId: query.categoryId,
      status: query.status,
      missingDocuments: query.missingDocuments,
      groupBy: query.groupBy,
    });

    if (query.format === "csv") {
      await requirePropertyAccess(actor, propertyId, "viewer", "read");
      const csv = buildInsuranceReportCsv(report);
      await writeAudit(actor, {
        propertyId,
        action: "report.insurance.export",
        entityType: "property",
        entityId: propertyId,
        diff: {
          format: "csv",
          locationId: query.locationId ?? null,
          categoryId: query.categoryId ?? null,
          status: query.status ?? null,
          missingDocuments: query.missingDocuments ?? false,
          rows: report.totalsByCurrency[report.currency]?.count ?? 0,
        },
      });
      return new Response(csv, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="insurance-report-${propertyId}.csv"`,
          "cache-control": "no-store",
        },
      });
    }

    return jsonOk({ report });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return jsonError(error);
  }
}
