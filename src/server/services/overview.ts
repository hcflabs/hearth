import { and, desc, eq, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents, type AuditEntityType } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import {
  itemLoans,
  items,
  maintenancePlans,
} from "@/server/db/schema/inventory";
import { projects, tasks } from "@/server/db/schema/projects";
import { properties } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { hasAnyReadScope } from "@/server/auth/scopes";
import { config } from "@/server/config";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { requirePropertyAccess, type EffectivePropertyRole } from "./authorization";
import { addDaysDateOnly, todayDateOnly } from "./inventory/maintenance";
import { listPropertySummaries } from "./properties";
import type { AlertKind, AlertSeverity } from "@/lib/overview";

export type { AlertKind, AlertSeverity } from "@/lib/overview";
export { buildChartSeries, formatMetricDelta } from "@/lib/metrics";

export interface Alert {
  kind: AlertKind;
  severity: AlertSeverity;
  entityType: string;
  entityId: string;
  title: string;
  dueOn?: string;
  propertyId?: string;
  propertySlug?: string;
  propertyName?: string;
}

export interface CurrencyOverviewTotals {
  count: number;
  currentValueCents: number;
  purchaseCostCents: number;
}

export interface OverviewAuditEvent {
  id: string;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  actorName: string | null;
  createdAt: Date;
}

export interface Overview {
  inventoryCount: number;
  currency: string;
  /** Total current value of active inventory, in the property's currency. */
  totalValueCents: number;
  totalsByCurrency: Record<string, CurrencyOverviewTotals>;
  activeProjects: number;
  overdueTasks: number;
  maintenanceDue: number;
  warrantiesExpiring: number;
  expiringItems: number;
  lowStock: number;
  openLoans: number;
  alerts: Alert[];
  recentAudit: OverviewAuditEvent[];
}

export interface PropertyPortfolioSummary {
  id: string;
  slug: string;
  name: string;
  kind: string;
  currency: string;
  role: EffectivePropertyRole;
  memberCount: number;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  timezone: string | null;
  notes: string | null;
  inventoryCount: number;
  activeProjects: number;
  openAlertCount: number;
  /** Total current value of active inventory, in this property's currency. */
  totalValueCents: number;
  totalsByCurrency: Record<string, { currentValueCents: number; count: number }>;
}

export interface PropertyValueSummary {
  propertyId: string;
  currency: string;
  totalValueCents: number;
  itemCount: number;
}

export interface PortfolioTotals {
  currentValueCents: number;
  count: number;
  propertyCount: number;
}

export interface PortfolioOverview {
  properties: PropertyPortfolioSummary[];
  alerts: Alert[];
  totalsByCurrency: Record<string, PortfolioTotals>;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SEVERITY_RANK: Record<AlertSeverity, number> = { overdue: 0, warning: 1 };

function sortAlerts(alerts: Alert[]): Alert[] {
  return alerts.sort((a, b) => {
    if (SEVERITY_RANK[a.severity] !== SEVERITY_RANK[b.severity]) {
      return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    }
    if (a.dueOn && b.dueOn && a.dueOn !== b.dueOn) return a.dueOn < b.dueOn ? -1 : 1;
    if (a.dueOn && !b.dueOn) return -1;
    if (!a.dueOn && b.dueOn) return 1;
    return a.title.localeCompare(b.title);
  });
}

/**
 * Collects the household alert queue for a single property: overdue/upcoming
 * maintenance, warranty and expiry windows, low stock, and overdue loans.
 * Every query is scoped to the property so alerts never leak across homes.
 */
async function collectAlerts(propertyId: string): Promise<Alert[]> {
  const today = todayDateOnly();
  const maintenanceLimit = addDaysDateOnly(today, config.MAINTENANCE_UPCOMING_DAYS);
  const warrantyLimit = addDaysDateOnly(today, config.WARRANTY_ALERT_DAYS);
  const expiryLimit = addDaysDateOnly(today, config.EXPIRY_ALERT_DAYS);

  const [maintenanceRows, warrantyRows, expiryRows, lowStockRows, loanRows] = await Promise.all([
    db
      .select({
        id: maintenancePlans.id,
        name: maintenancePlans.name,
        itemName: items.name,
        nextDueOn: maintenancePlans.nextDueOn,
      })
      .from(maintenancePlans)
      .innerJoin(items, eq(maintenancePlans.itemId, items.id))
      .where(
        and(
          eq(maintenancePlans.propertyId, propertyId),
          eq(maintenancePlans.isActive, true),
          isNull(maintenancePlans.archivedAt),
          isNull(items.archivedAt),
          isNotNull(maintenancePlans.nextDueOn),
          lte(maintenancePlans.nextDueOn, maintenanceLimit),
        ),
      ),
    db
      .select({
        id: items.id,
        name: items.name,
        warrantyExpiresOn: items.warrantyExpiresOn,
      })
      .from(items)
      .where(
        and(
          eq(items.propertyId, propertyId),
          isNull(items.archivedAt),
          isNotNull(items.warrantyExpiresOn),
          lte(items.warrantyExpiresOn, warrantyLimit),
        ),
      ),
    db
      .select({
        id: items.id,
        name: items.name,
        expiresOn: items.expiresOn,
      })
      .from(items)
      .where(
        and(
          eq(items.propertyId, propertyId),
          isNull(items.archivedAt),
          isNotNull(items.expiresOn),
          lte(items.expiresOn, expiryLimit),
        ),
      ),
    db
      .select({
        id: items.id,
        name: items.name,
      })
      .from(items)
      .where(
        and(
          eq(items.propertyId, propertyId),
          isNull(items.archivedAt),
          isNotNull(items.reorderPoint),
          sql`${items.quantity} <= ${items.reorderPoint}`,
        ),
      ),
    db
      .select({
        id: itemLoans.id,
        borrowerName: itemLoans.borrowerName,
        dueOn: itemLoans.dueOn,
        itemName: items.name,
      })
      .from(itemLoans)
      .innerJoin(items, eq(itemLoans.itemId, items.id))
      .where(
        and(
          eq(itemLoans.propertyId, propertyId),
          isNull(itemLoans.returnedOn),
          isNull(items.archivedAt),
          isNotNull(itemLoans.dueOn),
          lte(itemLoans.dueOn, today),
        ),
      ),
  ]);

  const alerts: Alert[] = [];

  for (const row of maintenanceRows) {
    if (!row.nextDueOn) continue;
    alerts.push({
      kind: "maintenance",
      severity: row.nextDueOn < today ? "overdue" : "warning",
      entityType: "maintenance_plan",
      entityId: row.id,
      title: `${row.name} — ${row.itemName}`,
      dueOn: row.nextDueOn,
    });
  }

  for (const row of warrantyRows) {
    if (!row.warrantyExpiresOn) continue;
    alerts.push({
      kind: "warranty",
      severity: row.warrantyExpiresOn < today ? "overdue" : "warning",
      entityType: "item",
      entityId: row.id,
      title: `Warranty on ${row.name} is ending`,
      dueOn: row.warrantyExpiresOn,
    });
  }

  for (const row of expiryRows) {
    if (!row.expiresOn) continue;
    alerts.push({
      kind: "expiry",
      severity: row.expiresOn < today ? "overdue" : "warning",
      entityType: "item",
      entityId: row.id,
      title: `${row.name} is expiring`,
      dueOn: row.expiresOn,
    });
  }

  for (const row of lowStockRows) {
    alerts.push({
      kind: "low_stock",
      severity: "warning",
      entityType: "item",
      entityId: row.id,
      title: `${row.name} is running low`,
    });
  }

  for (const row of loanRows) {
    if (!row.dueOn || row.dueOn >= today) continue;
    alerts.push({
      kind: "loan",
      severity: "overdue",
      entityType: "item_loan",
      entityId: row.id,
      title: `${row.itemName} is overdue from ${row.borrowerName}`,
      dueOn: row.dueOn,
    });
  }

  return sortAlerts(alerts);
}

export async function getAlerts(actor: Actor, propertyId: string): Promise<Alert[]> {
  if (!propertyId || !UUID_PATTERN.test(propertyId)) {
    throw new NotFoundError("We couldn't find that property.");
  }
  await requirePropertyAccess(actor, propertyId, "viewer", "read");
  return collectAlerts(propertyId);
}

function parseCount(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

async function inventoryTotals(propertyId: string): Promise<{
  count: number;
  currentValueCents: number;
  purchaseCostCents: number;
}> {
  const rows = await db
    .select({
      count: sql<string>`count(*)::int`,
      currentValueCents: sql<string>`coalesce(sum(${items.currentValueCents}), 0)::bigint`,
      purchaseCostCents: sql<string>`coalesce(sum(${items.purchaseCostCents}), 0)::bigint`,
    })
    .from(items)
    .where(and(eq(items.propertyId, propertyId), isNull(items.archivedAt)));
  const row = rows[0];
  return {
    count: parseCount(row?.count),
    currentValueCents: parseCount(row?.currentValueCents),
    purchaseCostCents: parseCount(row?.purchaseCostCents),
  };
}

async function activeProjectCount(propertyId: string): Promise<number> {
  const rows = await db
    .select({ n: sql<string>`count(*)::int` })
    .from(projects)
    .where(
      and(
        eq(projects.propertyId, propertyId),
        eq(projects.status, "active"),
        isNull(projects.archivedAt),
      ),
    );
  return parseCount(rows[0]?.n);
}

async function overdueTaskCount(propertyId: string, today: string): Promise<number> {
  const rows = await db
    .select({ n: sql<string>`count(*)::int` })
    .from(tasks)
    .innerJoin(projects, eq(tasks.projectId, projects.id))
    .where(
      and(
        eq(tasks.propertyId, propertyId),
        isNull(tasks.archivedAt),
        isNull(projects.archivedAt),
        ne(tasks.status, "done"),
        isNotNull(tasks.dueDate),
        sql`${tasks.dueDate} < ${today}`,
      ),
    );
  return parseCount(rows[0]?.n);
}

async function openLoanCount(propertyId: string): Promise<number> {
  const rows = await db
    .select({ n: sql<string>`count(*)::int` })
    .from(itemLoans)
    .innerJoin(items, eq(itemLoans.itemId, items.id))
    .where(
      and(
        eq(itemLoans.propertyId, propertyId),
        isNull(itemLoans.returnedOn),
        isNull(items.archivedAt),
      ),
    );
  return parseCount(rows[0]?.n);
}

async function recentAuditFor(propertyId: string): Promise<OverviewAuditEvent[]> {
  const rows = await db
    .select({
      id: auditEvents.id,
      action: auditEvents.action,
      entityType: auditEvents.entityType,
      entityId: auditEvents.entityId,
      actorName: user.name,
      createdAt: auditEvents.createdAt,
    })
    .from(auditEvents)
    .leftJoin(user, eq(auditEvents.actorId, user.id))
    .where(eq(auditEvents.propertyId, propertyId))
    .orderBy(desc(auditEvents.createdAt))
    .limit(10);
  return rows.map((row) => ({ ...row, actorName: row.actorName ?? null }));
}

/**
 * Aggregates the property overview: inventory counts, money grouped by the
 * property's currency, projects/tasks, upkeep counts, the alert queue, and
 * its ten most recent audit events. Every query is property-scoped.
 */
export async function getOverview(actor: Actor, propertyId: string): Promise<Overview> {
  if (!propertyId || !UUID_PATTERN.test(propertyId)) {
    throw new NotFoundError("We couldn't find that property.");
  }
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const propertyRows = await db
    .select({ id: properties.id, currency: properties.currency, archivedAt: properties.archivedAt })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  const property = propertyRows[0];
  if (!property || property.archivedAt) {
    throw new NotFoundError("We couldn't find that property.");
  }

  const today = todayDateOnly();
  const [inventory, activeProjects, overdueTasks, openLoans, alerts, recentAudit] =
    await Promise.all([
      inventoryTotals(propertyId),
      activeProjectCount(propertyId),
      overdueTaskCount(propertyId, today),
      openLoanCount(propertyId),
      collectAlerts(propertyId),
      recentAuditFor(propertyId),
    ]);

  const alertsWithProperty = alerts.map((alert) => ({ ...alert, propertyId }));

  return {
    inventoryCount: inventory.count,
    currency: property.currency,
    totalValueCents: inventory.currentValueCents,
    totalsByCurrency: {
      [property.currency]: {
        count: inventory.count,
        currentValueCents: inventory.currentValueCents,
        purchaseCostCents: inventory.purchaseCostCents,
      },
    },
    activeProjects,
    overdueTasks,
    maintenanceDue: alertsWithProperty.filter((alert) => alert.kind === "maintenance").length,
    warrantiesExpiring: alertsWithProperty.filter((alert) => alert.kind === "warranty").length,
    expiringItems: alertsWithProperty.filter((alert) => alert.kind === "expiry").length,
    lowStock: alertsWithProperty.filter((alert) => alert.kind === "low_stock").length,
    openLoans,
    alerts: alertsWithProperty,
    recentAudit,
  };
}

/**
 * Current total value of a property's active inventory, in the property's
 * currency. Uses one indexed aggregate query (`items_property_idx`) so callers
 * can fetch just the total without loading the overview alerts or item rows.
 */
export async function getPropertyValue(
  actor: Actor,
  propertyId: string,
): Promise<PropertyValueSummary> {
  if (!propertyId || !UUID_PATTERN.test(propertyId)) {
    throw new NotFoundError("We couldn't find that property.");
  }
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const propertyRows = await db
    .select({ id: properties.id, currency: properties.currency, archivedAt: properties.archivedAt })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  const property = propertyRows[0];
  if (!property || property.archivedAt) {
    throw new NotFoundError("We couldn't find that property.");
  }

  const inventory = await inventoryTotals(propertyId);
  return {
    propertyId,
    currency: property.currency,
    totalValueCents: inventory.currentValueCents,
    itemCount: inventory.count,
  };
}

/**
 * Cross-property overview for the portfolio dashboard. Only properties the
 * actor can read are included; money stays grouped per currency and never
 * summed across different currencies.
 */
export async function getPortfolioOverview(actor: Actor): Promise<PortfolioOverview> {
  if (actor.token && !hasAnyReadScope(actor.token.scopes)) {
    throw new ForbiddenError("This API key can't read this property.");
  }

  const propertySummaries = await listPropertySummaries(actor);
  const allowed = actor.token?.propertyId
    ? propertySummaries.filter((summary) => summary.property.id === actor.token?.propertyId)
    : propertySummaries;

  const portfolioAlerts: Alert[] = [];
  const portfolioTotalsByCurrency: Record<string, PortfolioTotals> = {};
  const summaries: PropertyPortfolioSummary[] = [];

  for (const summary of allowed) {
    const property = summary.property;
    const [activeProjects, rawAlerts] = await Promise.all([
      activeProjectCount(property.id),
      collectAlerts(property.id),
    ]);

    const alerts = rawAlerts.map((alert) => ({
      ...alert,
      propertyId: property.id,
      propertySlug: property.slug,
      propertyName: property.name,
    }));
    portfolioAlerts.push(...alerts);

    const currency = property.currency;
    const totalsByCurrency = {
      [currency]: { currentValueCents: summary.totalValueCents, count: summary.itemCount },
    };
    summaries.push({
      id: property.id,
      slug: property.slug,
      name: property.name,
      kind: property.kind,
      currency,
      role: summary.role,
      memberCount: summary.memberCount,
      addressLine1: property.addressLine1,
      addressLine2: property.addressLine2,
      city: property.city,
      region: property.region,
      postalCode: property.postalCode,
      country: property.country,
      timezone: property.timezone,
      notes: property.notes,
      inventoryCount: summary.itemCount,
      activeProjects,
      openAlertCount: alerts.length,
      totalValueCents: summary.totalValueCents,
      totalsByCurrency,
    });

    const portfolioBucket = portfolioTotalsByCurrency[currency] ?? {
      currentValueCents: 0,
      count: 0,
      propertyCount: 0,
    };
    portfolioBucket.currentValueCents += summary.totalValueCents;
    portfolioBucket.count += summary.itemCount;
    portfolioBucket.propertyCount += 1;
    portfolioTotalsByCurrency[currency] = portfolioBucket;
  }

  return {
    properties: summaries,
    alerts: sortAlerts(portfolioAlerts),
    totalsByCurrency: portfolioTotalsByCurrency,
  };
}
