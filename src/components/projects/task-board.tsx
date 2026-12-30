"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, LayoutGrid, List, ListTodo, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  formatDate,
  formatMoney,
} from "@/lib/items";
import {
  TASK_STATUS_OPTIONS,
  TASK_STATUSES,
  groupTasksByStatus,
  taskStatusBadgeVariant,
  taskStatusLabel,
  type ProjectTaskRow,
  type TaskStatus,
} from "@/lib/projects";
import { TaskActions, TaskList, isTaskOverdue } from "./task-list";

export interface TaskAssigneeOption {
  id: string;
  name: string;
  email: string;
}

interface TaskBoardProps {
  projectId: string;
  currency: string;
  tasks: ProjectTaskRow[];
  assignees: TaskAssigneeOption[];
  canWrite: boolean;
}

const COLUMN_COPY: Record<TaskStatus, string> = {
  todo: "Not started yet",
  in_progress: "Being worked on",
  blocked: "Waiting on something",
  done: "Checked off",
};

const NONE_VALUE = "__none__";

interface ApiErrorBody {
  error?: { message?: string };
}

async function responseMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as ApiErrorBody;
    return body.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

interface TaskFormPayload {
  title: string;
  description: string | null;
  status: string;
  assigneeId: string | null;
  dueDate: string | null;
  estimatedCostCents: number | null;
}

function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return String(cents / 100);
}

function inputToCents(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return Math.round(numeric * 100);
}

function TaskFormBody({
  projectId,
  currency,
  task,
  assignees,
  onSaved,
  onCancel,
}: {
  projectId: string;
  currency: string;
  task: ProjectTaskRow | null;
  assignees: TaskAssigneeOption[];
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [status, setStatus] = useState(task?.status ?? "todo");
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId ?? NONE_VALUE);
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [estimatedCost, setEstimatedCost] = useState(centsToInput(task?.estimatedCostCents));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const statusItems = TASK_STATUS_OPTIONS.map((option) => ({ ...option }));
  const assigneeItems = [
    { value: NONE_VALUE, label: "Unassigned" },
    ...assignees.map((assignee) => ({ value: assignee.id, label: assignee.name })),
  ];

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!title.trim()) {
      setError("Give this task a name.");
      return;
    }
    const payload: TaskFormPayload = {
      title: title.trim(),
      description: description.trim() ? description.trim() : null,
      status,
      assigneeId: assigneeId === NONE_VALUE ? null : assigneeId,
      dueDate: dueDate || null,
      estimatedCostCents: inputToCents(estimatedCost),
    };
    setPending(true);
    try {
      const response = await fetch(
        task ? `/api/v1/tasks/${task.id}` : `/api/v1/projects/${projectId}/tasks`,
        {
          method: task ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        setError(await responseMessage(response, "That didn't save. Try again."));
        return;
      }
      onSaved(task ? "Task updated" : "Task added");
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      {error ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="task-title">Task</Label>
        <Input
          id="task-title"
          value={title}
          maxLength={200}
          placeholder="Sand and paint the front gate"
          onChange={(event) => setTitle(event.target.value)}
          required
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="task-description">Details</Label>
        <Textarea
          id="task-description"
          value={description}
          rows={3}
          placeholder="Optional — what exactly needs doing?"
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="task-status">Status</Label>
          <Select
            items={statusItems}
            value={status}
            onValueChange={(value) => {
              if (typeof value === "string") setStatus(value);
            }}
          >
            <SelectTrigger id="task-status" className="h-9 w-full">
              <SelectValue>{taskStatusLabel(status)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {statusItems.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-assignee">Who&apos;s on it</Label>
          <Select
            items={assigneeItems}
            value={assigneeId}
            onValueChange={(value) => {
              if (typeof value === "string") setAssigneeId(value);
            }}
          >
            <SelectTrigger id="task-assignee" className="h-9 w-full">
              <SelectValue>
                {assigneeItems.find((item) => item.value === assigneeId)?.label ?? "Unassigned"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {assigneeItems.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-due">Due date</Label>
          <Input
            id="task-due"
            type="date"
            value={dueDate}
            className="h-9"
            onChange={(event) => setDueDate(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-cost">Estimated cost ({currency})</Label>
          <Input
            id="task-cost"
            inputMode="decimal"
            value={estimatedCost}
            placeholder="Optional"
            className="h-9"
            onChange={(event) => setEstimatedCost(event.target.value)}
          />
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" className="h-9 px-3" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : task ? "Save changes" : "Add task"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function TaskBoard({
  projectId,
  currency,
  tasks,
  assignees,
  canWrite,
}: TaskBoardProps) {
  const router = useRouter();
  const [view, setView] = useState<"board" | "list">("board");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectTaskRow | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ProjectTaskRow | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const groups = groupTasksByStatus(tasks);
  const doneCount = groups.done.length;

  function openCreate() {
    setEditing(null);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function openEdit(task: ProjectTaskRow) {
    setEditing(task);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  async function changeStatus(task: ProjectTaskRow, status: string) {
    setError("");
    setNotice("");
    setPending(true);
    try {
      const response = await fetch(`/api/v1/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) {
        setError(await responseMessage(response, "That didn't save. Try again."));
        return;
      }
      setNotice(`Moved to ${taskStatusLabel(status)}`);
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function confirmArchive() {
    if (!archiveTarget) return;
    setError("");
    setNotice("");
    setPending(true);
    try {
      const response = await fetch(`/api/v1/tasks/${archiveTarget.id}`, { method: "DELETE" });
      if (!response.ok) {
        setError(await responseMessage(response, "That didn't archive. Try again."));
        return;
      }
      setArchiveTarget(null);
      setNotice("Task archived");
      router.refresh();
    } catch {
      setError("That didn't archive. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm text-muted-foreground">
            {tasks.length === 0
              ? "No tasks yet"
              : `${tasks.length === 1 ? "1 task" : `${tasks.length} tasks`} · ${doneCount} done`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-[0.625rem] bg-muted/60 p-1">
            <button
              type="button"
              aria-label="Board view"
              aria-pressed={view === "board"}
              className={`inline-flex h-7 items-center gap-1.5 rounded-[0.5rem] px-2 text-xs font-medium transition-colors ${
                view === "board"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => setView("board")}
            >
              <LayoutGrid className="size-4" aria-hidden />
              Board
            </button>
            <button
              type="button"
              aria-label="List view"
              aria-pressed={view === "list"}
              className={`inline-flex h-7 items-center gap-1.5 rounded-[0.5rem] px-2 text-xs font-medium transition-colors ${
                view === "list"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => setView("list")}
            >
              <List className="size-4" aria-hidden />
              List
            </button>
          </div>
          {canWrite ? (
            <Button type="button" className="h-9 gap-1.5 px-3.5" onClick={openCreate}>
              <Plus className="size-4" aria-hidden />
              Add task
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
          {notice}
        </p>
      ) : null}

      {tasks.length === 0 ? (
        <section className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <ListTodo className="size-5" strokeWidth={1.5} aria-hidden />
          </div>
          <h2 className="mt-4 font-heading text-xl font-semibold text-foreground">
            No tasks yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Break the project into a few steps you can check off, one at a time.
          </p>
          {canWrite ? (
            <Button type="button" className="mt-6 h-9 gap-1.5 px-4" onClick={openCreate}>
              <Plus className="size-4" aria-hidden />
              Add the first task
            </Button>
          ) : null}
        </section>
      ) : view === "list" ? (
        <TaskList
          tasks={tasks}
          currency={currency}
          canWrite={canWrite}
          onEdit={openEdit}
          onArchive={(task) => {
            setError("");
            setArchiveTarget(task);
          }}
          onChangeStatus={(task, status) => void changeStatus(task, status)}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {TASK_STATUSES.map((status) => {
            const columnTasks = groups[status];
            return (
              <section
                key={status}
                className="flex min-h-[180px] flex-col gap-3 rounded-[1rem] bg-card/70 p-3 ring-1 ring-foreground/10"
                aria-label={taskStatusLabel(status)}
              >
                <header className="flex items-center justify-between gap-2 px-1 pt-1">
                  <Badge variant={taskStatusBadgeVariant(status)}>
                    {taskStatusLabel(status)}
                  </Badge>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {columnTasks.length}
                  </span>
                </header>
                <p className="px-1 text-xs leading-5 text-muted-foreground">
                  {COLUMN_COPY[status]}
                </p>
                <div className="flex flex-col gap-2.5">
                  {columnTasks.length === 0 ? (
                    <p className="rounded-[0.75rem] border border-dashed border-border/70 px-3 py-4 text-center text-xs text-muted-foreground">
                      Nothing here
                    </p>
                  ) : (
                    columnTasks.map((task) => {
                      const overdue = isTaskOverdue(task);
                      return (
                        <article
                          key={task.id}
                          className="rounded-[0.75rem] bg-card p-3.5 ring-1 ring-foreground/10 shadow-[0_1px_2px_-1px_oklch(0.26_0.025_55/0.08)]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-medium leading-snug text-foreground">
                              {task.title}
                            </h3>
                            <TaskActions
                              task={task}
                              canWrite={canWrite}
                              onEdit={openEdit}
                              onArchive={(target) => {
                                setError("");
                                setArchiveTarget(target);
                              }}
                              onChangeStatus={(target, next) => void changeStatus(target, next)}
                            />
                          </div>
                          {task.description ? (
                            <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                              {task.description}
                            </p>
                          ) : null}
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span>{task.assigneeName ?? "Unassigned"}</span>
                            {task.dueDate ? (
                              <span className="inline-flex items-center gap-1">
                                · {formatDate(task.dueDate)}
                                {overdue ? (
                                  <Badge variant="destructive" className="h-4 px-1.5 text-[10px]">
                                    Overdue
                                  </Badge>
                                ) : null}
                              </span>
                            ) : null}
                            {task.estimatedCostCents !== null ? (
                              <span className="tabular-nums">
                                · {formatMoney(task.estimatedCostCents, currency)}
                              </span>
                            ) : null}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Dialog
        open={formOpen}
        onOpenChange={(next) => {
          if (!next) setFormOpen(false);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit task" : "Add a task"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Adjust the details for this step."
                : "One step towards finishing the project — small is fine."}
            </DialogDescription>
          </DialogHeader>
          <TaskFormBody
            key={`${editing?.id ?? "new"}-${formOpen ? "open" : "closed"}`}
            projectId={projectId}
            currency={currency}
            task={editing}
            assignees={assignees}
            onSaved={(message) => {
              setFormOpen(false);
              setEditing(null);
              setNotice(message);
              router.refresh();
            }}
            onCancel={() => {
              setFormOpen(false);
              setEditing(null);
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={archiveTarget !== null} onOpenChange={(next) => !next && setArchiveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive {archiveTarget?.title}?</DialogTitle>
            <DialogDescription>
              It leaves the board but stays saved. You can bring it back later if you change your
              mind.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setArchiveTarget(null)}
            >
              Keep task
            </Button>
            <Button
              type="button"
              className="h-9 gap-1.5 px-4"
              disabled={pending}
              onClick={() => void confirmArchive()}
            >
              <Archive className="size-4" aria-hidden />
              {pending ? "Archiving..." : "Archive task"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
