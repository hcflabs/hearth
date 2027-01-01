import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatUtcDate } from "@/lib/date-format";
import { formatMetricNumber, metricKindLabel } from "@/lib/metrics";

export interface OverviewMetricRow {
  id: string;
  name: string;
  kind: string;
  unit: string;
  latestValue: number | null;
  latestRecordedOn: string | null;
}

/**
 * Compact metric rows for the overview. Uses the metric list's latest-reading
 * summary fields so the page doesn't fan out into per-metric series queries.
 */
export function MetricRows({
  propertySlug,
  metrics,
}: {
  propertySlug: string;
  metrics: OverviewMetricRow[];
}) {
  return (
    <section aria-label="Metrics at a glance" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-heading text-xl font-semibold text-foreground">
            Things you&apos;re following
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Latest readings for the things that matter to you.
          </p>
        </div>
        <Link
          href={`/p/${propertySlug}/metrics`}
          className="text-sm text-primary underline underline-offset-4 hover:text-primary/80"
        >
          All metrics
        </Link>
      </div>

      <ul className="divide-y divide-border/60 rounded-[1rem] bg-card px-4 ring-1 ring-foreground/10">
        {metrics.map((metric) => (
          <li key={metric.id}>
            <Link
              href={`/p/${propertySlug}/metrics/${metric.id}`}
              className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-[0.75rem] px-2 py-3 transition-colors hover:bg-muted/40"
            >
              <span className="min-w-0">
                <span className="block text-sm text-foreground">{metric.name}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {metricKindLabel(metric.kind)} ·{" "}
                  {metric.latestRecordedOn
                    ? `Latest ${formatUtcDate(metric.latestRecordedOn)}`
                    : "No readings yet"}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <span className="font-medium tabular-nums text-foreground">
                  {formatMetricNumber(metric.latestValue, metric.kind, metric.unit)}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
