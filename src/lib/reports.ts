import type { BadgeTone } from "./items";

export type InsuranceGroupBy = "currency" | "category" | "location";

export const INSURANCE_GROUP_OPTIONS: ReadonlyArray<{
  value: InsuranceGroupBy;
  label: string;
}> = [
  { value: "category", label: "Category" },
  { value: "location", label: "Location" },
  { value: "currency", label: "Currency" },
];

export interface CurrencyTotals {
  count: number;
  purchaseCostCents: number;
  currentValueCents: number;
  replacementCostCents: number;
  insuredValueCents: number;
}

export interface InsuranceReportRow {
  id: string;
  name: string;
  assetTag: string | null;
  categoryId: string | null;
  categoryName: string | null;
  locationId: string | null;
  locationName: string | null;
  status: string;
  condition: string;
  purchaseCostCents: number | null;
  currentValueCents: number | null;
  replacementCostCents: number | null;
  insuredValueCents: number | null;
  hasPhoto: boolean;
  hasReceipt: boolean;
}

export interface InsuranceReportGroup {
  key: string;
  items: InsuranceReportRow[];
}

export interface InsuranceReportData {
  currency: string;
  groupBy: InsuranceGroupBy;
  totalsByCurrency: Record<string, CurrencyTotals>;
  groups: InsuranceReportGroup[];
  missingPhotoCount: number;
  missingReceiptCount: number;
}

export const EMPTY_CURRENCY_TOTALS: CurrencyTotals = {
  count: 0,
  purchaseCostCents: 0,
  currentValueCents: 0,
  replacementCostCents: 0,
  insuredValueCents: 0,
};

/** Maps a missing-document flag to a soft status badge tone. */
export function documentBadgeTone(present: boolean): BadgeTone {
  return present ? "success" : "warning";
}

export function documentBadgeLabel(kind: "photo" | "receipt", present: boolean): string {
  if (present) return kind === "photo" ? "Photo on file" : "Receipt on file";
  return kind === "photo" ? "No photo" : "No receipt";
}

/** Formats integer cents as a fixed two-decimal amount (no currency symbol). */
export function formatCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return (cents / 100).toFixed(2);
}

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

const CSV_HEADER = [
  "asset_tag",
  "name",
  "category",
  "location",
  "status",
  "condition",
  "currency",
  "purchase_cost",
  "current_value",
  "replacement_cost",
  "insured_value",
  "has_photo",
  "has_receipt",
];

/**
 * Builds a spreadsheet-friendly CSV of the insurance schedule. Cash columns
 * are written as decimal major units so they open cleanly in spreadsheets.
 */
export function buildInsuranceReportCsv(report: InsuranceReportData): string {
  const lines = [CSV_HEADER.join(",")];
  for (const group of report.groups) {
    for (const row of group.items) {
      lines.push(
        [
          row.assetTag ?? "",
          row.name,
          row.categoryName ?? "",
          row.locationName ?? "",
          row.status,
          row.condition,
          report.currency,
          formatCents(row.purchaseCostCents),
          formatCents(row.currentValueCents),
          formatCents(row.replacementCostCents),
          formatCents(row.insuredValueCents),
          row.hasPhoto ? "yes" : "no",
          row.hasReceipt ? "yes" : "no",
        ]
          .map((value) => csvCell(String(value)))
          .join(","),
      );
    }
  }
  return lines.join("\n");
}
