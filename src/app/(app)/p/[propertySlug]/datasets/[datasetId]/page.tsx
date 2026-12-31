import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { PageHeader } from "@/components/empty-state";
import { DatasetGrid } from "@/components/datasets/dataset-grid";
import { ExportMenu } from "@/components/import-export/export-menu";
import { ImportDialog } from "@/components/import-export/import-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { getDataset, listRows } from "@/server/services/datasets";
import { getPropertyBySlug } from "@/server/services/properties";
import { DEMO_DATASET_IDS } from "@/demo/constants";

export const metadata = {
  title: `Dataset · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string; datasetId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function demoDatasetParams({ params }: { params: { propertySlug: string } }) {
  return (DEMO_DATASET_IDS[params.propertySlug] ?? []).map((datasetId) => ({ datasetId }));
}

export const generateStaticParams =
  process.env.STATIC_EXPORT === "1" ? demoDatasetParams : undefined;

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-10 h-64 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params, searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug, datasetId } = await params;
  const rawSearch = await readSearchParams(searchParams);
  const importRequested = rawSearch.import === "csv" || rawSearch.import?.[0] === "csv";
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
    throw error;
  }

  let dataset;
  try {
    dataset = await getDataset(actor, datasetId);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
    throw error;
  }
  if (dataset.propertyId !== property.id) notFound();

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  const page = await listRows(actor, dataset.id, { limit: 200 });
  const rows = page.rows.map((row) => ({
    id: row.id,
    data: row.data,
    externalId: row.externalId,
  }));

  const rowCountLabel = `${dataset.rowCount} ${dataset.rowCount === 1 ? "row" : "rows"}`;
  const columnCountLabel = `${dataset.columns.length} ${
    dataset.columns.length === 1 ? "column" : "columns"
  }`;

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="mb-6">
        <Link
          href={`/p/${property.slug}/datasets`}
          className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          ← Back to datasets
        </Link>
      </div>

      <PageHeader
        eyebrow="Dataset"
        title={dataset.name}
        description={
          dataset.description ||
          "A flexible table shaped around what you need to keep track of."
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canWrite ? (
              <ImportDialog
                propertyId={property.id}
                module="dataset_rows"
                datasetId={dataset.id}
                canWrite={canWrite}
                defaultOpen={importRequested}
              />
            ) : null}
            <ExportMenu
              propertyId={property.id}
              datasetId={dataset.id}
              options={[{ module: "dataset_rows", label: "This dataset (CSV)" }]}
            />
          </div>
        }
      />

      <p className="mt-4 text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
        {rowCountLabel} · {columnCountLabel}
      </p>

      <DatasetGrid
        datasetId={dataset.id}
        datasetName={dataset.name}
        propertySlug={property.slug}
        columns={dataset.columns}
        rows={rows}
        rowCount={dataset.rowCount}
        canWrite={canWrite}
      />
    </div>
  );
}

export default function DatasetPage({ params, searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}
