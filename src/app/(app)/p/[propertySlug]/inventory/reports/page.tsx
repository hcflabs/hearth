import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { PageHeader } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  InsuranceReport,
  type ReportFilterOption,
  type ReportFilterValues,
} from "@/components/inventory/insurance-report";
import { getSessionActor } from "@/server/auth/actor";
import { getPropertyBySlug } from "@/server/services/properties";
import { listLocations } from "@/server/services/inventory/locations";
import { listCategories } from "@/server/services/inventory/categories";
import { getInsuranceReport } from "@/server/services/inventory/reports";
import { insuranceReportQuerySchema } from "@/server/validation/reports";

export const metadata = {
  title: `Valuation & insurance · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-80" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-10 h-24 w-full rounded-[1rem]" />
      <Skeleton className="mt-6 h-72 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params, searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug } = await params;
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch {
    notFound();
  }

  const rawParams = await readSearchParams(searchParams);
  const rawQuery: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string" && first.trim() !== "") rawQuery[key] = first;
  }
  const parsed = insuranceReportQuerySchema.safeParse(rawQuery);
  const query = parsed.success ? parsed.data : {};

  const [report, locationRows, categoryRows] = await Promise.all([
    getInsuranceReport(actor, property.id, {
      locationId: query.locationId,
      categoryId: query.categoryId,
      status: query.status,
      missingDocuments: query.missingDocuments,
      groupBy: query.groupBy,
    }),
    listLocations(actor, property.id),
    listCategories(actor, property.id),
  ]);

  const locations: ReportFilterOption[] = locationRows.map((location) => ({
    id: location.id,
    name: location.name,
  }));
  const categories: ReportFilterOption[] = categoryRows.map((category) => ({
    id: category.id,
    name: category.name,
  }));
  const filters: ReportFilterValues = {
    locationId: query.locationId,
    categoryId: query.categoryId,
    status: query.status,
    missingDocuments: query.missingDocuments ? "true" : undefined,
    groupBy: query.groupBy,
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="mb-6">
        <Link
          href={`/p/${property.slug}/inventory`}
          className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          ← Back to inventory
        </Link>
      </div>

      <PageHeader
        eyebrow="Inventory"
        title={`Valuation & insurance at ${property.name}`}
        description="A calm schedule of what things are worth, what's insured, and where paperwork is missing. Print it or export it for your insurer."
      />

      <InsuranceReport
        propertyId={property.id}
        propertySlug={property.slug}
        currency={property.currency}
        report={report}
        locations={locations}
        categories={categories}
        filters={filters}
      />
    </div>
  );
}

export default function InsuranceReportPage({ params, searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}
