import { and, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/server/db";
import {
  itemLoans,
  items,
  maintenancePlans,
} from "@/server/db/schema/inventory";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { requirePropertyAccess } from "./authorization";
import { addDaysDateOnly, todayDateOnly } from "./inventory/maintenance";

export type AlertKind = "maintenance" | "warranty" | "expiry" | "low_stock" | "loan";
export type AlertSeverity = "overdue" | "warning";

export interface Alert {
  kind: AlertKind;
  severity: AlertSeverity;
  entityType: string;
  entityId: string;
  title: string;
  dueOn?: string;
}

/**
 * Collects the household alert queue for a single property: overdue/upcoming
 * maintenance, warranty and expiry windows, low stock, and overdue loans.
 * Every query is scoped to the property so alerts never leak across homes.
 */
export async function getAlerts(actor: Actor, propertyId: string): Promise<Alert[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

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

  const severityRank: Record<AlertSeverity, number> = { overdue: 0, warning: 1 };
  alerts.sort((a, b) => {
    if (severityRank[a.severity] !== severityRank[b.severity]) {
      return severityRank[a.severity] - severityRank[b.severity];
    }
    if (a.dueOn && b.dueOn && a.dueOn !== b.dueOn) return a.dueOn < b.dueOn ? -1 : 1;
    if (a.dueOn && !b.dueOn) return -1;
    if (!a.dueOn && b.dueOn) return 1;
    return a.title.localeCompare(b.title);
  });

  return alerts;
}
