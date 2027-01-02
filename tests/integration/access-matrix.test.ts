import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { attachments } from "@/server/db/schema/attachments";
import { shareBooklets } from "@/server/db/schema/booklets";
import { datasetRows, datasets } from "@/server/db/schema/datasets";
import {
  itemCategories,
  itemFieldDefinitions,
  itemLinks,
  itemLoans,
  itemRoomLinks,
  items,
  locations,
  maintenanceLogs,
  maintenancePlans,
} from "@/server/db/schema/inventory";
import { metricReadings, metrics } from "@/server/db/schema/metrics";
import { projectExpenses, projects, tasks } from "@/server/db/schema/projects";
import { invitations } from "@/server/db/schema/properties";
import { roomChanges, roomMediaAssets, roomProjects, rooms } from "@/server/db/schema/rooms";
import type { Actor, TokenScope } from "@/server/auth/types";
import type { ApiTokenScope, ScopeType } from "@/server/auth/scopes";
import {
  ForbiddenError,
  InsufficientScopeError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";
import { archiveProperty, addMember } from "@/server/services/properties";
import { loadRecordForActor, type RecordType } from "@/server/services/recordAccess";
import { createItem, type CreateItemInput } from "@/server/services/inventory/items";
import { createLocation } from "@/server/services/inventory/locations";
import { linkItems } from "@/server/services/inventory/links";
import { linkItemRoom } from "@/server/services/inventory/rooms";
import { createPlan } from "@/server/services/inventory/maintenance";
import { listAttachments } from "@/server/services/inventory/attachments";
import { ensureAssetTag } from "@/server/services/inventory/labels";
import { getDesignEntry } from "@/server/services/rooms";
import { createTestHousehold, type TestHousehold } from "../support/household";

interface MatrixRecordType {
  type: RecordType;
  scopeType: ScopeType;
}

const RECORD_TYPES: readonly MatrixRecordType[] = [
  { type: "property", scopeType: "property" },
  { type: "location", scopeType: "location" },
  { type: "category", scopeType: "category" },
  { type: "item", scopeType: "item" },
  { type: "field_definition", scopeType: "field_definition" },
  { type: "item_link", scopeType: "item_link" },
  { type: "item_room_link", scopeType: "item_room_link" },
  { type: "maintenance_plan", scopeType: "maintenance_plan" },
  { type: "maintenance_log", scopeType: "maintenance_log" },
  { type: "loan", scopeType: "loan" },
  { type: "project", scopeType: "project" },
  { type: "task", scopeType: "task" },
  { type: "expense", scopeType: "expense" },
  { type: "metric", scopeType: "metric" },
  { type: "metric_reading", scopeType: "metric_reading" },
  { type: "dataset", scopeType: "dataset" },
  { type: "dataset_row", scopeType: "dataset_row" },
  { type: "room", scopeType: "room" },
  { type: "design_entry", scopeType: "room_change" },
  { type: "room_project", scopeType: "room_project" },
  { type: "room_media", scopeType: "room_media" },
  { type: "booklet", scopeType: "share_booklet" },
  { type: "attachment", scopeType: "attachment" },
  { type: "invitation", scopeType: "invitation" },
];

async function seedRecord(type: RecordType, propertyId: string): Promise<string> {
  const suffix = randomUUID().slice(0, 8);
  switch (type) {
    case "property":
      return propertyId;
    case "location": {
      const [row] = await db
        .insert(locations)
        .values({ propertyId, name: `Location ${suffix}`, kind: "room" })
        .returning({ id: locations.id });
      return row!.id;
    }
    case "category": {
      const existing = await db
        .select({ id: itemCategories.id })
        .from(itemCategories)
        .where(eq(itemCategories.propertyId, propertyId))
        .limit(1);
      if (existing[0]) return existing[0].id;
      const [row] = await db
        .insert(itemCategories)
        .values({ propertyId, name: `Category ${suffix}` })
        .returning({ id: itemCategories.id });
      return row!.id;
    }
    case "item": {
      const [row] = await db
        .insert(items)
        .values({ propertyId, name: `Item ${suffix}` })
        .returning({ id: items.id });
      return row!.id;
    }
    case "field_definition": {
      const [row] = await db
        .insert(itemFieldDefinitions)
        .values({ propertyId, key: `field_${suffix}`, label: "Field", type: "text" })
        .returning({ id: itemFieldDefinitions.id });
      return row!.id;
    }
    case "item_link": {
      const two = await db
        .insert(items)
        .values([
          { propertyId, name: `Link A ${suffix}` },
          { propertyId, name: `Link B ${suffix}` },
        ])
        .returning({ id: items.id });
      const [row] = await db
        .insert(itemLinks)
        .values({
          propertyId,
          itemId: two[0]!.id,
          relatedItemId: two[1]!.id,
          relation: "related",
        })
        .returning({ id: itemLinks.id });
      return row!.id;
    }
    case "item_room_link": {
      const [item] = await db
        .insert(items)
        .values({ propertyId, name: `Room item ${suffix}` })
        .returning({ id: items.id });
      const [room] = await db
        .insert(rooms)
        .values({ propertyId, name: `Linked room ${suffix}` })
        .returning({ id: rooms.id });
      const [row] = await db
        .insert(itemRoomLinks)
        .values({ propertyId, itemId: item!.id, roomId: room!.id })
        .returning({ id: itemRoomLinks.id });
      return row!.id;
    }
    case "maintenance_plan": {
      const [item] = await db
        .insert(items)
        .values({ propertyId, name: `Plan item ${suffix}` })
        .returning({ id: items.id });
      const [row] = await db
        .insert(maintenancePlans)
        .values({ propertyId, itemId: item!.id, name: `Plan ${suffix}`, triggerType: "manual" })
        .returning({ id: maintenancePlans.id });
      return row!.id;
    }
    case "maintenance_log": {
      const [item] = await db
        .insert(items)
        .values({ propertyId, name: `Log item ${suffix}` })
        .returning({ id: items.id });
      const [row] = await db
        .insert(maintenanceLogs)
        .values({ propertyId, itemId: item!.id, performedOn: "2026-01-01" })
        .returning({ id: maintenanceLogs.id });
      return row!.id;
    }
    case "loan": {
      const [item] = await db
        .insert(items)
        .values({ propertyId, name: `Loan item ${suffix}` })
        .returning({ id: items.id });
      const [row] = await db
        .insert(itemLoans)
        .values({
          propertyId,
          itemId: item!.id,
          borrowerName: "Sam",
          loanedOn: "2026-01-01",
        })
        .returning({ id: itemLoans.id });
      return row!.id;
    }
    case "project": {
      const [row] = await db
        .insert(projects)
        .values({ propertyId, name: `Project ${suffix}` })
        .returning({ id: projects.id });
      return row!.id;
    }
    case "task": {
      const [project] = await db
        .insert(projects)
        .values({ propertyId, name: `Task project ${suffix}` })
        .returning({ id: projects.id });
      const [row] = await db
        .insert(tasks)
        .values({ propertyId, projectId: project!.id, title: `Task ${suffix}` })
        .returning({ id: tasks.id });
      return row!.id;
    }
    case "expense": {
      const [project] = await db
        .insert(projects)
        .values({ propertyId, name: `Expense project ${suffix}` })
        .returning({ id: projects.id });
      const [row] = await db
        .insert(projectExpenses)
        .values({
          propertyId,
          projectId: project!.id,
          description: `Expense ${suffix}`,
          amountCents: 100,
          incurredOn: "2026-01-01",
        })
        .returning({ id: projectExpenses.id });
      return row!.id;
    }
    case "metric": {
      const [row] = await db
        .insert(metrics)
        .values({
          propertyId,
          name: `Metric ${suffix}`,
          kind: "count",
          unit: "items",
          aggregation: "sum",
        })
        .returning({ id: metrics.id });
      return row!.id;
    }
    case "metric_reading": {
      const [metric] = await db
        .insert(metrics)
        .values({
          propertyId,
          name: `Reading metric ${suffix}`,
          kind: "count",
          unit: "items",
          aggregation: "sum",
        })
        .returning({ id: metrics.id });
      const [row] = await db
        .insert(metricReadings)
        .values({
          propertyId,
          metricId: metric!.id,
          value: "1",
          recordedOn: "2026-01-01",
        })
        .returning({ id: metricReadings.id });
      return row!.id;
    }
    case "dataset": {
      const [row] = await db
        .insert(datasets)
        .values({ propertyId, name: `Dataset ${suffix}`, columns: [] })
        .returning({ id: datasets.id });
      return row!.id;
    }
    case "dataset_row": {
      const [dataset] = await db
        .insert(datasets)
        .values({ propertyId, name: `Row dataset ${suffix}`, columns: [] })
        .returning({ id: datasets.id });
      const [row] = await db
        .insert(datasetRows)
        .values({ propertyId, datasetId: dataset!.id, data: {} })
        .returning({ id: datasetRows.id });
      return row!.id;
    }
    case "room": {
      const [row] = await db
        .insert(rooms)
        .values({ propertyId, name: `Room ${suffix}` })
        .returning({ id: rooms.id });
      return row!.id;
    }
    case "design_entry": {
      const [room] = await db
        .insert(rooms)
        .values({ propertyId, name: `Entry room ${suffix}` })
        .returning({ id: rooms.id });
      const [row] = await db
        .insert(roomChanges)
        .values({ propertyId, roomId: room!.id, title: `Entry ${suffix}` })
        .returning({ id: roomChanges.id });
      return row!.id;
    }
    case "room_project": {
      const [room] = await db
        .insert(rooms)
        .values({ propertyId, name: `Link room ${suffix}` })
        .returning({ id: rooms.id });
      const [row] = await db
        .insert(roomProjects)
        .values({
          propertyId,
          roomId: room!.id,
          url: `https://example.com/${suffix}`,
        })
        .returning({ id: roomProjects.id });
      return row!.id;
    }
    case "room_media": {
      const [room] = await db
        .insert(rooms)
        .values({ propertyId, name: `Media room ${suffix}` })
        .returning({ id: rooms.id });
      const [row] = await db
        .insert(roomMediaAssets)
        .values({
          propertyId,
          roomId: room!.id,
          filename: "photo.png",
          mimeType: "image/png",
          sizeBytes: 10,
          storageKey: `${propertyId}/${suffix}`,
        })
        .returning({ id: roomMediaAssets.id });
      return row!.id;
    }
    case "booklet": {
      const [row] = await db
        .insert(shareBooklets)
        .values({ propertyId, title: `Booklet ${suffix}` })
        .returning({ id: shareBooklets.id });
      return row!.id;
    }
    case "attachment": {
      const [item] = await db
        .insert(items)
        .values({ propertyId, name: `Attachment item ${suffix}` })
        .returning({ id: items.id });
      const [row] = await db
        .insert(attachments)
        .values({
          propertyId,
          entityType: "item",
          entityId: item!.id,
          kind: "photo",
          filename: "photo.png",
          mimeType: "image/png",
          sizeBytes: 10,
          storageKey: `${propertyId}/${suffix}`,
        })
        .returning({ id: attachments.id });
      return row!.id;
    }
    case "invitation": {
      const [row] = await db
        .insert(invitations)
        .values({
          email: `invite-${suffix}@hearth.test`,
          propertyId,
          role: "viewer",
          tokenHash: `hash-${suffix}-${randomUUID()}`,
          expiresAt: new Date(Date.now() + 86_400_000),
        })
        .returning({ id: invitations.id });
      return row!.id;
    }
  }
}

function scopedActor(actor: Actor, scopes: TokenScope[], propertyId: string | null): Actor {
  return { ...actor, token: { scopes, propertyId } };
}

let household: TestHousehold;
let archivedPropertyId: string;
let activeIds: Record<string, string>;
let archivedIds: Record<string, string>;

async function notFoundMessage(
  actor: Actor,
  type: RecordType,
  id: string,
  mode: "read" | "write",
): Promise<string> {
  try {
    await loadRecordForActor(actor, type, id, mode);
  } catch (error) {
    expect(error).toBeInstanceOf(NotFoundError);
    return (error as NotFoundError).message;
  }
  throw new Error("Expected NotFoundError");
}

async function captureError(promise: Promise<unknown>): Promise<Error & { issues?: unknown }> {
  try {
    await promise;
  } catch (error) {
    return error as Error & { issues?: unknown };
  }
  throw new Error("Expected rejection");
}

beforeAll(async () => {
  household = await createTestHousehold("matrix");
  activeIds = {};
  archivedIds = {};
  for (const { type } of RECORD_TYPES) {
    activeIds[type] = await seedRecord(type, household.propertyA.id);
  }

  const archived = await household.createProperty("matrix archived");
  archivedPropertyId = archived.id;
  await addMember(household.admin.actor, archived.id, household.owner.id, "owner");
  await addMember(household.admin.actor, archived.id, household.editor.id, "editor");
  await addMember(household.admin.actor, archived.id, household.viewer.id, "viewer");
  for (const { type } of RECORD_TYPES) {
    archivedIds[type] = type === "property"
      ? archived.id
      : await seedRecord(type, archived.id);
  }
  await archiveProperty(household.admin.actor, archived.id);
}, 30_000);

afterAll(async () => {
  await household.cleanup();
});

describe("record access matrix", () => {
  it.each(RECORD_TYPES)("$type enforces roles, archive, binding, and scopes", async ({
    type,
    scopeType,
  }) => {
    const id = activeIds[type]!;
    const readScope = `read:${scopeType}` as ApiTokenScope;
    const writeScope = `write:${scopeType}` as ApiTokenScope;

    // Owner, editor, and admin can read and write; viewers read but cannot write.
    for (const actor of [household.owner.actor, household.editor.actor, household.admin.actor]) {
      await expect(loadRecordForActor(actor, type, id, "read")).resolves.toMatchObject({ id });
      await expect(loadRecordForActor(actor, type, id, "write")).resolves.toMatchObject({ id });
    }
    await expect(loadRecordForActor(household.viewer.actor, type, id, "read")).resolves.toMatchObject({
      id,
    });
    await expect(loadRecordForActor(household.viewer.actor, type, id, "write")).rejects.toMatchObject({
      status: 403,
    });

    // Unknown id, outsider, foreign-bound key, and archived property all share
    // one identical 404 and message per record type.
    const unknown = await notFoundMessage(
      household.owner.actor,
      type,
      randomUUID(),
      "read",
    );
    const outsider = await notFoundMessage(
      household.outsider.actor,
      type,
      id,
      "read",
    );
    const foreign = await notFoundMessage(
      scopedActor(household.owner.actor, [readScope], household.propertyB.id),
      type,
      id,
      "read",
    );
    const archived = await notFoundMessage(
      household.owner.actor,
      type,
      archivedIds[type]!,
      "read",
    );
    expect(outsider).toBe(unknown);
    expect(foreign).toBe(unknown);
    expect(archived).toBe(unknown);
    const archivedWrite = await notFoundMessage(
      household.owner.actor,
      type,
      archivedIds[type]!,
      "write",
    );
    expect(archivedWrite).toBe(unknown);

    // Wrong-type key is insufficient_scope before lookup; right-type key passes.
    const wrongRead = scopedActor(household.owner.actor, ["read:user"], null);
    await expect(loadRecordForActor(wrongRead, type, id, "read")).rejects.toBeInstanceOf(
      InsufficientScopeError,
    );
    await expect(
      loadRecordForActor(wrongRead, type, randomUUID(), "read"),
    ).rejects.toBeInstanceOf(InsufficientScopeError);
    const rightRead = scopedActor(household.owner.actor, [readScope], null);
    await expect(loadRecordForActor(rightRead, type, id, "read")).resolves.toMatchObject({ id });

    const wrongWrite = scopedActor(household.owner.actor, ["write:user"], null);
    await expect(loadRecordForActor(wrongWrite, type, id, "write")).rejects.toBeInstanceOf(
      InsufficientScopeError,
    );
    const rightWrite = scopedActor(household.owner.actor, [writeScope], null);
    await expect(loadRecordForActor(rightWrite, type, id, "write")).resolves.toMatchObject({ id });
  });

  it("treats legacy read and write scopes as wildcards for record access", async () => {
    const id = activeIds.item!;
    const legacyRead = scopedActor(household.owner.actor, ["read"], null);
    await expect(loadRecordForActor(legacyRead, "item", id, "read")).resolves.toMatchObject({
      id,
    });
    await expect(loadRecordForActor(legacyRead, "item", id, "write")).rejects.toBeInstanceOf(
      InsufficientScopeError,
    );

    const legacyWrite = scopedActor(household.owner.actor, ["write"], null);
    await expect(loadRecordForActor(legacyWrite, "item", id, "write")).resolves.toMatchObject({
      id,
    });
    await expect(loadRecordForActor(legacyWrite, "item", id, "read")).resolves.toMatchObject({
      id,
    });
  });

  it("lets a write-scope key read and write within its type", async () => {
    const id = activeIds.item!;
    const writeOwner = scopedActor(household.owner.actor, ["write:item"], null);
    await expect(loadRecordForActor(writeOwner, "item", id, "write")).resolves.toMatchObject({
      id,
    });
    await expect(loadRecordForActor(writeOwner, "item", id, "read")).resolves.toMatchObject({
      id,
    });
  });

  it("keeps the membership role ceiling for write-scope token requests", async () => {
    const viewerWrite = scopedActor(household.viewer.actor, ["write:item"], null);
    await expect(
      loadRecordForActor(viewerWrite, "item", activeIds.item!, "write"),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("treats an empty stored scope list as no permissions before lookup", async () => {
    const emptyScopes = scopedActor(household.owner.actor, [], null);
    await expect(
      loadRecordForActor(emptyScopes, "item", activeIds.item!, "read"),
    ).rejects.toBeInstanceOf(InsufficientScopeError);
    await expect(
      loadRecordForActor(emptyScopes, "item", randomUUID(), "read"),
    ).rejects.toBeInstanceOf(InsufficientScopeError);
  });

  it("does not let a foreign-bound key pass even with the right scope and membership", async () => {
    const id = activeIds.item!;
    const actor = scopedActor(household.owner.actor, ["read:item"], household.propertyB.id);
    await expect(loadRecordForActor(actor, "item", id, "read")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("lets admin audit explicitly include an archived property", async () => {
    await expect(
      loadRecordForActor(household.admin.actor, "property", archivedPropertyId, "read", {
        allowArchivedProperty: true,
      }),
    ).resolves.toMatchObject({ id: archivedPropertyId, archivedAt: expect.any(Date) });
    await expect(
      loadRecordForActor(household.admin.actor, "property", archivedPropertyId, "read"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("nested reference validation", () => {
  const propertyA = () => household.propertyA.id;
  const propertyB = () => household.propertyB.id;

  it("gives missing and foreign item references the same validation response", async () => {
    const foreign = {
      locationId: await seedRecord("location", propertyB()),
      categoryId: await seedRecord("category", propertyB()),
      parentItemId: await seedRecord("item", propertyB()),
    } as const;
    for (const field of ["locationId", "categoryId", "parentItemId"] as const) {
      const base = {
        name: `Reference ${field}`,
        condition: "good",
        status: "owned",
        quantity: 1,
      } satisfies CreateItemInput;
      const missing = await captureError(
        createItem(household.owner.actor, propertyA(), {
          ...base,
          [field]: randomUUID(),
        }),
      );
      const foreignError = await captureError(
        createItem(household.owner.actor, propertyA(), {
          ...base,
          [field]: foreign[field],
        }),
      );
      expect(missing).toBeInstanceOf(ValidationError);
      expect(foreignError).toBeInstanceOf(ValidationError);
      expect(foreignError.message).toBe(missing.message);
      expect(foreignError.issues).toEqual(missing.issues);
    }
  });

  it("gives missing and foreign parent locations the same validation response", async () => {
    const foreignParent = await seedRecord("location", propertyB());
    const missing = await captureError(
      createLocation(household.owner.actor, propertyA(), {
        name: "Missing parent",
        kind: "room",
        parentId: randomUUID(),
      }),
    );
    const foreignError = await captureError(
      createLocation(household.owner.actor, propertyA(), {
        name: "Foreign parent",
        kind: "room",
        parentId: foreignParent,
      }),
    );
    expect(missing).toBeInstanceOf(ValidationError);
    expect(foreignError).toBeInstanceOf(ValidationError);
    expect(foreignError.message).toBe(missing.message);
    expect(foreignError.issues).toEqual(missing.issues);
  });

  it("gives missing and foreign related items the same validation response", async () => {
    const itemId = await seedRecord("item", propertyA());
    const foreignRelated = await seedRecord("item", propertyB());
    const missing = await captureError(
      linkItems(household.owner.actor, itemId, {
        relatedItemId: randomUUID(),
        relation: "related",
      }),
    );
    const foreignError = await captureError(
      linkItems(household.owner.actor, itemId, {
        relatedItemId: foreignRelated,
        relation: "related",
      }),
    );
    expect(missing).toBeInstanceOf(ValidationError);
    expect(foreignError).toBeInstanceOf(ValidationError);
    expect(foreignError.message).toBe(missing.message);
    expect(foreignError.issues).toEqual(missing.issues);
  });

  it("gives missing and foreign rooms the same validation response", async () => {
    const itemId = await seedRecord("item", propertyA());
    const foreignRoom = await seedRecord("room", propertyB());
    const missing = await captureError(
      linkItemRoom(household.owner.actor, itemId, { roomId: randomUUID() }),
    );
    const foreignError = await captureError(
      linkItemRoom(household.owner.actor, itemId, { roomId: foreignRoom }),
    );
    expect(missing).toBeInstanceOf(ValidationError);
    expect(foreignError).toBeInstanceOf(ValidationError);
    expect(foreignError.message).toBe(missing.message);
    expect(foreignError.issues).toEqual(missing.issues);
  });

  it("gives missing and foreign plan items the same not-found response", async () => {
    const foreignItem = await seedRecord("item", propertyB());
    const missing = await captureError(
      createPlan(household.owner.actor, propertyA(), {
        itemId: randomUUID(),
        name: "Missing item plan",
        triggerType: "manual",
      }),
    );
    const foreignError = await captureError(
      createPlan(household.owner.actor, propertyA(), {
        itemId: foreignItem,
        name: "Foreign item plan",
        triggerType: "manual",
      }),
    );
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(foreignError).toBeInstanceOf(NotFoundError);
    expect(foreignError.message).toBe(missing.message);
  });

  it("gives missing and foreign attachment entities the same not-found response", async () => {
    const foreignItem = await seedRecord("item", propertyB());
    const missing = await captureError(
      listAttachments(household.owner.actor, {
        propertyId: propertyA(),
        entityType: "item",
        entityId: randomUUID(),
      }),
    );
    const foreignError = await captureError(
      listAttachments(household.owner.actor, {
        propertyId: propertyA(),
        entityType: "item",
        entityId: foreignItem,
      }),
    );
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(foreignError).toBeInstanceOf(NotFoundError);
    expect(foreignError.message).toBe(missing.message);
  });

  it("gives missing and foreign asset-tag items the same not-found response", async () => {
    const foreignItem = await seedRecord("item", propertyB());
    const missing = await captureError(ensureAssetTag(propertyA(), randomUUID()));
    const foreignError = await captureError(ensureAssetTag(propertyA(), foreignItem));
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(foreignError).toBeInstanceOf(NotFoundError);
    expect(foreignError.message).toBe(missing.message);
  });

  it("gives foreign and archived design-entry rooms the same not-found response", async () => {
    const entryId = await seedRecord("design_entry", propertyA());
    const foreignRoom = await seedRecord("room", propertyB());
    const archivedRoom = await seedRecord("room", propertyA());
    await db.update(rooms).set({ archivedAt: new Date() }).where(eq(rooms.id, archivedRoom));

    await db.update(roomChanges).set({ roomId: foreignRoom }).where(eq(roomChanges.id, entryId));
    const foreignError = await captureError(
      getDesignEntry(household.owner.actor, entryId),
    );

    await db.update(roomChanges).set({ roomId: archivedRoom }).where(eq(roomChanges.id, entryId));
    const archivedError = await captureError(
      getDesignEntry(household.owner.actor, entryId),
    );
    expect(foreignError).toBeInstanceOf(NotFoundError);
    expect(archivedError).toBeInstanceOf(NotFoundError);
    expect(archivedError.message).toBe(foreignError.message);
  });
});
