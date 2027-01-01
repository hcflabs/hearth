import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { Package, Plus, ShieldCheck } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { and, asc, eq, isNull } from "drizzle-orm";
import { PageHeader, EmptyState } from "@/components/empty-state";
import { ExportMenu } from "@/components/import-export/export-menu";
import { ImportDialog } from "@/components/import-export/import-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LocationTree, type LocationRow } from "@/components/inventory/location-tree";
import { CategoryManager, type CategoryRow } from "@/components/inventory/category-manager";
import {
  FieldDefinitionManager,
  type FieldDefinitionRow,
} from "@/components/inventory/field-definition-manager";
import { ItemFilters, type InventoryView, type ItemFilterValues } from "@/components/inventory/item-filters";
import { ItemCollection } from "@/components/inventory/item-collection";
import {
  MaintenanceSection,
  type MaintenanceLogRow,
  type MaintenancePlanRow,
} from "@/components/maintenance/maintenance-section";
import { getSessionActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import { items } from "@/server/db/schema/inventory";
import { getPropertyBySlug } from "@/server/services/properties";
import { getEffectiveRole } from "@/server/services/authorization";
import { listLocations } from "@/server/services/inventory/locations";
import { listCategories } from "@/server/services/inventory/categories";
import { listFieldDefinitions } from "@/server/services/inventory/fieldDefinitions";
import { listItems } from "@/server/services/inventory/items";
import { listPlans, listRecentLogs } from "@/server/services/inventory/maintenance";
import { itemListQuerySchema } from "@/server/validation/items";
import type { InventoryItemRow } from "@/lib/items";
import type { MaintenanceDueState } from "@/lib/maintenance";

export const metadata = {
  title: `Inventory · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-10 h-56 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params, searchParams }: PageProps) {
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
  const canManage = role === "admin" || role === "editor" || role === "owner";

  const rawParams = await readSearchParams(searchParams);
  const rawQuery: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string" && first.trim() !== "") rawQuery[key] = first;
  }
  const parsedQuery = itemListQuerySchema.safeParse(rawQuery);
  const query = parsedQuery.success ? parsedQuery.data : {};
  const view: InventoryView =
    rawQuery.view === "gallery" || rawQuery.view === "location" ? rawQuery.view : "table";
  const sort = query.sort ?? "-updatedAt";

  const [locations, categories, definitions, result, planRows, maintenanceItemRows, logRows] =
    await Promise.all([
    listLocations(actor, property.id),
    listCategories(actor, property.id),
    listFieldDefinitions(actor, property.id),
    listItems(actor, property.id, query),
    listPlans(actor, property.id, "all"),
    db
      .select({ id: items.id, name: items.name })
      .from(items)
      .where(and(eq(items.propertyId, property.id), isNull(items.archivedAt)))
      .orderBy(asc(items.name))
      .limit(300),
    listRecentLogs(actor, property.id, { limit: 25 }),
  ]);

  const filterValues: ItemFilterValues = {
    q: rawQuery.q,
    locationId: rawQuery.locationId,
    categoryId: rawQuery.categoryId,
    status: rawQuery.status,
    condition: rawQuery.condition,
    tag: rawQuery.tag,
    warrantyBefore: rawQuery.warrantyBefore,
    maintenanceDue: rawQuery.maintenanceDue,
    hasAttachments: rawQuery.hasAttachments,
    minValueCents: rawQuery.minValueCents,
    maxValueCents: rawQuery.maxValueCents,
  };
  const hasActiveFilters = Object.values(filterValues).some((value) => Boolean(value));

  const itemRows = result.rows.map(
    (row): InventoryItemRow => ({
      id: row.id,
      name: row.name,
      description: row.description,
      quantity: row.quantity,
      unit: row.unit,
      condition: row.condition,
      status: row.status,
      assetTag: row.assetTag,
      currentValueCents: row.currentValueCents,
      warrantyExpiresOn: row.warrantyExpiresOn,
      expiresOn: row.expiresOn,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      locationId: row.locationId,
      locationName: row.locationName,
      attachmentCount: row.attachmentCount,
      nextMaintenanceDue: row.nextMaintenanceDue,
      tags: row.tags ?? [],
      model: row.model,
      manufacturer: row.manufacturer,
    }),
  );

  const locationRows: LocationRow[] = locations.map((location) => ({
    id: location.id,
    parentId: location.parentId,
    name: location.name,
    kind: location.kind ?? "other",
    notes: location.notes,
    sortOrder: location.sortOrder,
    itemCount: location.itemCount,
  }));
  const categoryRows: CategoryRow[] = categories.map((category) => ({
    id: category.id,
    name: category.name,
    description: category.description,
    color: category.color,
    sortOrder: category.sortOrder,
    itemCount: category.itemCount,
  }));
  const definitionRows: FieldDefinitionRow[] = definitions.map((definition) => ({
    id: definition.id,
    key: definition.key,
    label: definition.label,
    type: definition.type,
    options: definition.options,
    required: definition.required,
    sortOrder: definition.sortOrder,
    scope: definition.scope,
    defaultValue: definition.defaultValue,
    validationRules: definition.validationRules,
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

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Inventory"
        title="Everything you own"
        description="Keep track of what you have, where it lives, and how it's doing."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ImportDialog propertyId={property.id} module="items" canWrite={canManage} />
            <ExportMenu
              propertyId={property.id}
              options={[
                { module: "items", label: "Items (CSV)" },
                { module: "item_field_definitions", label: "Custom fields (CSV)" },
                { module: "maintenance_plans", label: "Maintenance plans (CSV)" },
                { module: "maintenance_logs", label: "Maintenance logs (CSV)" },
                { module: "item_loans", label: "Loans (CSV)" },
                { module: "item_links", label: "Related items (CSV)" },
              ]}
            />
            {canManage ? (
              <Link
                href={`/p/${property.slug}/inventory/items/new`}
                className={buttonVariants({ className: "h-9 gap-1.5 px-3.5" })}
              >
                <Plus className="size-4" aria-hidden />
                New item
              </Link>
            ) : null}
          </div>
        }
      />

      <Tabs defaultValue="items" className="mt-8 gap-6">
        <TabsList variant="line" className="justify-start gap-6 overflow-x-auto border-b border-border p-0">
          <TabsTrigger value="items">Items</TabsTrigger>
          <TabsTrigger value="locations">Locations</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
          <TabsTrigger value="fields">Custom fields</TabsTrigger>
          <TabsTrigger value="maintenance">Maintenance</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
        </TabsList>

        <TabsContent value="items">
          {result.total === 0 && !hasActiveFilters ? (
            <EmptyState
              icon={<Package className="size-5" strokeWidth={1.5} aria-hidden />}
              title="Nothing here yet"
              description="Nothing here yet — add your first item and we'll keep track of it."
              {...(canManage
                ? { actionLabel: "New item", actionHref: `/p/${property.slug}/inventory/items/new` }
                : {})}
            />
          ) : (
            <>
              <ItemFilters
                key={JSON.stringify(filterValues)}
                currency={property.currency}
                filters={filterValues}
                view={view}
                sort={sort}
                total={result.total}
                locations={locationRows}
                categories={categoryRows}
              />
              <ItemCollection
                key={JSON.stringify({ filterValues, view, sort, page: result.page })}
                propertyId={property.id}
                propertySlug={property.slug}
                currency={property.currency}
                view={view}
                filters={filterValues}
                sort={sort}
                page={result.page}
                limit={result.limit}
                total={result.total}
                items={itemRows}
                locations={locationRows}
                categories={categoryRows}
                canWrite={canManage}
              />
            </>
          )}
        </TabsContent>

        <TabsContent value="locations">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <CardTitle>Locations</CardTitle>
              <CardDescription>
                The buildings, rooms, and containers at {property.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 py-6">
              <LocationTree
                propertyId={property.id}
                locations={locationRows}
                canManage={canManage}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="categories">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <CardTitle>Categories</CardTitle>
              <CardDescription>
                Shared buckets for grouping items at {property.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 py-6">
              <CategoryManager
                propertyId={property.id}
                categories={categoryRows}
                canManage={canManage}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="fields">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <CardTitle>Custom fields</CardTitle>
              <CardDescription>
                Extra item details that matter at {property.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 py-6">
              <FieldDefinitionManager
                propertyId={property.id}
                definitions={definitionRows}
                canManage={canManage}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="maintenance">
          <Card className="gap-0 py-0">
            <CardHeader className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 px-6 py-5">
              <div>
                <CardTitle>Maintenance</CardTitle>
                <CardDescription>
                  Plans and upkeep for the things at {property.name}.
                </CardDescription>
              </div>
              <Link
                href={`/p/${property.slug}/inventory/maintenance`}
                className="text-sm text-primary underline underline-offset-4 hover:text-primary/80"
              >
                Open maintenance page
              </Link>
            </CardHeader>
            <CardContent className="px-6 py-6">
              <MaintenanceSection
                propertyId={property.id}
                propertySlug={property.slug}
                currency={property.currency}
                plans={maintenancePlans}
                items={maintenanceItemRows}
                logs={maintenanceLogs}
                canWrite={canManage}
                showSummary
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="reports">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <CardTitle>Reports</CardTitle>
              <CardDescription>
                Calm summaries of what {property.name} holds.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 py-8">
              <div className="flex flex-col items-center rounded-[1rem] bg-muted/20 px-6 py-8 text-center ring-1 ring-foreground/10">
                <div className="flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
                  <ShieldCheck className="size-5" strokeWidth={1.5} aria-hidden />
                </div>
                <p className="mt-4 font-heading text-lg font-semibold text-foreground">
                  Valuation &amp; insurance
                </p>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                  A calm schedule of what things are worth, what&apos;s insured, and where
                  paperwork is missing — ready to print or export.
                </p>
                <Link
                  href={`/p/${property.slug}/inventory/reports`}
                  className={buttonVariants({ className: "mt-5 h-9 gap-1.5 px-4" })}
                >
                  <ShieldCheck className="size-4" aria-hidden />
                  Open report
                </Link>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function InventoryPage({ params, searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}
