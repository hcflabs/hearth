import type { BadgeTone } from "./items";

export {
  buildChartSeries,
  formatMetricDelta,
  type ChartPoint,
  type MetricAggregation,
  type MetricDelta,
} from "./metrics";

export type AlertKind = "maintenance" | "warranty" | "expiry" | "low_stock" | "loan";
export type AlertSeverity = "overdue" | "warning";

export function alertSeverityLabel(severity: string): string {
  return severity === "overdue" ? "Overdue" : "Worth a look";
}

export function alertSeverityBadgeVariant(severity: string): BadgeTone {
  return severity === "overdue" ? "destructive" : "warning";
}

export function alertKindLabel(kind: string): string {
  switch (kind) {
    case "maintenance":
      return "Maintenance";
    case "warranty":
      return "Warranty";
    case "expiry":
      return "Expiry";
    case "low_stock":
      return "Low stock";
    case "loan":
      return "Loan";
    default:
      return kind;
  }
}

/**
 * Calm, household-language summary of the alert queue — for example
 * "3 things need a little attention" instead of alarmist copy.
 */
export function alertSummary(count: number): string {
  if (count === 0) return "Everything looks settled for now";
  if (count === 1) return "1 thing needs a little attention";
  return `${count} things need a little attention`;
}

export function groupAlertsBySeverity<T extends { severity: string }>(
  alerts: T[],
): { overdue: T[]; warning: T[] } {
  const overdue: T[] = [];
  const warning: T[] = [];
  for (const alert of alerts) {
    if (alert.severity === "overdue") overdue.push(alert);
    else warning.push(alert);
  }
  return { overdue, warning };
}

export function portfolioCurrencyTotals<T extends { currency: string; currentValueCents: number }>(
  properties: T[],
): Record<string, { currentValueCents: number; propertyCount: number }> {
  const totals: Record<string, { currentValueCents: number; propertyCount: number }> = {};
  for (const property of properties) {
    const bucket = totals[property.currency] ?? { currentValueCents: 0, propertyCount: 0 };
    bucket.currentValueCents += property.currentValueCents;
    bucket.propertyCount += 1;
    totals[property.currency] = bucket;
  }
  return totals;
}
