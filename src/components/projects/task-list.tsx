"use client";

import { Archive, MoreHorizontal, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate, formatMoney } from "@/lib/items";
import {
  TASK_STATUS_OPTIONS,
  taskStatusBadgeVariant,
  taskStatusLabel,
  type ProjectTaskRow,
} from "@/lib/projects";

export function isTaskOverdue(task: ProjectTaskRow, today: Date = new Date()): boolean {
  if (!task.dueDate || task.status === "done") return false;
  const due = new Date(`${task.dueDate}T00:00:00`).getTime();
  if (Number.isNaN(due)) return false;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return due < start;
}

interface TaskListProps {
  tasks: ProjectTaskRow[];
  currency: string;
  canWrite: boolean;
  onEdit: (task: ProjectTaskRow) => void;
  onArchive: (task: ProjectTaskRow) => void;
  onChangeStatus: (task: ProjectTaskRow, status: string) => void;
}

export function TaskActions({
  task,
  canWrite,
  onEdit,
  onArchive,
  onChangeStatus,
}: {
  task: ProjectTaskRow;
  canWrite: boolean;
  onEdit: (task: ProjectTaskRow) => void;
  onArchive: (task: ProjectTaskRow) => void;
  onChangeStatus: (task: ProjectTaskRow, status: string) => void;
}) {
  if (!canWrite) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="inline-flex size-8 items-center justify-center rounded-[0.625rem] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        aria-label={`Actions for ${task.title}`}
      >
        <MoreHorizontal className="size-4" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Move to</DropdownMenuLabel>
          {TASK_STATUS_OPTIONS.filter((option) => option.value !== task.status).map((option) => (
            <DropdownMenuItem
              key={option.value}
              onClick={() => onChangeStatus(task, option.value)}
            >
              {option.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onEdit(task)}>
          <Pencil className="size-4" aria-hidden />
          Edit task
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={() => onArchive(task)}>
          <Archive className="size-4" aria-hidden />
          Archive task
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TaskList({
  tasks,
  currency,
  canWrite,
  onEdit,
  onArchive,
  onChangeStatus,
}: TaskListProps) {
  return (
    <div className="overflow-x-auto rounded-[1rem] ring-1 ring-foreground/10">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="h-11 px-3">Task</TableHead>
            <TableHead className="h-11 px-3">Status</TableHead>
            <TableHead className="h-11 px-3">Who</TableHead>
            <TableHead className="h-11 px-3">Due</TableHead>
            <TableHead className="h-11 px-3">Estimated</TableHead>
            <TableHead className="h-11 px-3">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tasks.map((task) => {
            const overdue = isTaskOverdue(task);
            return (
              <TableRow key={task.id}>
                <TableCell className="max-w-[340px] px-3 py-3">
                  <p className="font-medium text-foreground">{task.title}</p>
                  {task.description ? (
                    <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
                      {task.description}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="px-3 py-3">
                  <Badge variant={taskStatusBadgeVariant(task.status)}>
                    {taskStatusLabel(task.status)}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap px-3 py-3 text-sm text-muted-foreground">
                  {task.assigneeName ?? "Unassigned"}
                </TableCell>
                <TableCell className="whitespace-nowrap px-3 py-3 text-sm">
                  <span className="inline-flex items-center gap-2">
                    <span className={overdue ? "text-foreground" : "text-muted-foreground"}>
                      {formatDate(task.dueDate)}
                    </span>
                    {overdue ? <Badge variant="destructive">Overdue</Badge> : null}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap px-3 py-3 text-sm tabular-nums text-muted-foreground">
                  {formatMoney(task.estimatedCostCents, currency)}
                </TableCell>
                <TableCell className="px-3 py-3 text-right">
                  <TaskActions
                    task={task}
                    canWrite={canWrite}
                    onEdit={onEdit}
                    onArchive={onArchive}
                    onChangeStatus={onChangeStatus}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
