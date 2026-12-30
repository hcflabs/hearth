import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { datasetRows, datasets } from "@/server/db/schema/datasets";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import {
  archiveDataset,
  archiveRow,
  createDataset,
  createRow,
  getDataset,
  listDatasets,
  listRows,
  updateColumns,
  updateDataset,
  updateRow,
} from "@/server/services/datasets";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t18-${label}-${randomUUID()}`;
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
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Datasets A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Datasets B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  await addMember(admin.actor, propertyB.id, editor.id, "editor");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("datasets, columns, and typed rows", () => {
  it("creates datasets and validates rows against column definitions", async () => {
    const ds = await createDataset(editor.actor, propertyA.id, {
      name: "Books",
      description: "Reading list",
      columns: [
        { key: "title", label: "Title", type: "text", required: true },
        { key: "level", label: "Level", type: "select", options: ["low", "high"] },
        { key: "amount", label: "Amount", type: "number" },
      ],
    });
    expect(ds.propertyId).toBe(propertyA.id);
    expect(ds.columns).toHaveLength(3);

    const row = await createRow(editor.actor, ds.id, {
      data: { title: "Dune", level: "high", amount: 2 },
    });
    expect(row.data).toEqual({ title: "Dune", level: "high", amount: 2 });

    await expect(
      createRow(editor.actor, ds.id, { data: { level: "medium" } }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createRow(editor.actor, ds.id, { data: { title: "A", extra: 1 } }),
    ).rejects.toBeInstanceOf(ValidationError);

    const listed = await listDatasets(viewer.actor, propertyA.id);
    const found = listed.find((item) => item.id === ds.id);
    expect(found?.rowCount).toBe(1);
  });

  it("rejects removing a column key once rows exist", async () => {
    const ds = await createDataset(editor.actor, propertyA.id, {
      name: "Books",
      columns: [{ key: "title", label: "Title", type: "text", required: true }],
    });
    await createRow(editor.actor, ds.id, { data: { title: "Dune" } });
    await expect(
      updateColumns(editor.actor, ds.id, [
        { key: "name", label: "Name", type: "text", required: true },
      ]),
    ).rejects.toThrow(/immutable/i);
  });

  it("allows relabeling and adding new keys but rejects type changes", async () => {
    const ds = await createDataset(editor.actor, propertyA.id, {
      name: "Relabel",
      columns: [
        { key: "title", label: "Title", type: "text", required: true },
        { key: "amount", label: "Amount", type: "number" },
      ],
    });
    await createRow(editor.actor, ds.id, { data: { title: "Dune", amount: 2 } });

    const updated = await updateColumns(editor.actor, ds.id, [
      { key: "title", label: "Book title", type: "text", required: true },
      { key: "amount", label: "Price", type: "number" },
      { key: "notes", label: "Notes", type: "text" },
    ]);
    expect(updated.columns.map((column) => column.key)).toEqual(["title", "amount", "notes"]);
    expect(updated.columns[0]?.label).toBe("Book title");

    await expect(
      updateColumns(editor.actor, ds.id, [
        { key: "title", label: "Book title", type: "number", required: true },
        { key: "amount", label: "Price", type: "number" },
        { key: "notes", label: "Notes", type: "text" },
      ]),
    ).rejects.toThrow(/immutable/i);

    // With no rows, replacing the schema is allowed.
    const fresh = await createDataset(editor.actor, propertyA.id, {
      name: "Fresh",
      columns: [{ key: "old", label: "Old", type: "text" }],
    });
    const replaced = await updateColumns(editor.actor, fresh.id, [
      { key: "new", label: "New", type: "text" },
    ]);
    expect(replaced.columns.map((column) => column.key)).toEqual(["new"]);
  });

  it("enforces external id uniqueness and archived row exclusion", async () => {
    const ds = await createDataset(editor.actor, propertyA.id, {
      name: "External",
      columns: [{ key: "title", label: "Title", type: "text", required: true }],
    });
    const first = await createRow(editor.actor, ds.id, {
      data: { title: "A" },
      externalId: "ext-1",
    });
    await expect(
      createRow(editor.actor, ds.id, { data: { title: "B" }, externalId: "ext-1" }),
    ).rejects.toBeInstanceOf(ConflictError);

    await archiveRow(editor.actor, first.id);
    const page = await listRows(editor.actor, ds.id, {});
    expect(page.rows.some((row) => row.id === first.id)).toBe(false);
    expect(page.total).toBe(0);

    await expect(
      updateRow(editor.actor, first.id, { data: { title: "A2" } }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const second = await createRow(editor.actor, ds.id, { data: { title: "C" } });
    const updated = await updateRow(editor.actor, second.id, {
      data: { title: "A2" },
    });
    expect(updated.data).toEqual({ title: "A2" });
  });

  it("scopes access to the owning property and blocks viewer writes", async () => {
    const ds = await createDataset(editor.actor, propertyA.id, {
      name: "Scoped",
      columns: [{ key: "title", label: "Title", type: "text", required: true }],
    });
    const row = await createRow(editor.actor, ds.id, { data: { title: "A" } });

    expect(await listRows(viewer.actor, ds.id, {})).toMatchObject({ total: 1 });
    await expect(createDataset(viewer.actor, propertyA.id, {
      name: "Nope",
      columns: [{ key: "title", label: "Title", type: "text" }],
    })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createRow(viewer.actor, ds.id, { data: { title: "B" } })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(updateRow(viewer.actor, row.id, { data: { title: "B" } })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(archiveRow(viewer.actor, row.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateColumns(viewer.actor, ds.id, ds.columns)).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    await expect(getDataset(outsider.actor, ds.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listDatasets(outsider.actor, propertyA.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listRows(outsider.actor, ds.id, {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createRow(outsider.actor, ds.id, { data: { title: "X" } })).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    // A property-scoped dataset id is not reachable through another property's list.
    const listedB = await listDatasets(editor.actor, propertyB.id);
    expect(listedB.some((item) => item.id === ds.id)).toBe(false);
  });

  it("isolates rows to their dataset", async () => {
    const dsA = await createDataset(editor.actor, propertyA.id, {
      name: "Iso A",
      columns: [{ key: "title", label: "Title", type: "text", required: true }],
    });
    const dsB = await createDataset(editor.actor, propertyA.id, {
      name: "Iso B",
      columns: [{ key: "title", label: "Title", type: "text", required: true }],
    });
    const rowA = await createRow(editor.actor, dsA.id, { data: { title: "A" } });
    await expect(updateRow(editor.actor, rowA.id, {
      data: { title: "Moved" },
      datasetId: dsB.id,
    } as never)).rejects.toBeInstanceOf(NotFoundError);
    const pageA = await listRows(editor.actor, dsA.id, {});
    expect(pageA.rows.some((row) => row.id === rowA.id)).toBe(true);
    const pageB = await listRows(editor.actor, dsB.id, {});
    expect(pageB.total).toBe(0);
  });

  it("updates and archives datasets and refuses rows on archived datasets", async () => {
    const ds = await createDataset(editor.actor, propertyA.id, {
      name: "Temp",
      columns: [{ key: "title", label: "Title", type: "text" }],
    });
    const renamed = await updateDataset(editor.actor, ds.id, {
      name: "Renamed",
      description: "Updated",
    });
    expect(renamed.name).toBe("Renamed");
    expect(renamed.description).toBe("Updated");

    await expect(
      createDataset(editor.actor, propertyA.id, { name: "Bad", columns: [] }),
    ).rejects.toBeInstanceOf(ValidationError);

    const row = await createRow(editor.actor, ds.id, { data: { title: "Keep" } });
    const archived = await archiveDataset(editor.actor, ds.id);
    expect(archived.archivedAt).not.toBeNull();
    await expect(createRow(editor.actor, ds.id, { data: { title: "New" } })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(updateRow(editor.actor, row.id, { data: { title: "Edit" } })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const listed = await listDatasets(editor.actor, propertyA.id);
    expect(listed.some((item) => item.id === ds.id)).toBe(false);
  });

  it("writes audit entries for dataset and row mutations", async () => {
    const ds = await createDataset(editor.actor, propertyA.id, {
      name: "Audited",
      columns: [{ key: "title", label: "Title", type: "text" }],
    });
    const row = await createRow(editor.actor, ds.id, { data: { title: "A" } });
    await updateRow(editor.actor, row.id, { data: { title: "B" } });
    await archiveRow(editor.actor, row.id);
    await archiveDataset(editor.actor, ds.id);

    const events = await db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, propertyA.id));
    const actions = events.map((event) => event.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "dataset.create",
        "dataset_row.create",
        "dataset_row.update",
        "dataset_row.archive",
        "dataset.archive",
      ]),
    );
  });

  it("keeps dataset rows in sync with their dataset property", async () => {
    const ds = await createDataset(editor.actor, propertyA.id, {
      name: "Cascade check",
      columns: [{ key: "title", label: "Title", type: "text" }],
    });
    await createRow(editor.actor, ds.id, { data: { title: "A" } });
    const stored = await db.select().from(datasetRows).where(eq(datasetRows.datasetId, ds.id));
    expect(stored[0]?.propertyId).toBe(propertyA.id);
    const dsRow = await db.select().from(datasets).where(eq(datasets.id, ds.id));
    expect(dsRow[0]?.propertyId).toBe(propertyA.id);
  });
});
