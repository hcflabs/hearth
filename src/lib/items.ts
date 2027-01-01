export const ITEM_STATUS_OPTIONS = [
  { value: "owned", label: "Owned" },
  { value: "loaned", label: "Loaned" },
  { value: "sold", label: "Sold" },
  { value: "disposed", label: "Disposed" },
  { value: "lost", label: "Lost" },
] as const;

export const ITEM_CONDITION_OPTIONS = [
  { value: "new", label: "New" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
  { value: "poor", label: "Poor" },
  { value: "unknown", label: "Unknown" },
] as const;

export type BadgeTone =
  | "default"
  | "secondary"
  | "destructive"
  | "success"
  | "warning"
  | "info"
  | "outline";

export function itemStatusLabel(status: string | null | undefined): string {
  return ITEM_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? "Owned";
}

export function itemConditionLabel(condition: string | null | undefined): string {
  return (
    ITEM_CONDITION_OPTIONS.find((option) => option.value === condition)?.label ?? "Unknown"
  );
}

export function itemStatusBadgeVariant(status: string | null | undefined): BadgeTone {
  switch (status) {
    case "owned":
      return "success";
    case "loaned":
      return "info";
    case "sold":
      return "secondary";
    case "disposed":
      return "outline";
    case "lost":
      return "destructive";
    default:
      return "secondary";
  }
}

export function itemConditionBadgeVariant(condition: string | null | undefined): BadgeTone {
  switch (condition) {
    case "new":
      return "success";
    case "good":
      return "info";
    case "fair":
      return "warning";
    case "poor":
      return "destructive";
    default:
      return "secondary";
  }
}

export function formatMoney(cents: number | null | undefined, currency: string): string {
  if (cents === null || cents === undefined) return "—";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatQuantity(quantity: string | number | null | undefined): string {
  if (quantity === null || quantity === undefined) return "0";
  const numeric = Number(quantity);
  if (!Number.isFinite(numeric)) return String(quantity);
  return Number.isInteger(numeric) ? String(numeric) : String(Number(numeric.toFixed(2)));
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export type DateTone = "overdue" | "soon" | "active" | "none";

export function warrantyState(
  expiresOn: string | null | undefined,
  today: Date = new Date(),
  windowDays = 90,
): { tone: DateTone; label: string } {
  if (!expiresOn) return { tone: "none", label: "" };
  const target = new Date(`${expiresOn}T00:00:00`).getTime();
  if (Number.isNaN(target)) return { tone: "none", label: "" };
  const diffDays = Math.round((target - startOfDay(today)) / DAY_MS);
  if (diffDays < 0) return { tone: "overdue", label: "Expired" };
  if (diffDays <= windowDays) return { tone: "soon", label: "Ending soon" };
  return { tone: "active", label: `Until ${formatDate(expiresOn)}` };
}

export function maintenanceState(
  nextDueOn: string | null | undefined,
  today: Date = new Date(),
  windowDays = 30,
): { tone: DateTone; label: string } {
  if (!nextDueOn) return { tone: "none", label: "" };
  const target = new Date(`${nextDueOn}T00:00:00`).getTime();
  if (Number.isNaN(target)) return { tone: "none", label: "" };
  const diffDays = Math.round((target - startOfDay(today)) / DAY_MS);
  if (diffDays < 0) return { tone: "overdue", label: "Overdue" };
  if (diffDays <= windowDays) return { tone: "soon", label: "Due soon" };
  return { tone: "active", label: formatDate(nextDueOn) };
}

export function dateToneVariant(tone: DateTone): BadgeTone {
  switch (tone) {
    case "overdue":
      return "destructive";
    case "soon":
      return "warning";
    default:
      return "secondary";
  }
}

export interface LocationLike {
  id: string;
  parentId: string | null;
  name: string;
}

/** Returns a human breadcrumb like "Garage / Tool shelf" for a location. */
export function locationPath(
  locations: readonly LocationLike[],
  locationId: string | null | undefined,
): string | null {
  if (!locationId) return null;
  const byId = new Map(locations.map((location) => [location.id, location]));
  const names: string[] = [];
  const seen = new Set<string>();
  let cursor: string | null | undefined = locationId;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const location = byId.get(cursor);
    if (!location) break;
    names.unshift(location.name);
    cursor = location.parentId;
  }
  return names.length > 0 ? names.join(" / ") : null;
}

export interface InventoryItemRow {
  id: string;
  propertyId: string;
  propertyName: string | null;
  propertySlug: string | null;
  currency: string | null;
  roomNames: string[];
  name: string;
  description: string | null;
  quantity: string;
  unit: string | null;
  condition: string;
  status: string;
  assetTag: string | null;
  currentValueCents: number | null;
  warrantyExpiresOn: string | null;
  expiresOn: string | null;
  categoryId: string | null;
  categoryName: string | null;
  locationId: string | null;
  locationName: string | null;
  attachmentCount: number;
  nextMaintenanceDue: string | null;
  tags: string[];
  model: string | null;
  manufacturer: string | null;
}
