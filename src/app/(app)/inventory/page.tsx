import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { Package, Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/empty-state";
import { ExportMenu } from "@/components/import-export/export-menu";
import { ImportDialog } from "@/components/import-export/import-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ItemFilters, type InventoryView, type ItemFilterValues } from "@/components/inventory/item-filters";
import { ItemCollection } from "@/components/inventory/item-collection";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { listLocations } from "@/server/services/inventory/locations";
import { listCategories } from "@/server/services/inventory/categories";
import { listItemsForActor } from "@/server/services/inventory/items";
import { resolveReadableProperties } from "@/server/services/properties";
import { listSelectableRooms } from "@/server/services/rooms";
import { itemListQuerySchema } from "@/server/validation/items";
import type { InventoryItemRow } from "@/lib/items";
import {
  resolvePlaceRoomFilter,
  type PlaceFilterOption,
  type RoomFilterOption,
} from "@/lib/place-filter";

export const metadata = {
  title: `Inventory · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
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

async function Content({ searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const rawParams = await readSearchParams(searchParams);
  const rawRecord: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string" && first.trim() !== "") rawRecord[key] = first;
  }

  const parsedQuery = itemListQuerySchema.safeParse(rawRecord);
  const query = parsedQuery.success ? parsedQuery.data : {};
  const view: InventoryView =
    rawRecord.view === "gallery" || rawRecord.view === "location"
      ? rawRecord.view
      : "table";
  const sort = query.sort ?? "-updatedAt";

  const accessible = await resolveReadableProperties(actor);
  const selectableRooms = await listSelectableRooms(actor);
  const roomOptions: RoomFilterOption[] = selectableRooms.houses.flatMap((house) =>
    house.rooms.map((room) => ({
      id: room.id,
      name: room.name,
      propertyId: house.propertyId,
      propertyName: house.propertyName,
      propertySlug: house.propertySlug,
    })),
  );

  const resolution = resolvePlaceRoomFilter({
    propertySlug: rawRecord.place,
    roomId: rawRecord.room,
    properties: accessible,
    rooms: roomOptions,
  });
  const effectivePlace = resolution.place;
  const selectedRoom = resolution.room;

  const [baseResult, filteredResult, locationsByProperty, categoriesByProperty] =
    await Promise.all([
      listItemsForActor(actor, query),
      listItemsForActor(actor, {
        ...query,
        propertyId: effectivePlace?.id,
        roomId: selectedRoom?.id,
      }),
      Promise.all(accessible.map((property) => listLocations(actor, property.id))),
      Promise.all(accessible.map((property) => listCategories(actor, property.id))),
    ]);

  const locationRows = locationsByProperty.flat().map((location) => ({
    id: location.id,
    parentId: location.parentId,
    name: location.name,
    itemCount: location.itemCount,
    kind: location.kind ?? "other",
    notes: location.notes,
    sortOrder: location.sortOrder,
  }));
  const categoryRows = categoriesByProperty.flat().map((category) => ({
    id: category.id,
    name: category.name,
    description: category.description,
    color: category.color,
    sortOrder: category.sortOrder,
    itemCount: category.itemCount,
  }));

  const places: PlaceFilterOption[] = accessible.map((property) => ({
    id: property.id,
    slug: property.slug,
    name: property.name,
    count: baseResult.propertyCounts[property.id] ?? 0,
  }));

  const roles = await Promise.all(
    accessible.map(async (property) => ({
      id: property.id,
      role: await getEffectiveRole(actor, property.id),
    })),
  );
  const writablePropertyIds = roles
    .filter(({ role }) => role === "admin" || role === "editor" || role === "owner")
    .map(({ id }) => id);
  const writableProperties = accessible.filter((property) =>
    writablePropertyIds.includes(property.id),
  );
  const effectivePlaceWritable = effectivePlace
    ? writablePropertyIds.includes(effectivePlace.id)
    : false;
  const newItemSlug = effectivePlace
    ? effectivePlaceWritable
      ? effectivePlace.slug
      : null
    : (writableProperties[0]?.slug ?? null);
  const singlePlaceForIo =
    effectivePlace ?? (accessible.length === 1 ? accessible[0] : null);

  const filterValues: ItemFilterValues = {
    q: rawRecord.q,
    locationId: rawRecord.locationId,
    categoryId: rawRecord.categoryId,
    status: rawRecord.status,
    condition: rawRecord.condition,
    tag: rawRecord.tag,
    warrantyBefore: rawRecord.warrantyBefore,
    maintenanceDue: rawRecord.maintenanceDue,
    hasAttachments: rawRecord.hasAttachments,
    minValueCents: rawRecord.minValueCents,
    maxValueCents: rawRecord.maxValueCents,
    place: effectivePlace?.slug,
    room: selectedRoom?.id,
  };
  const hasModuleFilters = Object.values({ ...filterValues, place: undefined, room: undefined }).some(
    (value) => Boolean(value),
  );
  const showEmptyState =
    filteredResult.total === 0 &&
    !hasModuleFilters &&
    !effectivePlace &&
    !selectedRoom &&
    !resolution.invalidPlace &&
    !resolution.invalidRoom;

  const itemRows = filteredResult.rows.map(
    (row): InventoryItemRow => ({
      id: row.id,
      propertyId: row.propertyId,
      propertyName: row.propertyName,
      propertySlug: row.propertySlug,
      currency: row.currency,
      roomNames: row.roomNames,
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

  const fallbackSlug =
    effectivePlace?.slug ??
    writableProperties[0]?.slug ??
    accessible[0]?.slug ??
    "";
  const fallbackCurrency =
    (effectivePlace
      ? accessible.find((property) => property.id === effectivePlace.id)?.currency
      : null) ??
    accessible[0]?.currency ??
    "USD";

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Inventory"
        title="Everything you own"
        description="Every place you look after, in one list. Narrow by place or room when you want."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {singlePlaceForIo ? (
              <>
                <ImportDialog
                  propertyId={singlePlaceForIo.id}
                  module="items"
                  canWrite={writablePropertyIds.includes(singlePlaceForIo.id)}
                />
                <ExportMenu
                  propertyId={singlePlaceForIo.id}
                  options={[
                    { module: "items", label: "Items (CSV)" },
                    { module: "item_field_definitions", label: "Custom fields (CSV)" },
                    { module: "maintenance_plans", label: "Maintenance plans (CSV)" },
                    { module: "maintenance_logs", label: "Maintenance logs (CSV)" },
                    { module: "item_loans", label: "Loans (CSV)" },
                    { module: "item_links", label: "Related items (CSV)" },
                  ]}
                />
              </>
            ) : null}
            {newItemSlug ? (
              <Link
                href={`/p/${newItemSlug}/inventory/items/new`}
                className={buttonVariants({ className: "h-9 gap-1.5 px-3.5" })}
              >
                <Plus className="size-4" aria-hidden />
                New item
              </Link>
            ) : null}
          </div>
        }
      />

      {showEmptyState ? (
        <EmptyState
          icon={<Package className="size-5" strokeWidth={1.5} aria-hidden />}
          title="Nothing here yet"
          description="Nothing here yet — add your first item and we'll keep track of it."
          {...(newItemSlug
            ? {
                actionLabel: "New item",
                actionHref: `/p/${newItemSlug}/inventory/items/new`,
              }
            : {})}
        />
      ) : (
        <>
          <div className="mt-8">
            <ItemFilters
              key={JSON.stringify({ filterValues, view, sort })}
              currency={fallbackCurrency}
              filters={filterValues}
              view={view}
              sort={sort}
              total={filteredResult.total}
              overallTotal={baseResult.total}
              locations={locationRows}
              categories={categoryRows}
              places={places}
              rooms={roomOptions}
              selectedPlaceSlug={effectivePlace?.slug}
              selectedRoomId={selectedRoom?.id}
              invalidPlace={resolution.invalidPlace}
              invalidRoom={resolution.invalidRoom}
            />
          </div>
          <ItemCollection
            key={JSON.stringify({
              filterValues,
              view,
              sort,
              page: filteredResult.page,
              total: filteredResult.total,
            })}
            propertyId={
              effectivePlace && effectivePlaceWritable ? effectivePlace.id : null
            }
            propertySlug={fallbackSlug}
            currency={fallbackCurrency}
            view={view}
            filters={filterValues}
            sort={sort}
            page={filteredResult.page}
            limit={filteredResult.limit}
            total={filteredResult.total}
            items={itemRows}
            locations={locationRows}
            categories={categoryRows}
            canWrite={Boolean(effectivePlace && effectivePlaceWritable)}
            writablePropertyIds={writablePropertyIds}
            placeName={effectivePlace?.name ?? null}
            roomName={selectedRoom?.name ?? null}
          />
        </>
      )}
    </div>
  );
}

export default function InventoryPage({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
