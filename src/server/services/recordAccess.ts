import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { invitations, properties, propertyMembers } from "@/server/db/schema/properties";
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
import { roomChanges, roomMediaAssets, roomProjects, rooms } from "@/server/db/schema/rooms";
import type { Actor } from "@/server/auth/types";
import { assertScopes, type ApiTokenScope, type ScopeType } from "@/server/auth/scopes";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { isUuid } from "@/server/validation/uuid";
import { isPropertyRole, roleAtLeast, type PropertyRole } from "./authorization";

export type RecordType =
  | "property"
  | "location"
  | "category"
  | "item"
  | "field_definition"
  | "item_link"
  | "item_room_link"
  | "maintenance_plan"
  | "maintenance_log"
  | "loan"
  | "project"
  | "task"
  | "expense"
  | "metric"
  | "metric_reading"
  | "dataset"
  | "dataset_row"
  | "room"
  | "design_entry"
  | "room_project"
  | "room_media"
  | "booklet"
  | "attachment"
  | "invitation";

export type RecordAccessMode = "read" | "write";

export interface RecordAccessOptions {
  minRole?: PropertyRole;
  /** Override the default scope type requirement for this operation. */
  requiredScopes?: readonly ApiTokenScope[];
  /** Explicit opt-in for legitimate callers such as admin audit. */
  allowArchivedProperty?: boolean;
  /** Include an archived record (for example, reading an archived item). */
  allowArchivedRecord?: boolean;
}

export interface RecordRowMap {
  property: typeof properties.$inferSelect;
  location: typeof locations.$inferSelect;
  category: typeof itemCategories.$inferSelect;
  item: typeof items.$inferSelect;
  field_definition: typeof itemFieldDefinitions.$inferSelect;
  item_link: typeof itemLinks.$inferSelect;
  item_room_link: typeof itemRoomLinks.$inferSelect;
  maintenance_plan: typeof maintenancePlans.$inferSelect;
  maintenance_log: typeof maintenanceLogs.$inferSelect;
  loan: typeof itemLoans.$inferSelect;
  project: typeof projects.$inferSelect;
  task: typeof tasks.$inferSelect;
  expense: typeof projectExpenses.$inferSelect;
  metric: typeof metrics.$inferSelect;
  metric_reading: typeof metricReadings.$inferSelect;
  dataset: typeof datasets.$inferSelect;
  dataset_row: typeof datasetRows.$inferSelect;
  room: typeof rooms.$inferSelect;
  design_entry: typeof roomChanges.$inferSelect;
  room_project: typeof roomProjects.$inferSelect;
  room_media: typeof roomMediaAssets.$inferSelect;
  booklet: typeof shareBooklets.$inferSelect;
  attachment: typeof attachments.$inferSelect;
  invitation: typeof invitations.$inferSelect;
}

interface RecordSpec {
  scopeType: ScopeType;
  message: string;
  excludeArchived?: boolean;
}

const RECORD_SPECS: Record<RecordType, RecordSpec> = {
  property: { scopeType: "property", message: "We couldn't find that property." },
  location: { scopeType: "location", message: "We couldn't find that location." },
  category: { scopeType: "category", message: "We couldn't find that category." },
  item: { scopeType: "item", message: "We couldn't find that item." },
  field_definition: { scopeType: "field_definition", message: "We couldn't find that field." },
  item_link: { scopeType: "item_link", message: "We couldn't find that link." },
  item_room_link: {
    scopeType: "item_room_link",
    message: "We couldn't find that linked room on this item.",
  },
  maintenance_plan: {
    scopeType: "maintenance_plan",
    message: "We couldn't find that maintenance plan.",
    excludeArchived: true,
  },
  maintenance_log: {
    scopeType: "maintenance_log",
    message: "We couldn't find that maintenance log.",
  },
  loan: { scopeType: "loan", message: "We couldn't find that loan." },
  project: {
    scopeType: "project",
    message: "We couldn't find that project.",
    excludeArchived: true,
  },
  task: { scopeType: "task", message: "We couldn't find that task.", excludeArchived: true },
  expense: { scopeType: "expense", message: "We couldn't find that expense." },
  metric: {
    scopeType: "metric",
    message: "We couldn't find that metric.",
    excludeArchived: true,
  },
  metric_reading: { scopeType: "metric_reading", message: "We couldn't find that reading." },
  dataset: {
    scopeType: "dataset",
    message: "We couldn't find that dataset.",
    excludeArchived: true,
  },
  dataset_row: {
    scopeType: "dataset_row",
    message: "We couldn't find that row.",
    excludeArchived: true,
  },
  room: { scopeType: "room", message: "We couldn't find that room.", excludeArchived: true },
  design_entry: {
    scopeType: "room_change",
    message: "We couldn't find that design entry.",
    excludeArchived: true,
  },
  room_project: { scopeType: "room_project", message: "We couldn't find that link on this room." },
  room_media: {
    scopeType: "room_media",
    message: "We couldn't find that photo.",
    excludeArchived: true,
  },
  booklet: {
    scopeType: "share_booklet",
    message: "We couldn't find that booklet.",
    excludeArchived: true,
  },
  attachment: { scopeType: "attachment", message: "We couldn't find that file." },
  invitation: { scopeType: "invitation", message: "We couldn't find that invitation." },
};

async function loadRecordRow(
  type: RecordType,
  id: string,
): Promise<Record<string, unknown> | undefined> {
  switch (type) {
    case "property":
      return (await db.select().from(properties).where(eq(properties.id, id)).limit(1))[0];
    case "location":
      return (await db.select().from(locations).where(eq(locations.id, id)).limit(1))[0];
    case "category":
      return (
        await db.select().from(itemCategories).where(eq(itemCategories.id, id)).limit(1)
      )[0];
    case "item":
      return (await db.select().from(items).where(eq(items.id, id)).limit(1))[0];
    case "field_definition":
      return (
        await db
          .select()
          .from(itemFieldDefinitions)
          .where(eq(itemFieldDefinitions.id, id))
          .limit(1)
      )[0];
    case "item_link":
      return (await db.select().from(itemLinks).where(eq(itemLinks.id, id)).limit(1))[0];
    case "item_room_link":
      return (
        await db.select().from(itemRoomLinks).where(eq(itemRoomLinks.id, id)).limit(1)
      )[0];
    case "maintenance_plan":
      return (
        await db.select().from(maintenancePlans).where(eq(maintenancePlans.id, id)).limit(1)
      )[0];
    case "maintenance_log":
      return (
        await db.select().from(maintenanceLogs).where(eq(maintenanceLogs.id, id)).limit(1)
      )[0];
    case "loan":
      return (await db.select().from(itemLoans).where(eq(itemLoans.id, id)).limit(1))[0];
    case "project":
      return (await db.select().from(projects).where(eq(projects.id, id)).limit(1))[0];
    case "task":
      return (await db.select().from(tasks).where(eq(tasks.id, id)).limit(1))[0];
    case "expense":
      return (
        await db.select().from(projectExpenses).where(eq(projectExpenses.id, id)).limit(1)
      )[0];
    case "metric":
      return (await db.select().from(metrics).where(eq(metrics.id, id)).limit(1))[0];
    case "metric_reading":
      return (
        await db.select().from(metricReadings).where(eq(metricReadings.id, id)).limit(1)
      )[0];
    case "dataset":
      return (await db.select().from(datasets).where(eq(datasets.id, id)).limit(1))[0];
    case "dataset_row":
      return (await db.select().from(datasetRows).where(eq(datasetRows.id, id)).limit(1))[0];
    case "room":
      return (await db.select().from(rooms).where(eq(rooms.id, id)).limit(1))[0];
    case "design_entry":
      return (await db.select().from(roomChanges).where(eq(roomChanges.id, id)).limit(1))[0];
    case "room_project":
      return (await db.select().from(roomProjects).where(eq(roomProjects.id, id)).limit(1))[0];
    case "room_media":
      return (
        await db.select().from(roomMediaAssets).where(eq(roomMediaAssets.id, id)).limit(1)
      )[0];
    case "booklet":
      return (await db.select().from(shareBooklets).where(eq(shareBooklets.id, id)).limit(1))[0];
    case "attachment":
      return (await db.select().from(attachments).where(eq(attachments.id, id)).limit(1))[0];
    case "invitation":
      return (await db.select().from(invitations).where(eq(invitations.id, id)).limit(1))[0];
  }
}

/**
 * Loads one record by type and id and authorizes the actor for read or write
 * in a single step. Unknown ids, missing memberships, and property-bound keys
 * for another property all share the same 404; a member whose role is too low
 * gets 403. Token scopes are checked before any lookup.
 */
export async function loadRecordForActor<T extends RecordType>(
  actor: Actor,
  type: T,
  id: string,
  mode: RecordAccessMode = "read",
  options: RecordAccessOptions = {},
): Promise<RecordRowMap[T]> {
  const spec = RECORD_SPECS[type];
  const requiredScopes = options.requiredScopes ?? [
    `${mode}:${spec.scopeType}` as ApiTokenScope,
  ];
  assertScopes(actor, requiredScopes);

  if (typeof id !== "string" || !isUuid(id)) {
    throw new NotFoundError(spec.message);
  }
  const record = await loadRecordRow(type, id);
  if (!record) throw new NotFoundError(spec.message);
  if (spec.excludeArchived && !options.allowArchivedRecord && record.archivedAt) {
    throw new NotFoundError(spec.message);
  }

  const propertyId = type === "property" ? (record.id as string) : (record.propertyId as string);
  if (!options.allowArchivedProperty) {
    if (type === "property") {
      if (record.archivedAt) throw new NotFoundError(spec.message);
    } else {
      const propertyRows = await db
        .select({ archivedAt: properties.archivedAt })
        .from(properties)
        .where(eq(properties.id, propertyId))
        .limit(1);
      const property = propertyRows[0];
      if (!property || property.archivedAt) throw new NotFoundError(spec.message);
    }
  }

  if (actor.token && actor.token.propertyId !== null && actor.token.propertyId !== propertyId) {
    throw new NotFoundError(spec.message);
  }

  let role: PropertyRole | "admin" | null = null;
  if (actor.isAdmin) {
    role = "admin";
  } else {
    const rows = await db
      .select({ role: propertyMembers.role })
      .from(propertyMembers)
      .where(
        and(eq(propertyMembers.propertyId, propertyId), eq(propertyMembers.userId, actor.userId)),
      )
      .limit(1);
    const found = rows[0]?.role;
    role = isPropertyRole(found) ? found : null;
  }
  if (!role) throw new NotFoundError(spec.message);

  if (role !== "admin") {
    const minRole = options.minRole ?? (mode === "write" ? "editor" : "viewer");
    const requiredRole: PropertyRole =
      mode === "write" && minRole === "viewer" ? "editor" : minRole;
    if (!roleAtLeast(role, requiredRole)) {
      if (requiredRole !== "viewer" && mode === "write" && !roleAtLeast(role, "editor")) {
        throw new ForbiddenError("You can view this property, but you can't make changes.");
      }
      throw new ForbiddenError(
        mode === "write"
          ? "You can view this property, but you can't make changes."
          : "You don't have access to this property.",
      );
    }
  }

  return record as RecordRowMap[T];
}
