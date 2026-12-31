import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { Home, Plus } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { MetricCards, type MetricCardData } from "@/components/metrics/metric-cards";
import { AlertQueue } from "@/components/overview/alert-queue";
import { KpiCards } from "@/components/overview/kpi-cards";
import { RecentActivity } from "@/components/overview/recent-activity";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBucketLabel } from "@/lib/metrics";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { getMetricSeries, listMetrics } from "@/server/services/metrics";
import { getOverview } from "@/server/services/overview";
import { getPropertyBySlug } from "@/server/services/properties";

export const metadata = {
  title: `Overview · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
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

  const overview = await getOverview(actor, property.id);
  const metrics = await listMetrics(actor, property.id);
  const to = new Date();
  const from = new Date(to.getTime() - 29 * 24 * 60 * 60 * 1000);

  const metricCards: MetricCardData[] = await Promise.all(
    metrics.slice(0, 3).map(async (metric) => {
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

  const isQuiet =
    overview.inventoryCount === 0 &&
    overview.alerts.length === 0 &&
    overview.recentAudit.length === 0 &&
    metrics.length === 0;

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow={property.name}
        title="Your home at a glance"
        description="What's here, what's been happening, and what needs a little attention."
        action={
          canWrite ? (
            <Link
              href={`/p/${property.slug}/inventory/items/new`}
              className={buttonVariants({ className: "h-9 gap-1.5 px-3.5" })}
            >
              <Plus className="size-4" aria-hidden />
              Add an item
            </Link>
          ) : null
        }
      />

      {isQuiet ? (
        <EmptyState
          icon={<Home className="size-5" strokeWidth={1.5} aria-hidden />}
          title="Nothing to show just yet"
          description="Nothing here yet — add your first item and we'll start keeping track of it here."
          actionLabel={canWrite ? "Add an item" : undefined}
          actionHref={canWrite ? `/p/${property.slug}/inventory/items/new` : undefined}
        />
      ) : (
        <div className="mt-8 space-y-8">
          <KpiCards overview={overview} propertyName={property.name} />

          <div className="grid gap-6 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <AlertQueue alerts={overview.alerts} propertySlug={property.slug} />
            </div>
            <div className="lg:col-span-2">
              <RecentActivity events={overview.recentAudit} />
            </div>
          </div>

          {metricCards.length > 0 ? (
            <section aria-label="Metrics at a glance" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-heading text-xl font-semibold text-foreground">
                    Things you&apos;re following
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    A few readings that matter to you, kept over time.
                  </p>
                </div>
                <Link
                  href={`/p/${property.slug}/metrics`}
                  className="text-sm text-primary underline underline-offset-4 hover:text-primary/80"
                >
                  All metrics
                </Link>
              </div>
              <MetricCards propertySlug={property.slug} metrics={metricCards} canWrite={canWrite} />
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}

export default function PropertyOverviewPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
