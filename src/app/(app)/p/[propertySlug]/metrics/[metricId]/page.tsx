import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { MetricChart } from "@/components/metrics/metric-chart";
import { ReadingTable, type ReadingRow } from "@/components/metrics/reading-table";
import {
  formatBucketLabel,
  formatMetricDelta,
  formatMetricNumber,
  metricAggregationLabel,
  metricDeltaToneBadgeVariant,
  metricKindLabel,
  type MetricBucket,
} from "@/lib/metrics";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { getMetric, getMetricSeries, listReadings } from "@/server/services/metrics";
import { getPropertyBySlug } from "@/server/services/properties";
import { NotFoundError, ForbiddenError } from "@/server/http/errors";
import { DEMO_METRIC_IDS } from "@/demo/constants";

export const metadata = {
  title: `Metric · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string; metricId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function demoMetricParams({ params }: { params: { propertySlug: string } }) {
  return (DEMO_METRIC_IDS[params.propertySlug] ?? []).map((metricId) => ({ metricId }));
}

export const generateStaticParams =
  process.env.STATIC_EXPORT === "1" ? demoMetricParams : undefined;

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

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function resolveRange(range: string): { from: string; to: string; bucket: MetricBucket; label: string } {
  const to = new Date();
  const fromDate = new Date(to.getTime());
  let bucket: MetricBucket = "day";
  if (range === "7d") {
    fromDate.setUTCDate(fromDate.getUTCDate() - 6);
  } else if (range === "90d") {
    fromDate.setUTCDate(fromDate.getUTCDate() - 89);
    bucket = "week";
  } else if (range === "12m") {
    fromDate.setUTCMonth(fromDate.getUTCMonth() - 11);
    bucket = "month";
  } else {
    fromDate.setUTCDate(fromDate.getUTCDate() - 29);
    bucket = "day";
  }
  return { from: isoDate(fromDate), to: isoDate(to), bucket, label: range };
}

const RANGES: { value: string; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "12m", label: "12 months" },
];

async function Content({ params, searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug, metricId } = await params;
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch {
    notFound();
  }

  let metric;
  try {
    metric = await getMetric(actor, metricId);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
    throw error;
  }
  if (metric.propertyId !== property.id) notFound();

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  const rawParams = await readSearchParams(searchParams);
  const rawRange = Array.isArray(rawParams.range) ? rawParams.range[0] : rawParams.range;
  const range = RANGES.some((option) => option.value === rawRange) ? rawRange! : "30d";
  const resolved = resolveRange(range);

  const [series, readings] = await Promise.all([
    getMetricSeries(actor, metric.id, {
      from: resolved.from,
      to: resolved.to,
      bucket: resolved.bucket,
    }),
    listReadings(actor, metric.id, { from: resolved.from, to: resolved.to }),
  ]);

  const points = series.map((point) => ({
    bucketStart: point.bucketStart,
    value: point.value,
    label: formatBucketLabel(point.bucketStart, resolved.bucket),
  }));

  const readingRows: ReadingRow[] = readings.map((reading) => ({
    id: reading.id,
    value: reading.value,
    recordedOn: reading.recordedOn,
    notes: reading.notes,
  }));

  const delta = formatMetricDelta(metric.latestValue, metric.targetValue, metric.aggregation);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="mb-6">
        <Link
          href={`/p/${property.slug}/metrics`}
          className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          ← Back to metrics
        </Link>
      </div>

      <header className="rounded-[1rem] bg-card p-6 ring-1 ring-foreground/10">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
              {metricKindLabel(metric.kind)} · {metricAggregationLabel(metric.aggregation)}
            </p>
            <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight text-foreground">
              {metric.name}
            </h1>
            {metric.description ? (
              <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
                {metric.description}
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{metric.unit}</Badge>
              {metric.category ? <Badge variant="outline">{metric.category}</Badge> : null}
              {delta.tone !== "none" ? (
                <Badge variant={metricDeltaToneBadgeVariant(delta.tone)}>
                  {delta.tone === "warn" ? "Over target" : "Within target"}
                </Badge>
              ) : null}
            </div>
          </div>
          <div className="sm:text-right">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Latest reading
            </p>
            <p className="mt-1 font-heading text-3xl font-semibold tabular-nums text-foreground">
              {formatMetricNumber(metric.latestValue, metric.kind, metric.unit)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {metric.latestRecordedOn ? metric.latestRecordedOn : "No readings yet"}
            </p>
            {metric.targetValue !== null ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Target {formatMetricNumber(metric.targetValue, metric.kind, metric.unit)}
              </p>
            ) : null}
          </div>
        </div>
      </header>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
          Show
        </span>
        {RANGES.map((option) => {
          const active = option.value === range;
          return (
            <Link
              key={option.value}
              href={`/p/${property.slug}/metrics/${metric.id}?range=${option.value}`}
              className={`rounded-full px-3 py-1 text-xs ring-1 transition-colors ${
                active
                  ? "bg-primary text-primary-foreground ring-primary"
                  : "bg-card text-muted-foreground ring-foreground/10 hover:text-foreground"
              }`}
              aria-current={active ? "page" : undefined}
            >
              {option.label}
            </Link>
          );
        })}
      </div>

      <div className="mt-5 space-y-6">
        <MetricChart
          points={points}
          kind={metric.kind}
          unit={metric.unit}
          metricName={metric.name}
        />
        <ReadingTable
          metricId={metric.id}
          kind={metric.kind}
          unit={metric.unit}
          readings={readingRows}
          canWrite={canWrite}
        />
      </div>
    </div>
  );
}

export default function MetricDetailPage({ params, searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}
