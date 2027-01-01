"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Archive,
  ExternalLink,
  MoreHorizontal,
  Package,
  Paperclip,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ItemGallery } from "./item-gallery";
import type { InventoryView, ItemFilterValues } from "./item-filters";
import {
  dateToneVariant,
  formatMoney,
  formatQuantity,
  itemConditionBadgeVariant,
  itemConditionLabel,
  itemStatusBadgeVariant,
  itemStatusLabel,
  locationPath,
  maintenanceState,
  warrantyState,
  type InventoryItemRow,
  type LocationLike,
} from "@/lib/items";

export interface LocationFilterOption extends LocationLike {
  itemCount: number;
}

interface ItemTableProps {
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
  selectedIds: string[];
  canWrite: boolean;
  writablePropertyIds: string[];
  placeName?: string | null;
  roomName?: string | null;
  onToggle: (id: string, checked: boolean) => void;
  onSelectMany: (ids: string[], checked: boolean) => void;
}

function buildLocationTree(
  locations: LocationFilterOption[],
): { location: LocationFilterOption; depth: number }[] {
  const ids = new Set(locations.map((location) => location.id));
  const children = new Map<string | null, LocationFilterOption[]>();
  for (const location of locations) {
    const parentKey =
      location.parentId && ids.has(location.parentId) ? location.parentId : null;
    const bucket = children.get(parentKey) ?? [];
    bucket.push(location);
    children.set(parentKey, bucket);
  }

  const ordered: { location: LocationFilterOption; depth: number }[] = [];
  const visited = new Set<string>();
  function walk(parentId: string | null, depth: number) {
    for (const location of children.get(parentId) ?? []) {
      if (visited.has(location.id)) continue;
      visited.add(location.id);
      ordered.push({ location, depth });
      walk(location.id, depth + 1);
    }
  }
  walk(null, 0);
  return ordered;
}

export function ItemTable({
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
  selectedIds,
  canWrite,
  writablePropertyIds,
  placeName,
  roomName,
  onToggle,
  onSelectMany,
}: ItemTableProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [archiveTarget, setArchiveTarget] = useState<InventoryItemRow | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const orderedLocations = useMemo(() => buildLocationTree(locations), [locations]);

  function navigate(overrides: Record<string, string | undefined>) {
    const merged: Record<string, string | undefined> = {
      ...filters,
      view: view === "table" && !overrides.view ? undefined : (overrides.view ?? view),
      sort: sort === "-updatedAt" && !overrides.sort ? undefined : (overrides.sort ?? sort),
      page: undefined,
      ...overrides,
    };
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) {
      if (value !== undefined && value !== "") params.set(key, value);
    }
    const query = params.toString();
    router.push(`${pathname}${query ? `?${query}` : ""}`);
  }

  async function confirmArchive() {
    if (!archiveTarget) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/items/${archiveTarget.id}`, { method: "DELETE" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't archive. Try again.");
        return;
      }
      setArchiveTarget(null);
      router.refresh();
    } catch {
      setError("That didn't archive. Try again.");
    } finally {
      setPending(false);
    }
  }

  const allSelected = items.length > 0 && items.every((item) => selectedIds.includes(item.id));

  const pagination = total > limit ? (
    <div className="mt-4 flex items-center justify-between gap-3">
      <p className="text-xs text-muted-foreground">
        Showing {(page - 1) * limit + 1}–{Math.min(page * limit, total)} of {total}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-8 px-3"
          disabled={page <= 1}
          onClick={() => navigate({ page: String(page - 1) })}
        >
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-8 px-3"
          disabled={page * limit >= total}
          onClick={() => navigate({ page: String(page + 1) })}
        >
          Next
        </Button>
      </div>
    </div>
  ) : null;

  const archiveDialog = (
    <Dialog
      open={archiveTarget !== null}
      onOpenChange={(open) => {
        if (!open) {
          setArchiveTarget(null);
          setError("");
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Archive {archiveTarget?.name}?</DialogTitle>
          <DialogDescription>
            Archived items leave the list but stay in the database. You can bring it back
            later if you change your mind.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="h-9 px-3"
            onClick={() => setArchiveTarget(null)}
          >
            Keep item
          </Button>
          <Button
            type="button"
            className="h-9 px-4"
            disabled={pending}
            onClick={() => void confirmArchive()}
          >
            {pending ? "Archiving..." : "Archive item"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (items.length === 0) {
    const clearEverything = () =>
      navigate({
        q: undefined,
        locationId: undefined,
        categoryId: undefined,
        status: undefined,
        condition: undefined,
        tag: undefined,
        warrantyBefore: undefined,
        maintenanceDue: undefined,
        hasAttachments: undefined,
        minValueCents: undefined,
        maxValueCents: undefined,
        place: undefined,
        room: undefined,
      });
    const emptyCopy = roomName
      ? `No items in ${roomName}${placeName ? ` at ${placeName}` : ""}.`
      : placeName
        ? `No items in ${placeName} with those filters.`
        : "Try widening the search, or clear a filter to see more of your things.";
    return (
      <div className="mt-5 rounded-[1rem] bg-card p-10 text-center ring-1 ring-foreground/10">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <Package className="size-5" strokeWidth={1.5} aria-hidden />
        </div>
        <h3 className="mt-4 font-heading text-lg font-semibold text-foreground">
          Nothing matches those filters
        </h3>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
          {emptyCopy}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {roomName ? (
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3.5"
              onClick={() => navigate({ room: undefined })}
            >
              Clear room
            </Button>
          ) : placeName ? (
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3.5"
              onClick={() => navigate({ place: undefined, room: undefined })}
            >
              Clear place
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="h-9 px-3.5"
            onClick={clearEverything}
          >
            Show everything
          </Button>
        </div>
      </div>
    );
  }

  if (view === "gallery") {
    return (
      <div className="mt-5">
        <ItemGallery
          items={items}
          propertySlug={propertySlug}
          currency={currency}
          locations={locations}
          selectedIds={selectedIds}
          canWrite={canWrite}
          placeName={placeName}
          onToggle={onToggle}
        />
        {pagination}
        {archiveDialog}
      </div>
    );
  }

  const table = (
    <div className="overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            {canWrite ? (
              <TableHead className="h-12 w-10 px-4">
                <Checkbox
                  aria-label="Select all items"
                  checked={allSelected}
                  onCheckedChange={(checked) =>
                    onSelectMany(
                      items.map((item) => item.id),
                      Boolean(checked),
                    )
                  }
                />
              </TableHead>
            ) : null}
            <TableHead className="h-12 px-3">Item</TableHead>
            <TableHead className="h-12 px-3">Place</TableHead>
            <TableHead className="h-12 px-3">Room</TableHead>
            <TableHead className="h-12 px-3">Category</TableHead>
            <TableHead className="h-12 px-3">Location</TableHead>
            <TableHead className="h-12 px-3 text-right">Qty</TableHead>
            <TableHead className="h-12 px-3">Condition</TableHead>
            <TableHead className="h-12 px-3">Status</TableHead>
            <TableHead className="h-12 px-3 text-right">Value</TableHead>
            <TableHead className="h-12 px-3">Warranty</TableHead>
            <TableHead className="h-12 px-3">Maintenance</TableHead>
            <TableHead className="h-12 px-3">Files</TableHead>
            <TableHead className="h-12 w-10 px-3" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => {
            const warranty = warrantyState(item.warrantyExpiresOn);
            const expiry = warranty.tone === "none" ? warrantyState(item.expiresOn) : null;
            const maintenance = maintenanceState(item.nextMaintenanceDue);
            const selected = selectedIds.includes(item.id);
            const initial = item.name.trim().charAt(0).toUpperCase() || "?";
            return (
              <TableRow
                key={item.id}
                data-state={selected ? "selected" : undefined}
                className="[&>td]:py-3"
              >
                {canWrite ? (
                  <TableCell className="px-4">
                    <Checkbox
                      aria-label={`Select ${item.name}`}
                      checked={selected}
                      onCheckedChange={(checked) => onToggle(item.id, Boolean(checked))}
                    />
                  </TableCell>
                ) : null}
                <TableCell className="px-3">
                  <div className="flex items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-[0.625rem] bg-accent/70 font-heading text-sm font-semibold text-accent-foreground">
                      {initial}
                    </span>
                    <div className="min-w-0">
                      <Link
                        href={`/p/${item.propertySlug ?? propertySlug}/inventory/items/${item.id}`}
                        className="block max-w-[220px] truncate font-medium text-foreground hover:text-primary"
                      >
                        {item.name}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {item.assetTag ?? "No asset tag"}
                      </span>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="px-3 text-sm text-muted-foreground">
                  <span className="block max-w-[160px] truncate">
                    {item.propertyName ?? placeName ?? "—"}
                  </span>
                </TableCell>
                <TableCell className="px-3 text-sm text-muted-foreground">
                  <span className="block max-w-[160px] truncate">
                    {item.roomNames.length > 0 ? item.roomNames.join(", ") : "—"}
                  </span>
                </TableCell>
                <TableCell className="px-3 text-sm text-muted-foreground">
                  {item.categoryName ?? "—"}
                </TableCell>
                <TableCell className="px-3 text-sm text-muted-foreground">
                  <span className="block max-w-[200px] truncate">
                    {locationPath(locations, item.locationId) ?? "—"}
                  </span>
                </TableCell>
                <TableCell className="px-3 text-right text-sm text-foreground">
                  {formatQuantity(item.quantity)}
                  {item.unit ? (
                    <span className="text-xs text-muted-foreground"> {item.unit}</span>
                  ) : null}
                </TableCell>
                <TableCell className="px-3">
                  <Badge variant={itemConditionBadgeVariant(item.condition)}>
                    {itemConditionLabel(item.condition)}
                  </Badge>
                </TableCell>
                <TableCell className="px-3">
                  <Badge variant={itemStatusBadgeVariant(item.status)}>
                    {itemStatusLabel(item.status)}
                  </Badge>
                </TableCell>
                <TableCell className="px-3 text-right text-sm font-medium text-foreground">
                  {formatMoney(item.currentValueCents, item.currency ?? currency)}
                </TableCell>
                <TableCell className="px-3">
                  {warranty.tone !== "none" ? (
                    <Badge variant={dateToneVariant(warranty.tone)}>{warranty.label}</Badge>
                  ) : expiry && expiry.tone !== "none" ? (
                    <Badge variant={dateToneVariant(expiry.tone)}>
                      {expiry.tone === "overdue" ? "Expired" : expiry.label}
                    </Badge>
                  ) : (
                    <span className="text-sm text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="px-3">
                  {maintenance.tone !== "none" ? (
                    <Badge variant={dateToneVariant(maintenance.tone)}>
                      {maintenance.label}
                    </Badge>
                  ) : (
                    <span className="text-sm text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="px-3">
                  {item.attachmentCount > 0 ? (
                    <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                      <Paperclip className="size-3.5" aria-hidden />
                      {item.attachmentCount}
                    </span>
                  ) : (
                    <span className="text-sm text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="px-3">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className="inline-flex size-8 items-center justify-center rounded-[0.625rem] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      aria-label={`Actions for ${item.name}`}
                    >
                      <MoreHorizontal className="size-4" aria-hidden />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem
                        onClick={() =>
                          router.push(
                            `/p/${item.propertySlug ?? propertySlug}/inventory/items/${item.id}`,
                          )
                        }
                      >
                        <ExternalLink className="size-4" aria-hidden />
                        Open item
                      </DropdownMenuItem>
                      {writablePropertyIds.includes(item.propertyId) ? (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => {
                              setError("");
                              setArchiveTarget(item);
                            }}
                          >
                            <Archive className="size-4" aria-hidden />
                            Archive item
                          </DropdownMenuItem>
                        </>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );

  if (view === "location") {
    return (
      <div className="mt-5 space-y-4">
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <aside className="rounded-[1rem] bg-card p-3 ring-1 ring-foreground/10">
            <p className="px-2 pb-2 text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
              Locations
            </p>
            <button
              type="button"
              className={`flex w-full items-center justify-between rounded-[0.625rem] px-2.5 py-2 text-left text-sm transition-colors ${
                !filters.locationId
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground hover:bg-muted/60"
              }`}
              onClick={() => navigate({ locationId: undefined })}
            >
              <span>All locations</span>
              <span className="text-xs text-muted-foreground">
                {locations.reduce((sum, location) => sum + location.itemCount, 0)}
              </span>
            </button>
            <ul className="mt-1 space-y-0.5">
              {orderedLocations.map(({ location, depth }) => (
                <li key={location.id}>
                  <button
                    type="button"
                    style={{ paddingLeft: `${0.625 + depth * 0.85}rem` }}
                    className={`flex w-full items-center justify-between rounded-[0.625rem] py-2 pr-2.5 text-left text-sm transition-colors ${
                      filters.locationId === location.id
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground hover:bg-muted/60"
                    }`}
                    onClick={() => navigate({ locationId: location.id })}
                  >
                    <span className="truncate">{location.name}</span>
                    <span className="text-xs text-muted-foreground">{location.itemCount}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <div className="min-w-0">
            {filters.locationId ? (
              <p className="mb-3 text-sm text-muted-foreground">
                Showing items in{" "}
                <span className="font-medium text-foreground">
                  {locationPath(locations, filters.locationId) ?? "this location"}
                </span>{" "}
                and anything inside it.
              </p>
            ) : (
              <p className="mb-3 text-sm text-muted-foreground">
                Pick a location to narrow the list, or browse everything below.
              </p>
            )}
            {table}
          </div>
        </div>
        {pagination}
        {archiveDialog}
      </div>
    );
  }

  return (
    <div className="mt-5">
      {table}
      {pagination}
      {archiveDialog}
    </div>
  );
}
