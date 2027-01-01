"use client";

import Link from "next/link";
import { ImageIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  formatMoney,
  formatQuantity,
  itemConditionBadgeVariant,
  itemConditionLabel,
  itemStatusBadgeVariant,
  itemStatusLabel,
  locationPath,
  maintenanceState,
  dateToneVariant,
  warrantyState,
  type InventoryItemRow,
  type LocationLike,
} from "@/lib/items";

interface ItemGalleryProps {
  items: InventoryItemRow[];
  propertySlug: string;
  currency: string;
  locations: LocationLike[];
  selectedIds: string[];
  canWrite: boolean;
  placeName?: string | null;
  onToggle: (id: string, checked: boolean) => void;
}

export function ItemGallery({
  items,
  propertySlug,
  currency,
  locations,
  selectedIds,
  canWrite,
  placeName,
  onToggle,
}: ItemGalleryProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => {
        const warranty = warrantyState(item.warrantyExpiresOn);
        const maintenance = maintenanceState(item.nextMaintenanceDue);
        const selected = selectedIds.includes(item.id);
        return (
          <article
            key={item.id}
            className={`group overflow-hidden rounded-[1rem] bg-card ring-1 transition-colors ${
              selected ? "ring-primary/40" : "ring-foreground/10 hover:ring-foreground/20"
            }`}
          >
            <div className="relative flex h-36 items-center justify-center bg-gradient-to-br from-accent/70 via-muted/60 to-secondary/60">
              <ImageIcon className="size-8 text-muted-foreground/60" strokeWidth={1.4} aria-hidden />
              {canWrite ? (
                <span className="absolute top-3 left-3 rounded-md bg-card/80 p-1 shadow-sm">
                  <Checkbox
                    aria-label={`Select ${item.name}`}
                    checked={selected}
                    onCheckedChange={(checked) => onToggle(item.id, Boolean(checked))}
                  />
                </span>
              ) : null}
              <span className="absolute top-3 right-3">
                <Badge variant={itemStatusBadgeVariant(item.status)}>
                  {itemStatusLabel(item.status)}
                </Badge>
              </span>
            </div>
            <div className="space-y-3 p-4">
              <div className="min-w-0">
                <Link
                  href={`/p/${item.propertySlug ?? propertySlug}/inventory/items/${item.id}`}
                  className="block truncate font-heading text-lg font-semibold text-foreground hover:text-primary"
                >
                  {item.name}
                </Link>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {item.propertyName ?? placeName ?? "Unknown place"}
                  {" · "}
                  {locationPath(locations, item.locationId) ?? "No location yet"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={itemConditionBadgeVariant(item.condition)}>
                  {itemConditionLabel(item.condition)}
                </Badge>
                {warranty.tone !== "none" ? (
                  <Badge variant={dateToneVariant(warranty.tone)}>{warranty.label}</Badge>
                ) : null}
                {maintenance.tone !== "none" ? (
                  <Badge variant={dateToneVariant(maintenance.tone)}>
                    {maintenance.tone === "active" ? "Maintenance scheduled" : `Maintenance ${maintenance.label.toLowerCase()}`}
                  </Badge>
                ) : null}
              </div>
              <div className="flex items-end justify-between border-t border-border/70 pt-3">
                <div className="text-xs text-muted-foreground">
                  Qty {formatQuantity(item.quantity)}
                  {item.unit ? ` ${item.unit}` : ""}
                </div>
                <div className="text-right font-heading text-base font-semibold text-foreground">
                  {formatMoney(item.currentValueCents, item.currency ?? currency)}
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
