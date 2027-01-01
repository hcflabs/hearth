import type { BadgeTone } from "./items";

export type ProjectStatus = "planned" | "active" | "on_hold" | "completed" | "cancelled";
export type ProjectPriority = "low" | "medium" | "high" | "urgent";
export type TaskStatus = "todo" | "in_progress" | "blocked" | "done";
export type BudgetTone = "ok" | "warning" | "over";

export const PROJECT_STATUS_OPTIONS: { value: ProjectStatus; label: string }[] = [
  { value: "planned", label: "Planned" },
  { value: "active", label: "Active" },
  { value: "on_hold", label: "On hold" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

export const PROJECT_PRIORITY_OPTIONS: { value: ProjectPriority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

export const TASK_STATUS_OPTIONS: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "blocked", label: "Blocked" },
  { value: "done", label: "Done" },
];

export const TASK_STATUSES: readonly TaskStatus[] = ["todo", "in_progress", "blocked", "done"];

export function projectStatusLabel(status: string | null | undefined): string {
  return PROJECT_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? "Planned";
}

export function projectStatusBadgeVariant(status: string | null | undefined): BadgeTone {
  switch (status) {
    case "active":
      return "success";
    case "completed":
      return "info";
    case "on_hold":
      return "warning";
    case "cancelled":
      return "outline";
    default:
      return "secondary";
  }
}

export function projectPriorityLabel(priority: string | null | undefined): string {
  return PROJECT_PRIORITY_OPTIONS.find((option) => option.value === priority)?.label ?? "Medium";
}

export function projectPriorityBadgeVariant(priority: string | null | undefined): BadgeTone {
  switch (priority) {
    case "urgent":
      return "destructive";
    case "high":
      return "warning";
    case "low":
      return "secondary";
    default:
      return "info";
  }
}

export function taskStatusLabel(status: string | null | undefined): string {
  return TASK_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? "To do";
}

export function taskStatusBadgeVariant(status: string | null | undefined): BadgeTone {
  switch (status) {
    case "in_progress":
      return "info";
    case "blocked":
      return "warning";
    case "done":
      return "success";
    default:
      return "secondary";
  }
}

/**
 * Budget progress for calm, honest display. Tone moves to "warning" at 80% and
 * "over" only once spending passes the budget.
 */
export function budgetState(
  budgetCents: number,
  actualCents: number,
): { percent: number; tone: BudgetTone } {
  const percent =
    budgetCents > 0
      ? Math.round((actualCents / budgetCents) * 10000) / 100
      : actualCents > 0
        ? 100
        : 0;
  const tone: BudgetTone =
    actualCents > budgetCents ? "over" : percent >= 80 ? "warning" : "ok";
  return { percent, tone };
}

export function budgetToneLabel(tone: BudgetTone): string {
  switch (tone) {
    case "over":
      return "Over budget";
    case "warning":
      return "Getting close";
    default:
      return "Within budget";
  }
}

export function budgetToneBadgeVariant(tone: BudgetTone): BadgeTone {
  switch (tone) {
    case "over":
      return "destructive";
    case "warning":
      return "warning";
    default:
      return "success";
  }
}

/** Warm sage / honey / brick bar colors for budget progress. */
export function budgetToneBarClass(tone: BudgetTone): string {
  switch (tone) {
    case "over":
      return "bg-chart-1";
    case "warning":
      return "bg-chart-2";
    default:
      return "bg-chart-3";
  }
}

export interface TaskStatusGroupable {
  status: string;
}

/** Splits tasks into the four board columns, always keeping every status key. */
export function groupTasksByStatus<T extends TaskStatusGroupable>(
  tasks: readonly T[],
): Record<TaskStatus, T[]> {
  const groups: Record<TaskStatus, T[]> = {
    todo: [],
    in_progress: [],
    blocked: [],
    done: [],
  };
  for (const task of tasks) {
    if ((TASK_STATUSES as readonly string[]).includes(task.status)) {
      groups[task.status as TaskStatus].push(task);
    }
  }
  return groups;
}

export interface ProjectListRow {
  id: string;
  propertyId: string;
  propertyName: string | null;
  propertySlug: string | null;
  currency: string | null;
  roomNames: string[];
  name: string;
  description: string | null;
  status: string;
  priority: string;
  budgetCents: number | null;
  actualCents: number;
  startDate: string | null;
  targetDate: string | null;
  tags: string[];
  updatedAt: string;
}

export interface ProjectTaskRow {
  id: string;
  title: string;
  description: string | null;
  status: string;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  estimatedCostCents: number | null;
  sortOrder: number;
}

export interface ProjectExpenseRow {
  id: string;
  description: string;
  amountCents: number;
  incurredOn: string;
  category: string | null;
  taskId: string | null;
  taskTitle: string | null;
  attachmentId: string | null;
}
