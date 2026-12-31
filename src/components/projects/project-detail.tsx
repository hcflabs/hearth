"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, Clock, FolderKanban, Pencil } from "lucide-react";
import { AttachmentGallery } from "@/components/attachments/attachment-gallery";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AttachmentView } from "@/lib/attachments";
import { formatDate } from "@/lib/items";
import { formatUtcDateTime } from "@/lib/date-format";
import { hasValue, visibleProjectTabs } from "@/lib/detail-display";
import {
  projectPriorityBadgeVariant,
  projectPriorityLabel,
  projectStatusBadgeVariant,
  projectStatusLabel,
  type ProjectExpenseRow,
  type ProjectTaskRow,
} from "@/lib/projects";
import { ExpenseTable } from "./expense-table";
import { ProjectForm } from "./project-form";
import { ProjectSummaryCards } from "./project-summary-cards";
import { TaskBoard, type TaskAssigneeOption } from "./task-board";

export interface ProjectDetailAuditEvent {
  id: string;
  action: string;
  actorName: string | null;
  createdAt: string;
}

export interface ProjectDetailData {
  id: string;
  propertyId: string;
  name: string;
  description: string | null;
  status: string;
  priority: string;
  budgetCents: number | null;
  actualCents: number;
  remainingCents: number;
  startDate: string | null;
  targetDate: string | null;
  completedAt: string | null;
  tags: string[];
  externalId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ProjectDetailProps {
  propertyId: string;
  propertySlug: string;
  currency: string;
  project: ProjectDetailData;
  tasks: ProjectTaskRow[];
  expenses: ProjectExpenseRow[];
  attachments: AttachmentView[];
  history: ProjectDetailAuditEvent[];
  assignees: TaskAssigneeOption[];
  canWrite: boolean;
}

const ACTION_LABELS: Record<string, string> = {
  "project.create": "Project created",
  "project.update": "Project updated",
  "project.archive": "Project archived",
  "task.create": "Task added",
  "task.update": "Task updated",
  "task.archive": "Task archived",
  "project_expense.create": "Expense added",
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, " ");
}

function formatTimestamp(value: string | null | undefined): string {
  return formatUtcDateTime(value);
}

export function ProjectDetail({
  propertyId,
  propertySlug,
  currency,
  project,
  tasks,
  expenses,
  attachments,
  history,
  assignees,
  canWrite,
}: ProjectDetailProps) {
  const router = useRouter();
  const [tab, setTab] = useState("overview");
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const expenseTaskOptions = tasks.map((task) => ({ id: task.id, title: task.title }));
  const receiptOptions = attachments.map((attachment) => ({
    id: attachment.id,
    filename: attachment.filename,
    kind: attachment.kind,
  }));

  const hasAbout =
    hasValue(project.description) ||
    hasValue(project.startDate) ||
    hasValue(project.targetDate) ||
    hasValue(project.completedAt) ||
    project.tags.length > 0 ||
    hasValue(project.externalId);
  const tabs = visibleProjectTabs({
    tasks: tasks.length,
    expenses: expenses.length,
    attachments: attachments.length,
    history: history.length,
    canWrite,
    activeTab: tab,
  });

  async function confirmArchive() {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/projects/${project.id}`, { method: "DELETE" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't archive. Try again.");
        return;
      }
      setArchiveOpen(false);
      router.push(`/p/${propertySlug}/projects`);
      router.refresh();
    } catch {
      setError("That didn't archive. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
      <div className="mb-4">
        <Link
          href={`/p/${propertySlug}/projects`}
          className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          ← Back to projects
        </Link>
      </div>

      <header className="flex flex-col gap-4 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex size-16 shrink-0 items-center justify-center rounded-[1rem] bg-gradient-to-br from-accent/70 via-muted/60 to-secondary/60">
            <FolderKanban className="size-7 text-muted-foreground/60" strokeWidth={1.5} aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
              Project
            </p>
            <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight text-foreground">
              {project.name}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge variant={projectStatusBadgeVariant(project.status)}>
                {projectStatusLabel(project.status)}
              </Badge>
              <Badge variant={projectPriorityBadgeVariant(project.priority)}>
                {projectPriorityLabel(project.priority)}
              </Badge>
            </div>
          </div>
        </div>

        {canWrite ? (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <Button
              type="button"
              className="h-9 gap-1.5 px-3.5"
              onClick={() => {
                setError("");
                setNotice("");
                setEditOpen(true);
              }}
            >
              <Pencil className="size-4" aria-hidden />
              Edit project
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-1.5 px-3 text-destructive hover:text-destructive"
              onClick={() => {
                setError("");
                setNotice("");
                setArchiveOpen(true);
              }}
            >
              <Archive className="size-4" aria-hidden />
              Archive
            </Button>
          </div>
        ) : null}
      </header>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-4 rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
          {notice}
        </p>
      ) : null}

      <div className="mt-6">
        <Tabs value={tab} onValueChange={setTab} className="gap-5">
          <TabsList
            variant="line"
            className="justify-start gap-5 overflow-x-auto border-b border-border p-0"
          >
            <TabsTrigger value="overview">Overview</TabsTrigger>
            {tabs.includes("tasks") ? <TabsTrigger value="tasks">Tasks</TabsTrigger> : null}
            {tabs.includes("expenses") ? (
              <TabsTrigger value="expenses">Expenses</TabsTrigger>
            ) : null}
            {tabs.includes("files") ? <TabsTrigger value="files">Files</TabsTrigger> : null}
            {tabs.includes("history") ? (
              <TabsTrigger value="history">History</TabsTrigger>
            ) : null}
          </TabsList>

          <TabsContent value="overview" className="space-y-4">
            <ProjectSummaryCards
              budgetCents={project.budgetCents}
              actualCents={project.actualCents}
              remainingCents={project.remainingCents}
              currency={currency}
            />

            {hasAbout ? (
              <DetailGroup title="About this project">
                {hasValue(project.description) ? (
                  <DetailField label="Description" value={project.description} wide />
                ) : null}
                {hasValue(project.startDate) ? (
                  <DetailField label="Start date" value={formatDate(project.startDate)} />
                ) : null}
                {hasValue(project.targetDate) ? (
                  <DetailField label="Target date" value={formatDate(project.targetDate)} />
                ) : null}
                {hasValue(project.completedAt) ? (
                  <DetailField label="Completed on" value={formatTimestamp(project.completedAt)} />
                ) : null}
                {project.tags.length > 0 ? (
                  <DetailField label="Tags" value={project.tags.join(", ")} wide />
                ) : null}
                {hasValue(project.externalId) ? (
                  <DetailField label="External ID" value={project.externalId} />
                ) : null}
              </DetailGroup>
            ) : null}
          </TabsContent>

          <TabsContent value="tasks">
            <TaskBoard
              projectId={project.id}
              currency={currency}
              tasks={tasks}
              assignees={assignees}
              canWrite={canWrite}
            />
          </TabsContent>

          <TabsContent value="expenses">
            <ExpenseTable
              projectId={project.id}
              currency={currency}
              expenses={expenses}
              tasks={expenseTaskOptions}
              attachments={receiptOptions}
              canWrite={canWrite}
            />
          </TabsContent>

          <TabsContent value="files">
            <AttachmentGallery
              propertyId={propertyId}
              entityType="project"
              entityId={project.id}
              initialAttachments={attachments}
              canWrite={canWrite}
            />
          </TabsContent>

          <TabsContent value="history">
            {history.length === 0 ? (
              <section className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
                <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
                  <Clock className="size-5" strokeWidth={1.5} aria-hidden />
                </div>
                <h2 className="mt-4 font-heading text-xl font-semibold text-foreground">
                  No history yet
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                  Changes to this project, its tasks, and its expenses will be recorded here.
                </p>
              </section>
            ) : (
              <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
                <h2 className="font-heading text-lg font-semibold text-foreground">History</h2>
                <ul className="mt-4 divide-y divide-border/70">
                  {history.map((event) => (
                    <li
                      key={event.id}
                      className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <span className="text-sm text-foreground">{actionLabel(event.action)}</span>
                      <span className="text-xs text-muted-foreground">
                        {event.actorName ?? "Someone"} · {formatTimestamp(event.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </TabsContent>
        </Tabs>
      </div>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit {project.name}</DialogTitle>
            <DialogDescription>
              Update the plan, budget, or timing. Changes are recorded in the history.
            </DialogDescription>
          </DialogHeader>
          <ProjectForm
            key={editOpen ? "open" : "closed"}
            mode="edit"
            propertyId={propertyId}
            propertySlug={propertySlug}
            currency={currency}
            project={{
              id: project.id,
              name: project.name,
              description: project.description,
              status: project.status,
              priority: project.priority,
              budgetCents: project.budgetCents,
              startDate: project.startDate,
              targetDate: project.targetDate,
              tags: project.tags,
            }}
            onSaved={() => {
              setEditOpen(false);
              setNotice("Changes saved");
            }}
            onCancel={() => setEditOpen(false)}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive {project.name}?</DialogTitle>
            <DialogDescription>
              It leaves your projects list but stays saved. You can bring it back later if you
              change your mind.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setArchiveOpen(false)}
            >
              Keep project
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={pending}
              onClick={() => void confirmArchive()}
            >
              {pending ? "Archiving..." : "Archive project"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DetailGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[1rem] bg-card p-4 ring-1 ring-foreground/10">
      <h2 className="font-heading text-base font-semibold text-foreground">{title}</h2>
      <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">{children}</dl>
    </section>
  );
}

function DetailField({
  label,
  value,
  wide = false,
}: {
  label: string;
  value: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 text-sm leading-6 break-words text-foreground">{value}</dd>
    </div>
  );
}
