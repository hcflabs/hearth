import type { BadgeTone } from "./items";

export type MaintenanceIntervalUnit =
  | "days"
  | "weeks"
  | "months"
  | "years"
  | "miles"
  | "kilometers";
export type MaintenanceTriggerType = "time" | "mileage" | "manual";
export type MaintenanceDueState = "overdue" | "upcoming" | "active" | "none";

export const INTERVAL_UNIT_OPTIONS: { value: MaintenanceIntervalUnit; label: string }[] = [
  { value: "days", label: "Days" },
  { value: "weeks", label: "Weeks" },
  { value: "months", label: "Months" },
  { value: "years", label: "Years" },
];

export const MILEAGE_UNIT_OPTIONS: { value: MaintenanceIntervalUnit; label: string }[] = [
  { value: "miles", label: "Miles" },
  { value: "kilometers", label: "Kilometers" },
];

export const TRIGGER_TYPE_OPTIONS: { value: MaintenanceTriggerType; label: string }[] = [
  { value: "time", label: "On a schedule" },
  { value: "mileage", label: "By mileage" },
  { value: "manual", label: "Manual / as needed" },
];

const UNIT_SINGULAR: Record<MaintenanceIntervalUnit, string> = {
  days: "day",
  weeks: "week",
  months: "month",
  years: "year",
  miles: "mile",
  kilometers: "kilometer",
};

const UNIT_PLURAL: Record<MaintenanceIntervalUnit, string> = {
  days: "days",
  weeks: "weeks",
  months: "months",
  years: "years",
  miles: "miles",
  kilometers: "kilometers",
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
  return `Every ${intervalValue.toLocaleString("en-US")} ${label}`;
}

/** Formats an alert's trigger condition and interval for display. */
export function formatMaintenanceTrigger(
  triggerType: MaintenanceTriggerType | string | null | undefined,
  intervalValue: number | null | undefined,
  intervalUnit: string | null | undefined,
): string {
  if (triggerType === "manual") return "As needed";
  if (triggerType === "mileage") {
    if (!intervalValue || !intervalUnit) return "As needed";
    return formatInterval(intervalValue, intervalUnit);
  }
  return formatInterval(intervalValue, intervalUnit);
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
