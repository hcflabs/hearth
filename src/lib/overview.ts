import type { BadgeTone } from "./items";
import { listFilterHref } from "./place-filter";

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

export interface OverviewShortcutCounts {
  inventoryCount: number;
  activeProjects: number;
  overdueTasks: number;
  maintenanceDue: number;
  warrantiesExpiring: number;
  expiringItems: number;
  lowStock: number;
}

export interface OverviewShortcut {
  key: "inventory" | "projects";
  label: string;
  href: string;
  count: number;
  hint: string;
}

/**
 * One-click overview shortcuts into inventory and projects. Hrefs are built
 * from the active property slug and counts come from lightweight aggregates.
 */
export function overviewShortcuts(
  propertySlug: string,
  counts: OverviewShortcutCounts,
): OverviewShortcut[] {
  const inventoryAttention =
    counts.maintenanceDue + counts.warrantiesExpiring + counts.expiringItems + counts.lowStock;
  const inventoryHint = `${counts.inventoryCount === 1 ? "thing" : "things"} tracked${
    inventoryAttention > 0 ? ` · ${inventoryAttention} to look at` : ""
  }`;
  const projectsHint = `${counts.activeProjects === 1 ? "active project" : "active projects"} · ${
    counts.overdueTasks > 0
      ? `${counts.overdueTasks} ${counts.overdueTasks === 1 ? "task" : "tasks"} overdue`
      : "nothing overdue"
  }`;

  return [
    {
      key: "inventory",
      label: "Inventory",
      href: listFilterHref("/inventory", { place: propertySlug }),
      count: counts.inventoryCount,
      hint: inventoryHint,
    },
    {
      key: "projects",
      label: "Projects",
      href: listFilterHref("/projects", { place: propertySlug }),
      count: counts.activeProjects,
      hint: projectsHint,
    },
  ];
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
