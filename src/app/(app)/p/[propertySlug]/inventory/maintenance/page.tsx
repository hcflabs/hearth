import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { asc, and, eq, isNull } from "drizzle-orm";
import { PageHeader } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MaintenanceSection,
  type MaintenanceLogRow,
  type MaintenancePlanRow,
} from "@/components/maintenance/maintenance-section";
import { getSessionActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import { items } from "@/server/db/schema/inventory";
import { getEffectiveRole } from "@/server/services/authorization";
import { getPropertyBySlug } from "@/server/services/properties";
import { listPlans, listRecentLogs } from "@/server/services/inventory/maintenance";
import type { MaintenanceDueState } from "@/lib/maintenance";

export const metadata = {
  title: `Maintenance · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-10 h-56 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug } = await params;
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch {
    notFound();
  }

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  const [planRows, itemRows, logRows] = await Promise.all([
    listPlans(actor, property.id, "all"),
    db
      .select({ id: items.id, name: items.name })
      .from(items)
      .where(and(eq(items.propertyId, property.id), isNull(items.archivedAt)))
      .orderBy(asc(items.name))
      .limit(300),
    listRecentLogs(actor, property.id, { limit: 50 }),
  ]);

  const plans: MaintenancePlanRow[] = planRows.map((plan) => ({
    id: plan.id,
    itemId: plan.itemId,
    itemName: plan.itemName,
    name: plan.name,
    triggerType: plan.triggerType,
    instructions: plan.instructions,
    partsNeeded: plan.partsNeeded ?? null,
    provider: plan.provider,
    contact: plan.contact,
    intervalValue: plan.intervalValue,
    intervalUnit: plan.intervalUnit,
    lastPerformedOn: plan.lastPerformedOn,
    nextDueOn: plan.nextDueOn,
    estimatedCostCents: plan.estimatedCostCents,
    isActive: plan.isActive,
    dueState: plan.dueState as MaintenanceDueState,
  }));

  const logs: MaintenanceLogRow[] = logRows.map((log) => ({
    id: log.id,
    planId: log.planId,
    planName: log.planName,
    itemId: log.itemId,
    itemName: log.itemName,
    performedOn: log.performedOn,
    costCents: log.costCents,
    notes: log.notes,
  }));

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="mb-6">
        <Link
          href={`/p/${property.slug}/inventory`}
          className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          ← Back to inventory
        </Link>
      </div>

      <PageHeader
        eyebrow="Inventory"
        title={`Upkeep at ${property.name}`}
        description="Recurring care for the things at this property — what's due, what's done, and what's next."
      />

      <div className="mt-8">
        <MaintenanceSection
          propertyId={property.id}
          propertySlug={property.slug}
          currency={property.currency}
          plans={plans}
          items={itemRows}
          logs={logs}
          canWrite={canWrite}
          showSummary
        />
      </div>
    </div>
  );
}

export default function MaintenancePage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
