"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BulkActionBar } from "./bulk-action-bar";
import { ItemTable, type LocationFilterOption } from "./item-table";
import type { InventoryView, ItemFilterValues } from "./item-filters";
import type { InventoryItemRow } from "@/lib/items";

interface ItemCollectionProps {
  propertyId: string | null;
  propertySlug: string;
  currency: string;
  view: InventoryView;
  filters: ItemFilterValues;
  sort: string;
  page: number;
  limit: number;
  total: number;
  items: InventoryItemRow[];
  locations: LocationFilterOption[];
  categories: { id: string; name: string }[];
  canWrite: boolean;
  writablePropertyIds: string[];
  placeName?: string | null;
  roomName?: string | null;
}

export function ItemCollection({
  propertyId,
  propertySlug,
  currency,
  view,
  filters,
  sort,
  page,
  limit,
  total,
  items,
  locations,
  categories,
  canWrite,
  writablePropertyIds,
  placeName,
  roomName,
}: ItemCollectionProps) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const visible = new Set(items.map((item) => item.id));
  const activeSelection = selectedIds.filter((id) => visible.has(id));

  function toggle(id: string, checked: boolean) {
    setSelectedIds((current) =>
      checked ? [...new Set([...current, id])] : current.filter((itemId) => itemId !== id),
    );
  }

  function selectMany(ids: string[], checked: boolean) {
    setSelectedIds((current) => {
      if (checked) return [...new Set([...current, ...ids])];
      const drop = new Set(ids);
      return current.filter((id) => !drop.has(id));
    });
  }

  return (
    <div>
      <ItemTable
        propertySlug={propertySlug}
        currency={currency}
        view={view}
        filters={filters}
        sort={sort}
        page={page}
        limit={limit}
        total={total}
        items={items}
        locations={locations}
        selectedIds={activeSelection}
        canWrite={canWrite}
        writablePropertyIds={writablePropertyIds}
        placeName={placeName}
        roomName={roomName}
        onToggle={toggle}
        onSelectMany={selectMany}
      />
      {canWrite && propertyId ? (
        <BulkActionBar
          propertyId={propertyId}
          selectedIds={activeSelection}
          locations={locations.map((location) => ({ id: location.id, name: location.name }))}
          categories={categories}
          onClear={() => setSelectedIds([])}
          onDone={() => router.refresh()}
        />
      ) : null}
    </div>
  );
}
