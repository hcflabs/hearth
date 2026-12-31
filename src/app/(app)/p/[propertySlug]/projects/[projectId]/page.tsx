import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ProjectDetail,
  type ProjectDetailAuditEvent,
  type ProjectDetailData,
} from "@/components/projects/project-detail";
import type { TaskAssigneeOption } from "@/components/projects/task-board";
import { getSessionActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { propertyMembers } from "@/server/db/schema/properties";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { getPropertyBySlug } from "@/server/services/properties";
import { getEffectiveRole } from "@/server/services/authorization";
import { listAttachments } from "@/server/services/inventory/attachments";
import {
  getProject,
  listExpenses,
  listTasks,
} from "@/server/services/projects";
import type { AttachmentView } from "@/lib/attachments";
import type { ProjectExpenseRow, ProjectTaskRow } from "@/lib/projects";
import { DEMO_PROJECT_IDS } from "@/demo/constants";

export const metadata = {
  title: `Project · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string; projectId: string }>;
}

function demoProjectParams({ params }: { params: { propertySlug: string } }) {
  return (DEMO_PROJECT_IDS[params.propertySlug] ?? []).map((projectId) => ({ projectId }));
}

export const generateStaticParams =
  process.env.STATIC_EXPORT === "1" ? demoProjectParams : undefined;

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-6 h-36 w-full rounded-[1rem]" />
      <Skeleton className="mt-6 h-72 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug, projectId } = await params;
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch {
    notFound();
  }

  let project;
  try {
    project = await getProject(actor, projectId);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
    throw error;
  }
  if (project.propertyId !== property.id) notFound();

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  const [taskRows, expenseRows, attachmentRows, memberRows, adminRows] = await Promise.all([
    listTasks(actor, project.id),
    listExpenses(actor, project.id),
    listAttachments(actor, {
      propertyId: property.id,
      entityType: "project",
      entityId: project.id,
    }),
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        banned: user.banned,
      })
      .from(propertyMembers)
      .innerJoin(user, eq(propertyMembers.userId, user.id))
      .where(eq(propertyMembers.propertyId, property.id))
      .orderBy(asc(user.name)),
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        banned: user.banned,
      })
      .from(user)
      .where(eq(user.role, "admin"))
      .orderBy(asc(user.name)),
  ]);

  const assigneeMap = new Map<string, TaskAssigneeOption>();
  for (const row of [...memberRows, ...adminRows]) {
    if (row.banned) continue;
    if (!assigneeMap.has(row.id)) {
      assigneeMap.set(row.id, { id: row.id, name: row.name, email: row.email });
    }
  }
  const assignees = [...assigneeMap.values()];

  const relatedIds = [
    ...taskRows.map((task) => task.id),
    ...expenseRows.map((expense) => expense.id),
  ];
  const historyConditions = [
    and(eq(auditEvents.entityType, "project"), eq(auditEvents.entityId, project.id)),
  ];
  if (relatedIds.length > 0) {
    historyConditions.push(
      and(
        inArray(auditEvents.entityType, ["task", "project_expense"]),
        inArray(auditEvents.entityId, relatedIds),
      ),
    );
  }
  const eventRows = await db
    .select({
      id: auditEvents.id,
      action: auditEvents.action,
      actorId: auditEvents.actorId,
      createdAt: auditEvents.createdAt,
    })
    .from(auditEvents)
    .where(and(eq(auditEvents.propertyId, property.id), or(...historyConditions)))
    .orderBy(desc(auditEvents.createdAt))
    .limit(60);

  const actorIds = [...new Set(eventRows.map((event) => event.actorId))];
  const actorRows =
    actorIds.length > 0
      ? await db
          .select({ id: user.id, name: user.name })
          .from(user)
          .where(inArray(user.id, actorIds))
      : [];
  const actorNames = new Map(actorRows.map((row) => [row.id, row.name]));
  const history: ProjectDetailAuditEvent[] = eventRows.map((event) => ({
    id: event.id,
    action: event.action,
    actorName: actorNames.get(event.actorId) ?? null,
    createdAt: event.createdAt.toISOString(),
  }));

  const attachmentViews: AttachmentView[] = attachmentRows.map((attachment) => ({
    id: attachment.id,
    propertyId: attachment.propertyId,
    entityType: attachment.entityType,
    entityId: attachment.entityId,
    kind: attachment.kind,
    filename: attachment.filename,
    caption: attachment.caption,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    thumbnailStorageKey: attachment.thumbnailStorageKey,
    hasThumbnail: Boolean(attachment.thumbnailStorageKey),
    isPrimary: attachment.isPrimary,
    sortOrder: attachment.sortOrder,
    uploadedBy: attachment.uploadedBy,
    createdAt: attachment.createdAt.toISOString(),
  }));

  const taskViews: ProjectTaskRow[] = taskRows.map((task) => ({
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    assigneeId: task.assigneeId,
    assigneeName: task.assigneeId ? (assigneeMap.get(task.assigneeId)?.name ?? null) : null,
    dueDate: task.dueDate,
    estimatedCostCents: task.estimatedCostCents,
    sortOrder: task.sortOrder,
  }));
  const taskTitles = new Map(taskViews.map((task) => [task.id, task.title]));

  const expenseViews: ProjectExpenseRow[] = expenseRows.map((expense) => ({
    id: expense.id,
    description: expense.description,
    amountCents: expense.amountCents,
    incurredOn: expense.incurredOn,
    category: expense.category,
    taskId: expense.taskId,
    taskTitle: expense.taskId ? (taskTitles.get(expense.taskId) ?? null) : null,
    attachmentId: expense.attachmentId,
  }));

  const detailProject: ProjectDetailData = {
    id: project.id,
    propertyId: project.propertyId,
    name: project.name,
    description: project.description,
    status: project.status,
    priority: project.priority,
    budgetCents: project.budgetCents > 0 ? project.budgetCents : null,
    actualCents: project.actualCents,
    remainingCents: project.remainingCents,
    startDate: project.startDate,
    targetDate: project.targetDate,
    completedAt: project.completedAt ? project.completedAt.toISOString() : null,
    tags: project.tags ?? [],
    externalId: project.externalId,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };

  return (
    <ProjectDetail
      propertyId={property.id}
      propertySlug={property.slug}
      currency={property.currency}
      project={detailProject}
      tasks={taskViews}
      expenses={expenseViews}
      attachments={attachmentViews}
      history={history}
      assignees={assignees}
      canWrite={canWrite}
    />
  );
}

export default function ProjectDetailPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
