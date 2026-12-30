import type { BadgeTone } from "./items";

export type MaintenanceIntervalUnit = "days" | "weeks" | "months" | "years";
export type MaintenanceDueState = "overdue" | "upcoming" | "active" | "none";

export const INTERVAL_UNIT_OPTIONS: { value: MaintenanceIntervalUnit; label: string }[] = [
  { value: "days", label: "Days" },
  { value: "weeks", label: "Weeks" },
  { value: "months", label: "Months" },
  { value: "years", label: "Years" },
];

const UNIT_SINGULAR: Record<MaintenanceIntervalUnit, string> = {
  days: "day",
  weeks: "week",
  months: "month",
  years: "year",
};

const UNIT_PLURAL: Record<MaintenanceIntervalUnit, string> = {
  days: "days",
  weeks: "weeks",
  months: "months",
  years: "years",
};

/** Turns 3 + "months" into the calm phrase "Every 3 months". */
export function formatInterval(
  intervalValue: number | null | undefined,
  intervalUnit: string | null | undefined,
): string {
  if (!intervalValue || !intervalUnit) return "Not set";
  const unit = intervalUnit as MaintenanceIntervalUnit;
  if (!(unit in UNIT_SINGULAR)) return "Not set";
  const label = intervalValue === 1 ? UNIT_SINGULAR[unit] : UNIT_PLURAL[unit];
  return `Every ${intervalValue} ${label}`;
}

export function dueStateLabel(state: MaintenanceDueState): string {
  switch (state) {
    case "overdue":
      return "Overdue";
    case "upcoming":
      return "Due soon";
    case "active":
      return "Active";
    default:
      return "Paused";
  }
}

export function dueStateBadgeVariant(state: MaintenanceDueState): BadgeTone {
  switch (state) {
    case "overdue":
      return "destructive";
    case "upcoming":
      return "warning";
    case "active":
      return "success";
    default:
      return "outline";
  }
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
