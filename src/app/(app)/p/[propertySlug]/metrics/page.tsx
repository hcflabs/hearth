import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { Plus, Ruler } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { ExportMenu } from "@/components/import-export/export-menu";
import { ImportDialog } from "@/components/import-export/import-dialog";
import { MetricCards, type MetricCardData } from "@/components/metrics/metric-cards";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBucketLabel } from "@/lib/metrics";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { getMetricSeries, listMetrics } from "@/server/services/metrics";
import { getPropertyBySlug } from "@/server/services/properties";

export const metadata = {
  title: `Metrics · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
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

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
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

  const metrics = await listMetrics(actor, property.id);
  const to = new Date();
  const from = new Date(to.getTime() - 29 * 24 * 60 * 60 * 1000);

  const cards: MetricCardData[] = await Promise.all(
    metrics.map(async (metric) => {
      let sparkline: MetricCardData["sparkline"] = [];
      try {
        const series = await getMetricSeries(actor, metric.id, {
          from: isoDate(from),
          to: isoDate(to),
          bucket: "day",
        });
        sparkline = series.map((point) => ({
          bucketStart: point.bucketStart,
          value: point.value,
          label: formatBucketLabel(point.bucketStart, "day"),
        }));
      } catch {
        sparkline = [];
      }
      return {
        id: metric.id,
        name: metric.name,
        description: metric.description,
        kind: metric.kind,
        unit: metric.unit,
        aggregation: metric.aggregation,
        targetValue: metric.targetValue,
        latestValue: metric.latestValue,
        latestRecordedOn: metric.latestRecordedOn,
        targetDelta: metric.targetDelta,
        sparkline,
      };
    }),
  );

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Metrics"
        title={`Metrics at ${property.name}`}
        description="Readings over time, like energy use or savings, kept in one calm place."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ImportDialog propertyId={property.id} module="metrics" canWrite={canWrite} />
            <ExportMenu
              propertyId={property.id}
              options={[
                { module: "metrics", label: "Metrics (CSV)" },
                { module: "readings", label: "Readings (CSV)" },
              ]}
            />
            {canWrite ? (
              <Link
                href={`/p/${property.slug}/metrics/new`}
                className={buttonVariants({ className: "h-9 gap-1.5 px-3.5" })}
              >
                <Plus className="size-4" aria-hidden />
                New metric
              </Link>
            ) : null}
          </div>
        }
      />

      {cards.length === 0 ? (
        <EmptyState
          icon={<Ruler className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No metrics yet"
          description="Add the first thing you'd like to follow and we'll keep the story over time."
          actionLabel={canWrite ? "New metric" : undefined}
          actionHref={canWrite ? `/p/${property.slug}/metrics/new` : undefined}
        />
      ) : (
        <div className="mt-8">
          <MetricCards propertySlug={property.slug} metrics={cards} canWrite={canWrite} />
        </div>
      )}
    </div>
  );
}

export default function MetricsPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
