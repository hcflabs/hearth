import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { ChevronRight, Database, Plus } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { listDatasets } from "@/server/services/datasets";
import { getPropertyBySlug } from "@/server/services/properties";

export const metadata = {
  title: `Datasets · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-10 h-56 w-full rounded-[1rem]" />
    </div>
  );
}

function rowLabel(count: number): string {
  return `${count} ${count === 1 ? "row" : "rows"}`;
}

function columnLabel(count: number): string {
  return `${count} ${count === 1 ? "column" : "columns"}`;
}

async function Content({ params }: PageProps) {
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

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";
  const datasets = await listDatasets(actor, property.id);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Datasets"
        title={`Datasets at ${property.name}`}
        description="Flexible tables for the things that don't fit anywhere else — you choose the columns and rows."
        action={
          canWrite ? (
            <Link
              href={`/p/${property.slug}/datasets/new`}
              className={buttonVariants({ className: "h-9 gap-1.5 px-3.5" })}
            >
              <Plus className="size-4" aria-hidden />
              New dataset
            </Link>
          ) : null
        }
      />

      {datasets.length === 0 ? (
        <EmptyState
          icon={<Database className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No datasets yet"
          description="Create one and shape it to your home — you choose the columns and rows."
          actionLabel={canWrite ? "New dataset" : undefined}
          actionHref={canWrite ? `/p/${property.slug}/datasets/new` : undefined}
        />
      ) : (
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {datasets.map((dataset) => (
            <Link
              key={dataset.id}
              href={`/p/${property.slug}/datasets/${dataset.id}`}
              className="group flex flex-col rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 transition-shadow hover:shadow-[0_18px_44px_-30px_oklch(0.52_0.13_42/0.45)]"
            >
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                  <Database className="size-4" strokeWidth={1.5} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-heading text-lg font-semibold leading-snug text-foreground">
                    {dataset.name}
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {rowLabel(dataset.rowCount)} · {columnLabel(dataset.columns.length)}
                  </p>
                </div>
                <ChevronRight
                  className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                  aria-hidden
                />
              </div>

              {dataset.description ? (
                <p className="mt-3 line-clamp-2 text-sm leading-6 text-muted-foreground">
                  {dataset.description}
                </p>
              ) : (
                <p className="mt-3 text-sm leading-6 text-muted-foreground">No description yet.</p>
              )}

              <div className="mt-4 flex flex-wrap gap-1.5">
                {dataset.columns.slice(0, 4).map((column) => (
                  <span
                    key={column.key}
                    className="rounded-full bg-muted/60 px-2 py-0.5 text-xs text-muted-foreground"
                  >
                    {column.label}
                  </span>
                ))}
                {dataset.columns.length > 4 ? (
                  <span className="rounded-full bg-muted/60 px-2 py-0.5 text-xs text-muted-foreground">
                    +{dataset.columns.length - 4} more
                  </span>
                ) : null}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function DatasetsPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
