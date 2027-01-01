import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { Skeleton } from "@/components/ui/skeleton";
import { ItemDetail, type ItemDetailAuditEvent, type ItemDetailData } from "@/components/inventory/item-detail";
import type {
  MaintenanceLogRow,
  MaintenancePlanRow,
} from "@/components/maintenance/maintenance-section";
import { getSessionActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { items } from "@/server/db/schema/inventory";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { getPropertyBySlug } from "@/server/services/properties";
import { getEffectiveRole } from "@/server/services/authorization";
import { listLocations } from "@/server/services/inventory/locations";
import { listCategories } from "@/server/services/inventory/categories";
import { listFieldDefinitions } from "@/server/services/inventory/fieldDefinitions";
import { getItem } from "@/server/services/inventory/items";
import { listItemRooms } from "@/server/services/inventory/rooms";
import { listAttachments } from "@/server/services/inventory/attachments";
import { listPlans, listRecentLogs } from "@/server/services/inventory/maintenance";
import { listLoans } from "@/server/services/inventory/loans";
import { listLinks } from "@/server/services/inventory/links";
import { locationPath } from "@/lib/items";
import type { AttachmentView } from "@/lib/attachments";
import type { MaintenanceDueState } from "@/lib/maintenance";
import type { LoanRow } from "@/components/inventory/loan-section";
import type { RelatedItemLinkRow, RelatedItemOption } from "@/components/inventory/related-items";
import { DEMO_ITEM_IDS } from "@/demo/constants";

export const metadata = {
  title: `Item · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string; itemId: string }>;
}

function demoItemParams({ params }: { params: { propertySlug: string } }) {
  return (DEMO_ITEM_IDS[params.propertySlug] ?? []).map((itemId) => ({ itemId }));
}

export const generateStaticParams =
  process.env.STATIC_EXPORT === "1" ? demoItemParams : undefined;

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-6 h-40 w-full rounded-[1rem]" />
      <Skeleton className="mt-6 h-72 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug, itemId } = await params;
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch {
    notFound();
  }

  let item;
  try {
    item = await getItem(actor, itemId);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
    throw error;
  }
  if (item.propertyId !== property.id) notFound();

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  const [
    locations,
    categories,
    definitions,
    parentItems,
    attachmentRows,
    events,
    planRows,
    logRows,
    loanRows,
    linkRows,
    childRows,
    roomLinkRows,
  ] =
    await Promise.all([
      listLocations(actor, property.id),
      listCategories(actor, property.id),
      listFieldDefinitions(actor, property.id),
      db
        .select({ id: items.id, name: items.name })
        .from(items)
        .where(
          and(
            eq(items.propertyId, property.id),
            isNull(items.archivedAt),
            ne(items.id, item.id),
          ),
        )
        .orderBy(asc(items.name))
        .limit(200),
      listAttachments(actor, {
        propertyId: property.id,
        entityType: "item",
        entityId: item.id,
      }),
      db
        .select({
          id: auditEvents.id,
          action: auditEvents.action,
          actorId: auditEvents.actorId,
          createdAt: auditEvents.createdAt,
        })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.propertyId, property.id),
            eq(auditEvents.entityType, "item"),
            eq(auditEvents.entityId, item.id),
          ),
        )
        .orderBy(desc(auditEvents.createdAt))
        .limit(50),
      listPlans(actor, property.id, "all", item.id),
      listRecentLogs(actor, property.id, { itemId: item.id, limit: 25 }),
      listLoans(actor, item.id),
      listLinks(actor, item.id),
      db
        .select({ id: items.id, name: items.name, assetTag: items.assetTag })
        .from(items)
        .where(
          and(
            eq(items.propertyId, property.id),
            eq(items.parentItemId, item.id),
            isNull(items.archivedAt),
          ),
        )
        .orderBy(asc(items.name))
        .limit(200),
      listItemRooms(actor, item.id),
    ]);

  let parentItemName: string | null = null;
  let parentItemAssetTag: string | null = null;
  if (item.parentItemId) {
    const parentRows = await db
      .select({ name: items.name, assetTag: items.assetTag })
      .from(items)
      .where(eq(items.id, item.parentItemId))
      .limit(1);
    parentItemName = parentRows[0]?.name ?? null;
    parentItemAssetTag = parentRows[0]?.assetTag ?? null;
  }

  const actorIds = [...new Set(events.map((event) => event.actorId))];
  const actorRows =
    actorIds.length > 0
      ? await db
          .select({ id: user.id, name: user.name })
          .from(user)
          .where(inArray(user.id, actorIds))
      : [];
  const actorNames = new Map(actorRows.map((row) => [row.id, row.name]));
  const history: ItemDetailAuditEvent[] = events.map((event) => ({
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

  const maintenancePlans: MaintenancePlanRow[] = planRows.map((plan) => ({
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
  const maintenanceLogs: MaintenanceLogRow[] = logRows.map((log) => ({
    id: log.id,
    planId: log.planId,
    planName: log.planName,
    itemId: log.itemId,
    itemName: log.itemName,
    performedOn: log.performedOn,
    costCents: log.costCents,
    notes: log.notes,
  }));

  const loanViews: LoanRow[] = loanRows.map((loan) => ({
    id: loan.id,
    borrowerName: loan.borrowerName,
    borrowerContact: loan.borrowerContact,
    loanedOn: loan.loanedOn,
    dueOn: loan.dueOn,
    returnedOn: loan.returnedOn,
    notes: loan.notes,
  }));

  const linkViews: RelatedItemLinkRow[] = linkRows.map((link) => ({
    id: link.id,
    relation: link.relation,
    notes: link.notes,
    direction: link.direction,
    otherItemId: link.otherItemId,
    otherItemName: link.otherItemName,
    otherItemAssetTag: link.otherItemAssetTag,
  }));

  const childItems: RelatedItemOption[] = childRows.map((child) => ({
    id: child.id,
    name: child.name,
    assetTag: child.assetTag,
  }));

  const rooms = roomLinkRows.map((room) => ({
    id: room.id,
    roomId: room.roomId,
    name: room.name,
    roomType: room.roomType,
    paintColor: room.paintColor,
    paintColorHex: room.paintColorHex,
    paintBrand: room.paintBrand,
    paintFinish: room.paintFinish,
    paintCode: room.paintCode,
    notes: room.notes,
    archived: room.archived,
  }));

  const detailItem: ItemDetailData = {
    id: item.id,
    name: item.name,
    description: item.description,
    notes: item.notes,
    quantity: item.quantity,
    unit: item.unit,
    condition: item.condition,
    status: item.status,
    serialNumber: item.serialNumber,
    sku: item.sku,
    barcode: item.barcode,
    assetTag: item.assetTag,
    model: item.model,
    modelYear: item.modelYear,
    manufacturer: item.manufacturer,
    brand: item.brand,
    purchaseDate: item.purchaseDate,
    purchaseCostCents: item.purchaseCostCents,
    purchaseVendor: item.purchaseVendor,
    receiptNumber: item.receiptNumber,
    currentValueCents: item.currentValueCents,
    valuationDate: item.valuationDate,
    replacementCostCents: item.replacementCostCents,
    insuredValueCents: item.insuredValueCents,
    warrantyExpiresOn: item.warrantyExpiresOn,
    warrantyProvider: item.warrantyProvider,
    warrantyNotes: item.warrantyNotes,
    expiresOn: item.expiresOn,
    reorderPoint: item.reorderPoint,
    tags: item.tags ?? [],
    customFields: item.customFields ?? null,
    externalId: item.externalId,
    locationId: item.locationId,
    parentItemId: item.parentItemId,
    categoryId: item.categoryId,
    categoryName: categories.find((category) => category.id === item.categoryId)?.name ?? null,
    locationLabel: locationPath(locations, item.locationId),
    parentItemName,
    parentItemAssetTag,
    attachmentCount: attachmentViews.length,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };

  return (
    <ItemDetail
      propertyId={property.id}
      propertySlug={property.slug}
      currency={property.currency}
      item={detailItem}
      locations={locations.map((location) => ({ id: location.id, name: location.name }))}
      categories={categories.map((category) => ({ id: category.id, name: category.name }))}
      definitions={definitions
        .filter((definition) => definition.scope === null || definition.scope === item.type)
        .map((definition) => ({
          id: definition.id,
          key: definition.key,
          label: definition.label,
          type: definition.type,
          options: definition.options,
          required: definition.required,
        }))}
      parentOptions={parentItems}
      rooms={rooms}
      history={history}
      canWrite={canWrite}
      attachments={attachmentViews}
      maintenancePlans={maintenancePlans}
      maintenanceLogs={maintenanceLogs}
      loans={loanViews}
      links={linkViews}
      childItems={childItems}
    />
  );
}

export default function ItemDetailPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
