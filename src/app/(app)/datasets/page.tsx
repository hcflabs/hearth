import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { Home, Table2 } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { listDatasetsForActor } from "@/server/services/datasets";
import { formatDate } from "@/lib/items";

export const metadata = {
  title: `Datasets · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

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

async function Content() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const datasets = await listDatasetsForActor(actor);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Datasets"
        title="Every table you keep"
        description="Your spreadsheets, grouped in one place."
      />

      {datasets.length === 0 ? (
        <EmptyState
          icon={<Table2 className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No datasets yet"
          description="When you add a table for one of your places, it will show up here."
        />
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {datasets.map((dataset) => (
            <article
              key={dataset.id}
              className="flex flex-col rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 transition-colors hover:ring-foreground/20"
            >
              <div className="flex items-start justify-between gap-3">
                <Link
                  href={`/p/${dataset.propertySlug}/datasets/${dataset.id}`}
                  className="font-heading text-lg font-semibold leading-snug text-foreground hover:text-primary"
                >
                  {dataset.name}
                </Link>
                <Badge variant="secondary" className="shrink-0 gap-1">
                  <Home className="size-3" strokeWidth={1.5} aria-hidden />
                  {dataset.propertyName || "Unknown place"}
                </Badge>
              </div>
              {dataset.description ? (
                <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted-foreground">
                  {dataset.description}
                </p>
              ) : null}
              <p className="mt-4 text-xs text-muted-foreground">
                {dataset.rowCount} {dataset.rowCount === 1 ? "row" : "rows"} · updated{" "}
                {formatDate(dataset.updatedAt)}
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export default function DatasetsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
