import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { Home, Ruler } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { resolveReadableProperties } from "@/server/services/properties";
import { listMetricsForProperties } from "@/server/services/metrics";
import { MetricCards, type MetricCardData } from "@/components/metrics/metric-cards";

export const metadata = {
  title: `Metrics · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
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

  const accessible = await resolveReadableProperties(actor);
  const propertyById = new Map(accessible.map((property) => [property.id, property]));
  const result = await listMetricsForProperties(
    accessible.map((property) => property.id),
    200,
  );

  const cards: MetricCardData[] = result.metrics.map((metric) => {
    const property = propertyById.get(metric.propertyId);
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
      sparkline: [],
      propertySlug: property?.slug,
      propertyName: property?.name,
    };
  });

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Metrics"
        title="Every measurement you follow"
        description="Readings over time across your places, in one list."
        action={
          <Badge variant="secondary" className="gap-1">
            <Home className="size-3" strokeWidth={1.5} aria-hidden />
            {accessible.length} {accessible.length === 1 ? "place" : "places"}
          </Badge>
        }
      />

      {cards.length === 0 ? (
        <EmptyState
          icon={<Ruler className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No metrics yet"
          description="Add the first thing you'd like to follow and we'll keep the story over time."
        />
      ) : (
        <div className="mt-8">
          <MetricCards propertySlug="" metrics={cards} canWrite={false} />
        </div>
      )}
    </div>
  );
}

export default function MetricsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
