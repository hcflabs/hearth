import type { Actor } from "@/server/auth/types";
import type { Attachment } from "./inventory/attachments";
import { listCategories, type CategoryView } from "./inventory/categories";
import {
  listFieldDefinitions,
  type ItemFieldDefinition,
} from "./inventory/fieldDefinitions";
import { getItem, type Item } from "./inventory/items";
import { listLinks, type ItemLinkView } from "./inventory/links";
import { listLoans, type LoanView } from "./inventory/loans";
import { listLocations, type LocationView } from "./inventory/locations";
import {
  listPlans,
  listRecentLogs,
  type MaintenanceLogView,
  type MaintenancePlanView,
} from "./inventory/maintenance";
import {
  getProject,
  listExpenses,
  listTasks,
  type ProjectExpense,
  type ProjectView,
  type Task,
} from "./projects";
import { getProperty, listPropertySummaries, type PropertySummary } from "./properties";

export interface ItemDetail {
  item: Item;
  links: ItemLinkView[];
  loans: LoanView[];
  maintenancePlans: MaintenancePlanView[];
  recentMaintenanceLogs: MaintenanceLogView[];
}

export interface ProjectDetail {
  project: ProjectView;
  tasks: Task[];
  expenses: ProjectExpense[];
}

export interface PropertyTaxonomy {
  propertyId: string;
  locations: LocationView[];
  categories: CategoryView[];
  fieldDefinitions: ItemFieldDefinition[];
}

export type AttachmentPublic = Omit<Attachment, "storageKey" | "thumbnailStorageKey">;

/**
 * Property cards filtered to the token's bound property, if it is scoped.
 * The actor never sees another property's name or address.
 */
export async function listScopedPropertySummaries(actor: Actor): Promise<PropertySummary[]> {
  const summaries = await listPropertySummaries(actor);
  const boundPropertyId = actor.token?.propertyId ?? null;
  if (!boundPropertyId) return summaries;
  return summaries.filter((summary) => summary.property.id === boundPropertyId);
}

/** One inventory item with its links, loans, plans, and 20 latest logs. */
export async function getItemDetail(actor: Actor, itemId: string): Promise<ItemDetail> {
  const item = await getItem(actor, itemId);
  const [links, loans, maintenancePlans, recentMaintenanceLogs] = await Promise.all([
    listLinks(actor, itemId),
    listLoans(actor, itemId),
    listPlans(actor, item.propertyId, "all", itemId),
    listRecentLogs(actor, item.propertyId, { itemId, limit: 20 }),
  ]);
  return { item, links, loans, maintenancePlans, recentMaintenanceLogs };
}

/** One project with its summary, active tasks, and expenses. */
export async function getProjectDetail(
  actor: Actor,
  projectId: string,
): Promise<ProjectDetail> {
  const project = await getProject(actor, projectId);
  const [tasks, expenses] = await Promise.all([
    listTasks(actor, projectId),
    listExpenses(actor, projectId),
  ]);
  return { project, tasks, expenses };
}

/** Reference data for interpreting inventory queries on one property. */
export async function getPropertyTaxonomy(
  actor: Actor,
  propertyId: string,
): Promise<PropertyTaxonomy> {
  await getProperty(actor, propertyId);
  const [locations, categories, fieldDefinitions] = await Promise.all([
    listLocations(actor, propertyId),
    listCategories(actor, propertyId),
    listFieldDefinitions(actor, propertyId),
  ]);
  return { propertyId, locations, categories, fieldDefinitions };
}

/** Strips internal storage keys before attachment metadata crosses MCP. */
export function toPublicAttachment(attachment: Attachment): AttachmentPublic {
  const result = { ...attachment } as Partial<Attachment>;
  delete result.storageKey;
  delete result.thumbnailStorageKey;
  return result as AttachmentPublic;
}
