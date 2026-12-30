import type { BadgeTone } from "./items";

export type MetricKind = "measurement" | "currency" | "count" | "ratio";
export type MetricAggregation = "sum" | "avg" | "last" | "max" | "min";
export type MetricBucket = "day" | "week" | "month";

export const METRIC_KIND_OPTIONS: { value: MetricKind; label: string }[] = [
  { value: "measurement", label: "Measurement" },
  { value: "currency", label: "Money" },
  { value: "count", label: "Count" },
  { value: "ratio", label: "Ratio" },
];

export const METRIC_AGGREGATION_OPTIONS: { value: MetricAggregation; label: string }[] = [
  { value: "sum", label: "Total" },
  { value: "avg", label: "Average" },
  { value: "last", label: "Latest" },
  { value: "max", label: "Highest" },
  { value: "min", label: "Lowest" },
];

export const METRIC_BUCKET_OPTIONS: { value: MetricBucket; label: string }[] = [
  { value: "day", label: "By day" },
  { value: "week", label: "By week" },
  { value: "month", label: "By month" },
];

export function metricKindLabel(kind: string | null | undefined): string {
  return METRIC_KIND_OPTIONS.find((option) => option.value === kind)?.label ?? "Metric";
}

export function metricAggregationLabel(aggregation: string | null | undefined): string {
  return (
    METRIC_AGGREGATION_OPTIONS.find((option) => option.value === aggregation)?.label ?? "Total"
  );
}

export function metricBucketLabel(bucket: string | null | undefined): string {
  return METRIC_BUCKET_OPTIONS.find((option) => option.value === bucket)?.label ?? "By day";
}

export interface MetricDelta {
  value: number | null;
  tone: "ok" | "warn" | "none";
}

/**
 * Compares the latest reading to the metric's target. Going over target is a
 * gentle warning rather than an error; missing values stay neutral.
 */
export function formatMetricDelta(
  latest: number | null,
  target: number | null,
  aggregation: string,
): MetricDelta {
  if (latest === null || target === null || !Number.isFinite(latest) || !Number.isFinite(target)) {
    return { value: null, tone: "none" };
  }
  // Kept for future aggregation-specific wording; today any overrun is a warn.
  void aggregation;
  const value = latest - target;
  return { value, tone: latest > target ? "warn" : "ok" };
}

export function metricDeltaToneBadgeVariant(tone: MetricDelta["tone"]): BadgeTone {
  switch (tone) {
    case "warn":
      return "warning";
    case "ok":
      return "success";
    default:
      return "secondary";
  }
}

export function formatMetricNumber(
  value: number | null | undefined,
  kind: string | null | undefined,
  unit: string | null | undefined,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (kind === "currency") {
    const currency = (unit || "USD").toUpperCase();
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency,
        maximumFractionDigits: 2,
      }).format(value);
    } catch {
      return `${value.toFixed(2)} ${currency}`;
    }
  }
  const formatted = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

export interface ChartPoint {
  bucketStart: string;
  value: number | null;
  label: string;
}

export interface ChartReading {
  recordedOn: string;
  value: number;
}

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00Z`);
}

function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function bucketStartFor(dateOnly: string, bucket: string): string {
  if (bucket === "month") return `${dateOnly.slice(0, 7)}-01`;
  if (bucket === "week") {
    const date = toUtcDate(dateOnly);
    const offset = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - offset);
    return toDateOnly(date);
  }
  return dateOnly;
}

function nextBucketStart(bucketStart: string, bucket: string): string {
  const date = toUtcDate(bucketStart);
  if (bucket === "month") {
    date.setUTCMonth(date.getUTCMonth() + 1);
  } else if (bucket === "week") {
    date.setUTCDate(date.getUTCDate() + 7);
  } else {
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return toDateOnly(date);
}

function bucketLabel(bucketStart: string, bucket: string): string {
  const date = toUtcDate(bucketStart);
  if (Number.isNaN(date.getTime())) return bucketStart;
  if (bucket === "month") {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatBucketLabel(bucketStart: string, bucket: string): string {
  return bucketLabel(bucketStart, bucket);
}

function dateOnly(value: Date | string): string {
  if (typeof value === "string") return value.slice(0, 10);
  return toDateOnly(value);
}

/**
 * Buckets raw readings across a contiguous date range for charting. Empty
 * buckets stay null so the chart shows real gaps instead of inventing zeroes.
 */
export function buildChartSeries(
  readings: ChartReading[],
  from: Date | string,
  to: Date | string,
  bucket: string,
): ChartPoint[] {
  const start = dateOnly(from);
  const end = dateOnly(to);
  if (start > end) return [];

  const valuesByBucket = new Map<string, number[]>();
  for (const reading of readings) {
    const recordedOn = dateOnly(reading.recordedOn);
    if (recordedOn < start || recordedOn > end) continue;
    const key = bucketStartFor(recordedOn, bucket);
    const values = valuesByBucket.get(key) ?? [];
    values.push(Number(reading.value));
    valuesByBucket.set(key, values);
  }

  const points: ChartPoint[] = [];
  let cursor = bucketStartFor(start, bucket);
  let guard = 0;
  while (cursor <= end && guard < 5000) {
    const values = valuesByBucket.get(cursor) ?? [];
    const total = values.length > 0 ? values.reduce((sum, value) => sum + value, 0) : null;
    points.push({
      bucketStart: cursor,
      value: total,
      label: bucketLabel(cursor, bucket),
    });
    cursor = nextBucketStart(cursor, bucket);
    guard += 1;
  }
  return points;
}

export function metricStatusBadgeVariant(isActive: boolean): BadgeTone {
  return isActive ? "success" : "outline";
}
