"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Unlink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { bookletRoomTypeLabel } from "@/lib/booklets";
import {
  hasPaintDetails,
  roomPaintSummary,
  roomSwatchColor,
} from "@/lib/item-rooms";

export interface ItemRoomLinkItem {
  id: string;
  roomId: string;
  name: string;
  roomType: string;
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand: string | null;
  paintFinish: string | null;
  paintCode: string | null;
  notes: string | null;
  archived?: boolean;
}

interface SelectableRoom {
  id: string;
  name: string;
  roomType: string;
  paintColor: string | null;
  paintColorHex: string | null;
}

interface SelectableHouse {
  propertyId: string;
  propertyName: string;
  rooms: SelectableRoom[];
}

interface ItemRoomsProps {
  itemId: string;
  initialRooms: ItemRoomLinkItem[];
  canWrite: boolean;
}

const ALL_HOUSES = "__all__";

function errorMessageFrom(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "error" in body) {
    const error = (body as { error?: { message?: unknown } }).error;
    if (error && typeof error.message === "string" && error.message.trim()) {
      return error.message;
    }
  }
  return fallback;
}

function PaintSwatch({ hex }: { hex: string | null }) {
  const safeHex = roomSwatchColor(hex);
  return (
    <span
      aria-hidden
      className="inline-block size-4 shrink-0 rounded-full border border-border"
      style={safeHex ? { backgroundColor: safeHex } : undefined}
    />
  );
}

export function ItemRooms({ itemId, initialRooms, canWrite }: ItemRoomsProps) {
  const router = useRouter();
  const [rooms, setRooms] = useState<ItemRoomLinkItem[]>(initialRooms);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingUnlink, setPendingUnlink] = useState<string>("");
  const [actionError, setActionError] = useState("");
  const [pickerError, setPickerError] = useState("");

  const linkedRoomIds = useMemo(() => new Set(rooms.map((room) => room.roomId)), [rooms]);

  async function handleLink(room: SelectableRoom): Promise<boolean> {
    setPickerError("");
    try {
      const response = await fetch(`/api/v1/items/${itemId}/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId: room.id }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setPickerError(errorMessageFrom(body, "That room couldn't be linked. Try again."));
        return false;
      }
      const linked = (body as { room?: ItemRoomLinkItem }).room;
      if (linked) {
        setRooms((previous) =>
          previous.some((existing) => existing.roomId === linked.roomId)
            ? previous
            : [...previous, linked],
        );
      }
      setPickerOpen(false);
      router.refresh();
      return true;
    } catch {
      setPickerError("That room couldn't be linked. Try again.");
      return false;
    }
  }

  async function handleUnlink(linkId: string): Promise<void> {
    setActionError("");
    setPendingUnlink(linkId);
    try {
      const response = await fetch(`/api/v1/items/${itemId}/rooms/${linkId}`, {
        method: "DELETE",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setActionError(errorMessageFrom(body, "That room couldn't be removed. Try again."));
        return;
      }
      setRooms((previous) => previous.filter((room) => room.id !== linkId));
      router.refresh();
    } catch {
      setActionError("That room couldn't be removed. Try again.");
    } finally {
      setPendingUnlink("");
    }
  }

  return (
    <section className="rounded-[1rem] bg-card p-4 ring-1 ring-foreground/10 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-base font-semibold text-foreground">Design room</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Pull the room from this home&apos;s design catalog so paint and finish details stay
            linked to the item.
          </p>
        </div>
        {canWrite ? (
          <Button
            type="button"
            variant="outline"
            className="h-9 gap-1.5 px-3"
            onClick={() => {
              setPickerError("");
              setPickerOpen(true);
            }}
          >
            <Link2 className="size-4" aria-hidden />
            Choose a room
          </Button>
        ) : null}
      </div>

      {actionError ? (
        <p role="alert" className="mt-3 rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {actionError}
        </p>
      ) : null}

      {rooms.length === 0 ? (
        <p className="mt-4 rounded-[0.75rem] bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          No catalog room is linked yet. Choose a room to see its paint and finish record here.
        </p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {rooms.map((room) => (
            <li key={room.id} className="rounded-[0.75rem] bg-background/60 p-4 ring-1 ring-border/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">{room.name}</span>
                    <Badge variant="outline">{bookletRoomTypeLabel(room.roomType)}</Badge>
                    {room.archived ? <Badge variant="outline">Archived</Badge> : null}
                  </div>
                  {canWrite ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-8 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
                      disabled={pendingUnlink === room.id}
                      onClick={() => void handleUnlink(room.id)}
                    >
                      <Unlink className="size-3.5" aria-hidden />
                      {pendingUnlink === room.id ? "Removing..." : "Unlink"}
                    </Button>
                  ) : null}
                </div>

                {hasPaintDetails(room) ? (
                  <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
                    <div className="flex items-center gap-2">
                      <dt className="text-muted-foreground">Paint</dt>
                      <dd className="flex items-center gap-2 text-foreground">
                        <PaintSwatch hex={room.paintColorHex} />
                        {roomPaintSummary(room)}
                      </dd>
                    </div>
                    {room.paintBrand ? (
                      <div className="flex gap-2">
                        <dt className="text-muted-foreground">Brand</dt>
                        <dd className="text-foreground">{room.paintBrand}</dd>
                      </div>
                    ) : null}
                    {room.paintFinish ? (
                      <div className="flex gap-2">
                        <dt className="text-muted-foreground">Finish</dt>
                        <dd className="text-foreground">{room.paintFinish}</dd>
                      </div>
                    ) : null}
                    {room.paintCode ? (
                      <div className="flex gap-2">
                        <dt className="text-muted-foreground">Code</dt>
                        <dd className="text-foreground">{room.paintCode}</dd>
                      </div>
                    ) : null}
                  </dl>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">
                    No paint or finish details recorded for this room yet.
                  </p>
                )}

                {room.notes ? (
                  <p className="mt-3 text-sm text-muted-foreground">{room.notes}</p>
                ) : null}
            </li>
          ))}
        </ul>
      )}

      <RoomPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        linkedRoomIds={linkedRoomIds}
        error={pickerError}
        onLink={handleLink}
      />
    </section>
  );
}

function RoomPickerDialog({
  open,
  onOpenChange,
  linkedRoomIds,
  error,
  onLink,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  linkedRoomIds: Set<string>;
  error: string;
  onLink: (room: SelectableRoom) => Promise<boolean>;
}) {
  const [houseId, setHouseId] = useState(ALL_HOUSES);
  const [query, setQuery] = useState("");
  const [houseOptions, setHouseOptions] = useState<
    { propertyId: string; propertyName: string }[]
  >([]);
  const [houses, setHouses] = useState<SelectableHouse[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [pendingRoomId, setPendingRoomId] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/v1/rooms/selectable", { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as { houses?: SelectableHouse[] };
        if (cancelled) return;
        setHouseOptions(
          (body.houses ?? []).map((house) => ({
            propertyId: house.propertyId,
            propertyName: house.propertyName,
          })),
        );
      } catch {
        // House options are best-effort; the unfiltered results still list houses.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      setLoading(true);
      setLoadError("");
      const params = new URLSearchParams();
      if (houseId !== ALL_HOUSES) params.set("propertyId", houseId);
      const trimmed = query.trim();
      if (trimmed) params.set("search", trimmed);
      const suffix = params.toString() ? `?${params.toString()}` : "";
      try {
        const response = await fetch(`/api/v1/rooms/selectable${suffix}`, { cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (!response.ok) {
          setHouses([]);
          setLoadError(
            errorMessageFrom(body, "We couldn't load catalog rooms right now. Try again."),
          );
          return;
        }
        setHouses((body as { houses?: SelectableHouse[] }).houses ?? []);
      } catch {
        if (!cancelled) {
          setHouses([]);
          setLoadError("We couldn't load catalog rooms right now. Try again.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, trimmedDelay(query));

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, houseId, query]);

  const houseSelectItems = useMemo(
    () => [
      { value: ALL_HOUSES, label: "All houses" },
      ...houseOptions.map((house) => ({
        value: house.propertyId,
        label: house.propertyName,
      })),
    ],
    [houseOptions],
  );

  const visibleHouses = houses.filter((house) => house.rooms.length > 0);

  async function choose(room: SelectableRoom) {
    setPendingRoomId(room.id);
    try {
      await onLink(room);
    } finally {
      setPendingRoomId("");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Choose a catalog room</DialogTitle>
          <DialogDescription>
            Search this household&apos;s rooms by house or name. Only active rooms you can
            open are listed.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="room-picker-house">House</Label>
            <Select
              items={houseSelectItems}
              value={houseId}
              onValueChange={(value) => {
                if (typeof value === "string") setHouseId(value);
              }}
            >
              <SelectTrigger id="room-picker-house" className="mt-1.5 h-9 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {houseSelectItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="room-picker-search">Search rooms</Label>
            <Input
              id="room-picker-search"
              type="search"
              value={query}
              placeholder="Kitchen, sage..."
              className="mt-1.5 h-9"
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>

        {error ? (
          <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {loadError ? (
          <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {loadError}
          </p>
        ) : null}

        {loading ? (
          <p className="text-sm text-muted-foreground">Looking through the catalog...</p>
        ) : visibleHouses.length === 0 ? (
          <p className="rounded-[0.75rem] bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
            No catalog rooms match. Add rooms in the room design catalog, or clear the search.
          </p>
        ) : (
          <div className="space-y-4">
            {visibleHouses.map((house) => (
              <section key={house.propertyId}>
                <h3 className="font-heading text-sm font-semibold text-foreground">
                  {house.propertyName}
                </h3>
                <ul className="mt-2 divide-y divide-border/70 rounded-[0.75rem] ring-1 ring-border/70">
                  {house.rooms.map((room) => {
                    const linked = linkedRoomIds.has(room.id);
                    return (
                      <li key={room.id}>
                        <button
                          type="button"
                          disabled={linked || pendingRoomId === room.id}
                          className="flex w-full flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 disabled:cursor-default disabled:hover:bg-transparent"
                          onClick={() => void choose(room)}
                        >
                          <span className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="font-medium text-foreground">{room.name}</span>
                            <span className="text-xs text-muted-foreground">
                              {bookletRoomTypeLabel(room.roomType)}
                            </span>
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <PaintSwatch hex={room.paintColorHex} />
                              {roomPaintSummary(room)}
                            </span>
                          </span>
                          {linked ? (
                            <Badge variant="outline">Already linked</Badge>
                          ) : (
                            <span className="text-xs font-medium text-primary">
                              {pendingRoomId === room.id ? "Linking..." : "Link room"}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" className="h-9 px-3" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function trimmedDelay(query: string): number {
  return query.trim() ? 200 : 0;
}
