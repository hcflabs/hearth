import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { attachments } from "@/server/db/schema/attachments";
import { projectExpenses, projects, tasks } from "@/server/db/schema/projects";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createTokenKey } from "@/server/services/tokens";
import {
  archiveProject,
  archiveTask,
  createExpense,
  createProject,
  createTask,
  getProject,
  getProjectSummary,
  listProjectAssignees,
  resolveTaskAssigneeNames,
  updateProject,
  updateTask,
} from "@/server/services/projects";
import {
  GET as listProjectsRoute,
  POST as createProjectRoute,
} from "@/app/api/v1/properties/[propertyId]/projects/route";
import {
  DELETE as archiveProjectRoute,
  GET as getProjectRoute,
  PATCH as updateProjectRoute,
} from "@/app/api/v1/projects/[projectId]/route";
import {
  GET as listTasksRoute,
  POST as createTaskRoute,
} from "@/app/api/v1/projects/[projectId]/tasks/route";
import {
  DELETE as archiveTaskRoute,
  PATCH as updateTaskRoute,
} from "@/app/api/v1/tasks/[taskId]/route";
import {
  GET as listExpensesRoute,
  POST as createExpenseRoute,
} from "@/app/api/v1/projects/[projectId]/expenses/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t14-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin }, email };
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db
      .update(properties)
      .set({ createdBy: null })
      .where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
}

let admin: TestUser;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;
let attachmentAId: string;
let attachmentBId: string;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Projects A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Projects B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");

  const insertedA = await db
    .insert(attachments)
    .values({
      propertyId: propertyA.id,
      entityType: "project",
      entityId: randomUUID(),
      kind: "receipt",
      filename: "receipt-a.pdf",
      mimeType: "application/pdf",
      sizeBytes: 128,
      storageKey: `test/${randomUUID()}`,
      uploadedBy: editor.id,
    })
    .returning({ id: attachments.id });
  attachmentAId = insertedA[0]!.id;

  const insertedB = await db
    .insert(attachments)
    .values({
      propertyId: propertyB.id,
      entityType: "project",
      entityId: randomUUID(),
      kind: "receipt",
      filename: "receipt-b.pdf",
      mimeType: "application/pdf",
      sizeBytes: 128,
      storageKey: `test/${randomUUID()}`,
      uploadedBy: editor.id,
    })
    .returning({ id: attachments.id });
  attachmentBId = insertedB[0]!.id;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("project budget summaries", () => {
  it("computes budget summary from expenses", async () => {
    const project = await createProject(editor.actor, propertyA.id, {
      name: "Kitchen remodel",
      status: "active",
      priority: "high",
      budgetCents: 1000000,
    });
    await createExpense(editor.actor, project.id, {
      description: "Cabinets",
      amountCents: 250000,
      incurredOn: new Date("2026-02-01"),
    });

    const summary = await getProjectSummary(editor.actor, project.id);
    expect(summary.budgetCents).toBe(1000000);
    expect(summary.actualCents).toBe(250000);
    expect(summary.remainingCents).toBe(750000);
    expect(summary.percentUsed).toBe(25);
    expect(summary.overBudget).toBe(false);

    await createExpense(editor.actor, project.id, {
      description: "Counters",
      amountCents: 900000,
      incurredOn: new Date("2026-02-15"),
    });
    const over = await getProjectSummary(editor.actor, project.id);
    expect(over.actualCents).toBe(1150000);
    expect(over.remainingCents).toBe(-150000);
    expect(over.overBudget).toBe(true);
    expect(over.percentUsed).toBe(115);
  });
});

describe("task assignee access", () => {
  it("requires assignees to have property access", async () => {
    const project = await createProject(editor.actor, propertyA.id, {
      name: "Bathroom refresh",
      status: "planned",
      priority: "medium",
      budgetCents: 300000,
    });

    await expect(
      createTask(editor.actor, project.id, {
        title: "Demo",
        assigneeId: outsider.id,
      }),
    ).rejects.toThrow(ValidationError);

    const task = await createTask(editor.actor, project.id, {
      title: "Demo",
      assigneeId: editor.id,
    });
    expect(task.assigneeId).toBe(editor.id);

    await expect(
      updateTask(editor.actor, task.id, { assigneeId: outsider.id }),
    ).rejects.toThrow(ValidationError);

    const unassigned = await updateTask(editor.actor, task.id, { assigneeId: null });
    expect(unassigned.assigneeId).toBeNull();
  });
});

describe("project detail assignee options", () => {
  it("returns assignee options without emails only to editors and keeps assignment working", async () => {
    const project = await createProject(editor.actor, propertyA.id, {
      name: "Deck repair",
      status: "planned",
      priority: "medium",
    });

    await expect(listProjectAssignees(viewer.actor, project.id)).resolves.toEqual([]);

    const options = await listProjectAssignees(editor.actor, project.id);
    expect(options.map((option) => option.id)).toEqual(
      expect.arrayContaining([editor.id, owner.id, viewer.id]),
    );
    for (const option of options) {
      expect(Object.keys(option).sort()).toEqual(["id", "name"]);
    }
    const serialized = JSON.stringify(options);
    expect(serialized).not.toContain("@hearth.test");
    expect(serialized).not.toContain("email");

    const viewerNames = await resolveTaskAssigneeNames(viewer.actor, project.id, [editor.id]);
    expect(viewerNames.get(editor.id)).toBe("Test editor");
    expect([...viewerNames.keys()]).toEqual([editor.id]);
    expect(JSON.stringify([...viewerNames])).not.toContain("@hearth.test");

    const task = await createTask(editor.actor, project.id, {
      title: "Assign the deck crew",
      assigneeId: editor.id,
    });
    expect(task.assigneeId).toBe(editor.id);
    await expect(listProjectAssignees(outsider.actor, project.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe("project authorization and isolation", () => {
  it("blocks viewers from mutations and isolates cross-property projects", async () => {
    await expect(
      createProject(viewer.actor, propertyA.id, {
        name: "Viewer project",
        status: "planned",
        priority: "low",
      }),
    ).rejects.toThrow(ForbiddenError);

    const project = await createProject(editor.actor, propertyA.id, {
      name: "Roof repair",
      status: "active",
      priority: "urgent",
      budgetCents: 500000,
    });

    await addMember(admin.actor, propertyB.id, editor.id, "editor");
    const projectB = await createProject(editor.actor, propertyB.id, {
      name: "Cabin dock",
      status: "planned",
      priority: "low",
    });

    await expect(getProject(editor.actor, projectB.id)).resolves.toMatchObject({
      propertyId: propertyB.id,
    });
    await expect(getProject(outsider.actor, project.id)).rejects.toThrow(NotFoundError);
    await expect(getProject(viewer.actor, project.id)).resolves.toMatchObject({
      id: project.id,
      propertyId: propertyA.id,
    });
    await expect(
      updateProject(viewer.actor, project.id, { name: "Nope" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(archiveProject(viewer.actor, project.id)).rejects.toThrow(ForbiddenError);

    const otherProject = await createProject(editor.actor, propertyB.id, {
      name: "Other work",
      status: "planned",
      priority: "medium",
    });
    const otherTask = await createTask(editor.actor, otherProject.id, {
      title: "Other task",
    });
    await expect(archiveTask(viewer.actor, otherTask.id)).rejects.toThrow(NotFoundError);

    const archived = await archiveProject(editor.actor, project.id);
    expect(archived.archivedAt).not.toBeNull();
    await expect(getProject(editor.actor, project.id)).rejects.toThrow(NotFoundError);
  });

  it("validates enums and audits mutations", async () => {
    await expect(
      createProject(editor.actor, propertyA.id, {
        name: "Bad status",
        status: "bogus" as never,
        priority: "high",
      }),
    ).rejects.toThrow(ValidationError);

    const project = await createProject(editor.actor, propertyA.id, {
      name: "Paint exterior",
      status: "active",
      priority: "high",
      budgetCents: 200000,
    });
    const updated = await updateProject(editor.actor, project.id, {
      status: "completed",
    });
    expect(updated.status).toBe("completed");
    expect(updated.completedAt).not.toBeNull();

    const audits = await db
      .select({ action: auditEvents.action, entityType: auditEvents.entityType })
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, propertyA.id));
    expect(audits.some((event) => event.action === "project.create")).toBe(true);
    expect(audits.some((event) => event.action === "project.update")).toBe(true);
  });
});

describe("project expenses", () => {
  it("scopes attachments and tasks to the project property", async () => {
    const project = await createProject(editor.actor, propertyA.id, {
      name: "Deck rebuild",
      status: "active",
      priority: "high",
      budgetCents: 400000,
    });
    const otherProject = await createProject(editor.actor, propertyA.id, {
      name: "Fence",
      status: "planned",
      priority: "low",
    });
    const otherTask = await createTask(editor.actor, otherProject.id, {
      title: "Measure",
    });

    await expect(
      createExpense(editor.actor, project.id, {
        description: "Wrong receipt",
        amountCents: 1000,
        incurredOn: new Date("2026-02-01"),
        attachmentId: attachmentBId,
      }),
    ).rejects.toThrow(NotFoundError);

    await expect(
      createExpense(editor.actor, project.id, {
        description: "Wrong task",
        amountCents: 1000,
        incurredOn: new Date("2026-02-01"),
        taskId: otherTask.id,
      }),
    ).rejects.toThrow(NotFoundError);

    const expense = await createExpense(editor.actor, project.id, {
      description: "Lumber",
      amountCents: 50000,
      incurredOn: new Date("2026-02-02"),
      category: "materials",
      attachmentId: attachmentAId,
    });
    expect(expense.projectId).toBe(project.id);
    expect(expense.propertyId).toBe(propertyA.id);

    const rows = await db
      .select()
      .from(projectExpenses)
      .where(eq(projectExpenses.projectId, project.id));
    expect(rows.some((row) => row.id === expense.id)).toBe(true);
  });
});

describe("project HTTP routes", () => {
  it("authenticates routes and handles project lifecycle", async () => {
    const writeKey = await createTokenKey(editor.actor, {
      name: "projects-write",
      scopes: ["read", "write"],
      propertyId: propertyA.id,
    });
    const readKey = await createTokenKey(viewer.actor, {
      name: "projects-read",
      scopes: ["read"],
      propertyId: propertyA.id,
    });

    const anonymous = await listProjectsRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/projects`),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(anonymous.status).toBe(401);

    const createResponse = await createProjectRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/projects`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Garage shelving",
          status: "active",
          priority: "medium",
          budgetCents: 150000,
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(createResponse.status).toBe(201);
    const createBody = (await createResponse.json()) as { project: { id: string } };
    const projectId = createBody.project.id;

    const forbiddenCreate = await createProjectRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/projects`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${readKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "No write", status: "planned", priority: "low" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(forbiddenCreate.status).toBe(403);

    const badEnum = await createProjectRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/projects`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Bad", status: "nope", priority: "high" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(badEnum.status).toBe(400);

    const listResponse = await listProjectsRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/projects?status=active`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(listResponse.status).toBe(200);
    const listBody = (await listResponse.json()) as { projects: { id: string }[] };
    expect(listBody.projects.some((project) => project.id === projectId)).toBe(true);

    const taskResponse = await createTaskRoute(
      new Request(`http://localhost/api/v1/projects/${projectId}/tasks`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Install brackets", assigneeId: editor.id }),
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(taskResponse.status).toBe(201);
    const taskBody = (await taskResponse.json()) as { task: { id: string } };

    const patchTask = await updateTaskRoute(
      new Request(`http://localhost/api/v1/tasks/${taskBody.task.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "done" }),
      }),
      { params: Promise.resolve({ taskId: taskBody.task.id }) },
    );
    expect(patchTask.status).toBe(200);
    const patchTaskBody = (await patchTask.json()) as { task: { status: string } };
    expect(patchTaskBody.task.status).toBe("done");

    const tasksResponse = await listTasksRoute(
      new Request(`http://localhost/api/v1/projects/${projectId}/tasks`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(tasksResponse.status).toBe(200);
    const tasksBody = (await tasksResponse.json()) as { tasks: { id: string }[] };
    expect(tasksBody.tasks.some((task) => task.id === taskBody.task.id)).toBe(true);

    const expenseResponse = await createExpenseRoute(
      new Request(`http://localhost/api/v1/projects/${projectId}/expenses`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          description: "Shelving kit",
          amountCents: 25000,
          incurredOn: "2026-03-02",
          attachmentId: attachmentAId,
        }),
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(expenseResponse.status).toBe(201);

    const expensesResponse = await listExpensesRoute(
      new Request(`http://localhost/api/v1/projects/${projectId}/expenses`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(expensesResponse.status).toBe(200);
    const expensesBody = (await expensesResponse.json()) as {
      expenses: { id: string }[];
    };
    expect(expensesBody.expenses).toHaveLength(1);

    const detailResponse = await getProjectRoute(
      new Request(`http://localhost/api/v1/projects/${projectId}`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(detailResponse.status).toBe(200);
    const detailBody = (await detailResponse.json()) as {
      project: { id: string };
      summary: { actualCents: number };
    };
    expect(detailBody.project.id).toBe(projectId);
    expect(detailBody.summary.actualCents).toBe(25000);

    const patchProject = await updateProjectRoute(
      new Request(`http://localhost/api/v1/projects/${projectId}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "on_hold" }),
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(patchProject.status).toBe(200);
    const patchProjectBody = (await patchProject.json()) as {
      project: { status: string };
    };
    expect(patchProjectBody.project.status).toBe("on_hold");

    const deleteTask = await archiveTaskRoute(
      new Request(`http://localhost/api/v1/tasks/${taskBody.task.id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${writeKey.token}` },
      }),
      { params: Promise.resolve({ taskId: taskBody.task.id }) },
    );
    expect(deleteTask.status).toBe(200);

    const deleteProject = await archiveProjectRoute(
      new Request(`http://localhost/api/v1/projects/${projectId}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${writeKey.token}` },
      }),
      { params: Promise.resolve({ projectId }) },
    );
    expect(deleteProject.status).toBe(200);

    const [archivedProject] = await db
      .select({ archivedAt: projects.archivedAt })
      .from(projects)
      .where(eq(projects.id, projectId));
    expect(archivedProject?.archivedAt).not.toBeNull();

    const [archivedTask] = await db
      .select({ archivedAt: tasks.archivedAt })
      .from(tasks)
      .where(eq(tasks.id, taskBody.task.id));
    expect(archivedTask?.archivedAt).not.toBeNull();
  });
});
