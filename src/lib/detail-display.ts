import { TASK_STATUSES, type TaskStatus } from "./projects";

/**
 * Read-only detail views should stay calm: a field that was never filled in is
 * omitted instead of rendering an em dash. Zero and false are real values and
 * stay visible; null, undefined, blank strings, and empty lists do not.
 */
export function hasValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  return true;
}

/**
 * A single "1 each" quantity is the default for most items, so it adds noise to
 * the read view. Keep the field when there is a real count or a meaningful unit.
 */
export function shouldShowQuantity(
  quantity: string | number | null | undefined,
  unit: string | null | undefined,
): boolean {
  const numeric = Number(quantity ?? 0);
  if (!Number.isFinite(numeric) || numeric !== 1) return true;
  const normalized = (unit ?? "").trim().toLowerCase();
  return normalized !== "" && !["each", "unit", "units", "pcs"].includes(normalized);
}

export type ItemDetailTab =
  | "overview"
  | "files"
  | "maintenance"
  | "loans"
  | "related"
  | "history";

export interface ItemTabVisibilityInput {
  attachments: number;
  maintenancePlans: number;
  maintenanceLogs: number;
  loans: number;
  links: number;
  childItems: number;
  hasContainer: boolean;
  history: number;
  canWrite: boolean;
  activeTab: string;
}

export function visibleItemTabs(input: ItemTabVisibilityInput): ItemDetailTab[] {
  const tabs: ItemDetailTab[] = ["overview"];
  if (input.attachments > 0 || input.canWrite || input.activeTab === "files") {
    tabs.push("files");
  }
  if (
    input.maintenancePlans > 0 ||
    input.maintenanceLogs > 0 ||
    input.activeTab === "maintenance"
  ) {
    tabs.push("maintenance");
  }
  if (input.loans > 0 || input.activeTab === "loans") {
    tabs.push("loans");
  }
  if (
    input.links > 0 ||
    input.childItems > 0 ||
    input.hasContainer ||
    input.canWrite ||
    input.activeTab === "related"
  ) {
    tabs.push("related");
  }
  if (input.history > 0 || input.activeTab === "history") {
    tabs.push("history");
  }
  return tabs;
}

export type ProjectDetailTab = "overview" | "tasks" | "expenses" | "files" | "history";

export interface ProjectTabVisibilityInput {
  tasks: number;
  expenses: number;
  attachments: number;
  history: number;
  canWrite: boolean;
  activeTab: string;
}

export function visibleProjectTabs(input: ProjectTabVisibilityInput): ProjectDetailTab[] {
  const tabs: ProjectDetailTab[] = ["overview"];
  if (input.tasks > 0 || input.canWrite || input.activeTab === "tasks") {
    tabs.push("tasks");
  }
  if (input.expenses > 0 || input.canWrite || input.activeTab === "expenses") {
    tabs.push("expenses");
  }
  if (input.attachments > 0 || input.canWrite || input.activeTab === "files") {
    tabs.push("files");
  }
  if (input.history > 0 || input.activeTab === "history") {
    tabs.push("history");
  }
  return tabs;
}

/** Board columns with no tasks are hidden so the board does not scroll sideways into empty space. */
export function populatedTaskStatuses<T extends { status: string }>(
  tasks: readonly T[],
): TaskStatus[] {
  const present = new Set(tasks.map((task) => task.status));
  return TASK_STATUSES.filter((status) => present.has(status));
}
