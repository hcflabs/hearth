import type { ReactNode } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { formatUtcDate } from "@/lib/date-format";
import {
  formatMetricDelta,
  formatMetricNumber,
  metricAggregationLabel,
  metricDeltaToneBadgeVariant,
  metricKindLabel,
  type ChartPoint,
  type MetricAggregation,
} from "@/lib/metrics";

export interface MetricCardData {
  id: string;
  name: string;
  description: string | null;
  kind: string;
  unit: string;
  aggregation: string;
  targetValue: number | null;
  latestValue: number | null;
  latestRecordedOn: string | null;
  targetDelta: number | null;
  sparkline: ChartPoint[];
  propertySlug?: string;
  propertyName?: string;
}

function Sparkline({ points }: { points: ChartPoint[] }) {
  const values = points.map((point) => point.value);
  const numeric = values.filter((value): value is number => value !== null);
  if (numeric.length < 2) return null;
  const width = 120;
  const height = 32;
  const min = Math.min(...numeric);
  const max = Math.max(...numeric);
  const span = max - min || 1;
  const step = points.length > 1 ? width / (points.length - 1) : width;
  let started = false;
  const segments: string[] = [];
  points.forEach((point, index) => {
    if (point.value === null) {
      started = false;
      return;
    }
    const x = index * step;
    const y = height - ((point.value - min) / span) * (height - 4) - 2;
    segments.push(`${started ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`);
    started = true;
  });
  if (segments.length < 2) return null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-8 w-full max-w-[140px] text-[var(--chart-1)]"
      role="img"
      aria-label="Recent readings trend"
      preserveAspectRatio="none"
    >
      <path d={segments.join(" ")} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function DeltaLine({
  latestValue,
  targetValue,
  aggregation,
  kind,
  unit,
}: {
  latestValue: number | null;
  targetValue: number | null;
  aggregation: string;
  kind: string;
  unit: string;
}): ReactNode {
  const delta = formatMetricDelta(latestValue, targetValue, aggregation as MetricAggregation);
  if (delta.tone === "none" || delta.value === null) return null;
  const absolute = formatMetricNumber(Math.abs(delta.value), kind, kind === "currency" ? unit : unit);
  const direction = delta.value > 0 ? "over" : "under";
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <Badge variant={metricDeltaToneBadgeVariant(delta.tone)}>
        {delta.tone === "warn" ? "Over target" : "Within target"}
      </Badge>
      <span className="tabular-nums">
        {absolute} {direction} target
      </span>
    </div>
  );
}

export function MetricCards({
  propertySlug,
  metrics,
  canWrite,
}: {
  propertySlug: string;
  metrics: MetricCardData[];
  canWrite: boolean;
}) {
  return (
    <section aria-label="Metrics">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {metrics.map((metric) => (
          <article
            key={metric.id}
            className="flex flex-col rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 transition-shadow hover:shadow-[0_18px_44px_-30px_oklch(0.52_0.13_42/0.45)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-heading text-lg font-semibold leading-snug text-foreground">
                  {metric.name}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {metric.propertyName ? `${metric.propertyName} · ` : ""}
                  {metricKindLabel(metric.kind)} · {metricAggregationLabel(metric.aggregation)}
                </p>
              </div>
              <Badge variant="secondary">{metric.unit}</Badge>
            </div>
            {metric.description ? (
              <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted-foreground">
                {metric.description}
              </p>
            ) : null}
            <div className="mt-4">
              <p className="font-heading text-2xl font-semibold tabular-nums text-foreground">
                {formatMetricNumber(metric.latestValue, metric.kind, metric.unit)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {metric.latestRecordedOn
                  ? `Latest reading ${formatUtcDate(metric.latestRecordedOn)}`
                  : "No readings yet"}
              </p>
              <div className="mt-3 h-8">
                <Sparkline points={metric.sparkline} />
              </div>
            </div>
            <DeltaLine
              latestValue={metric.latestValue}
              targetValue={metric.targetValue}
              aggregation={metric.aggregation}
              kind={metric.kind}
              unit={metric.unit}
            />
            <div className="mt-5 flex items-center justify-end">
              <Link
                href={`/p/${metric.propertySlug ?? propertySlug}/metrics/${metric.id}`}
                className="text-sm text-primary underline underline-offset-4 hover:text-primary/80"
              >
                {canWrite ? "Open metric" : "View metric"}
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
