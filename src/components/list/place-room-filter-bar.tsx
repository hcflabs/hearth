"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Check, ChevronDown, Home, ListFilter, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import {
  formatFilterCountLabel,
  placeSelectionState,
  roomSelectionState,
  type PlaceFilterOption,
  type RoomFilterOption,
} from "@/lib/place-filter";

export interface PlaceRoomFilterBarProps {
  places: PlaceFilterOption[];
  rooms: RoomFilterOption[];
  selectedPlaceSlug?: string | null;
  selectedRoomId?: string | null;
  total: number;
  overallTotal: number;
  noun: "item" | "project";
  onNavigate: (updates: { place?: string; room?: string }) => void;
  invalidPlace?: boolean;
  invalidRoom?: boolean;
}

const TRIGGER_CLASS = cn(
  buttonVariants({ variant: "outline", size: "sm" }),
  "h-8 gap-1.5 rounded-[0.625rem] border-border/80 bg-card px-2.5 text-muted-foreground",
);

function OptionRow({
  children,
  selected,
  onSelect,
  ariaLabel,
}: {
  children: ReactNode;
  selected: boolean;
  onSelect: () => void;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={ariaLabel}
      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent"
    >
      <span className="min-w-0 truncate">{children}</span>
      {selected ? (
        <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
      ) : null}
    </button>
  );
}

function PlacePopover({
  places,
  selectedPlaceSlug,
  onSelect,
}: {
  places: PlaceFilterOption[];
  selectedPlaceSlug: string | null;
  onSelect: (place: PlaceFilterOption | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = places.find((place) => place.slug === selectedPlaceSlug);
  const showSearch = places.length > 6;
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return places;
    return places.filter((place) => place.name.toLowerCase().includes(needle));
  }, [places, query]);

  function choose(place: PlaceFilterOption | null) {
    setOpen(false);
    setQuery("");
    onSelect(place);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger
        className={TRIGGER_CLASS}
        aria-label={`Place: ${selected ? selected.name : "Any place"}`}
      >
        <Home className="size-3.5" strokeWidth={1.5} aria-hidden />
        <span className="max-w-40 truncate">
          {selected ? `Place: ${selected.name}` : "Place: Any place"}
        </span>
        <ChevronDown className="size-3" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-2 p-2">
        <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">
          Narrow by place
        </p>
        {showSearch ? (
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a place"
              aria-label="Find a place"
              className="h-8 pl-7 text-sm"
            />
          </div>
        ) : null}
        <div className="max-h-64 overflow-y-auto">
          <OptionRow selected={!selectedPlaceSlug} onSelect={() => choose(null)}>
            Any place
          </OptionRow>
          {filtered.map((place) => (
            <OptionRow
              key={place.id}
              selected={selectedPlaceSlug === place.slug}
              onSelect={() => choose(place)}
              ariaLabel={`Place: ${place.name}`}
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span className="truncate">{place.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {place.count}
                </span>
              </span>
            </OptionRow>
          ))}
          {filtered.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">
              No places match that name.
            </p>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function RoomPopover({
  rooms,
  selectedPlaceSlug,
  selectedRoomId,
  onSelect,
}: {
  rooms: RoomFilterOption[];
  selectedPlaceSlug: string | null;
  selectedRoomId: string | null;
  onSelect: (room: RoomFilterOption | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = rooms.find((room) => room.id === selectedRoomId);
  const eligible = selectedPlaceSlug
    ? rooms.filter((room) => room.propertySlug === selectedPlaceSlug)
    : rooms;
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return eligible;
    return eligible.filter(
      (room) =>
        room.name.toLowerCase().includes(needle) ||
        room.propertyName.toLowerCase().includes(needle),
    );
  }, [eligible, query]);
  const grouped = useMemo(() => {
    const groups = new Map<string, { propertyName: string; rooms: RoomFilterOption[] }>();
    for (const room of filtered) {
      const bucket = groups.get(room.propertyId) ?? {
        propertyName: room.propertyName,
        rooms: [],
      };
      bucket.rooms.push(room);
      groups.set(room.propertyId, bucket);
    }
    return [...groups.values()];
  }, [filtered]);

  function choose(room: RoomFilterOption | null) {
    setOpen(false);
    setQuery("");
    onSelect(room);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger
        className={TRIGGER_CLASS}
        aria-label={`Room: ${selected ? selected.name : "Any room"}`}
      >
        <ListFilter className="size-3.5" strokeWidth={1.5} aria-hidden />
        <span className="max-w-40 truncate">
          {selected ? `Room: ${selected.name}` : "Room: Any room"}
        </span>
        <ChevronDown className="size-3" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-2 p-2">
        <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">
          Narrow by room
        </p>
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a room"
            aria-label="Find a room"
            className="h-8 pl-7 text-sm"
          />
        </div>
        <div className="max-h-64 overflow-y-auto">
          <OptionRow selected={!selectedRoomId} onSelect={() => choose(null)}>
            Any room
          </OptionRow>
          {grouped.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">
              {selectedPlaceSlug
                ? "No rooms in this place yet."
                : "No rooms match that name."}
            </p>
          ) : (
            grouped.map((group) => (
              <div key={group.propertyName} className="pt-1">
                <p className="px-2 py-1 text-[0.65rem] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                  {group.propertyName}
                </p>
                {group.rooms.map((room) => (
                  <OptionRow
                    key={room.id}
                    selected={selectedRoomId === room.id}
                    onSelect={() => choose(room)}
                    ariaLabel={`Room: ${room.name} at ${room.propertyName}`}
                  >
                    {room.name}
                  </OptionRow>
                ))}
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Optional Place/Room narrowing controls for unified list pages. Renders
 * popovers on desktop and a bottom filter sheet on small screens, plus the
 * count line, removable chips, and a Clear all action.
 */
export function PlaceRoomFilterBar({
  places,
  rooms,
  selectedPlaceSlug,
  selectedRoomId,
  total,
  overallTotal,
  noun,
  onNavigate,
  invalidPlace = false,
  invalidRoom = false,
}: PlaceRoomFilterBarProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const selectedPlace = places.find((place) => place.slug === selectedPlaceSlug);
  const selectedRoom = rooms.find((room) => room.id === selectedRoomId);
  const activeFilterCount = (selectedPlaceSlug ? 1 : 0) + (selectedRoomId ? 1 : 0);
  const isFiltered = activeFilterCount > 0;
  const countLabel = formatFilterCountLabel({
    total,
    overallTotal,
    noun,
    placeCount: places.length,
    isFiltered,
  });

  function handlePlace(place: PlaceFilterOption | null) {
    onNavigate(placeSelectionState(selectedPlaceSlug, place?.slug));
  }

  function handleRoom(room: RoomFilterOption | null) {
    if (!room) {
      onNavigate({ room: undefined });
      return;
    }
    onNavigate(roomSelectionState(room));
  }

  function clearPlaceAndRoom() {
    setSheetOpen(false);
    onNavigate({ place: undefined, room: undefined });
  }

  function clearRoom() {
    onNavigate({ room: undefined });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
        <div className="hidden items-center gap-2 sm:flex">
          <PlacePopover
            places={places}
            selectedPlaceSlug={selectedPlaceSlug ?? null}
            onSelect={handlePlace}
          />
          <RoomPopover
            rooms={rooms}
            selectedPlaceSlug={selectedPlaceSlug ?? null}
            selectedRoomId={selectedRoomId ?? null}
            onSelect={handleRoom}
          />
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setSheetOpen(true)}
          className="h-8 gap-1.5 rounded-[0.625rem] border-border/80 bg-card px-2.5 text-muted-foreground sm:hidden"
          aria-label={
            activeFilterCount > 0
              ? `Filters, ${activeFilterCount} active`
              : "Filters"
          }
        >
          <ListFilter className="size-3.5" strokeWidth={1.5} aria-hidden />
          Filters
          {activeFilterCount > 0 ? (
            <Badge variant="secondary" className="ml-1 px-1.5 py-0 text-[0.65rem]">
              {activeFilterCount}
            </Badge>
          ) : null}
        </Button>

        <div
          className="order-last w-full text-xs text-muted-foreground sm:order-none sm:ml-auto sm:w-auto sm:text-right"
          aria-live="polite"
        >
          {countLabel}
        </div>
      </div>

      {invalidPlace || invalidRoom ? (
        <p className="text-xs text-muted-foreground">
          {invalidPlace
            ? "That place wasn't found, so we're showing everything."
            : "That room wasn't found, so we left the room filter off."}
        </p>
      ) : null}

      {selectedPlace || selectedRoom ? (
        <div className="flex flex-wrap items-center gap-2">
          {selectedPlace ? (
            <button
              type="button"
              onClick={() => handlePlace(null)}
              aria-label={`Remove Place: ${selectedPlace.name}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground outline-none transition-colors hover:bg-accent/80 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Home className="size-3" strokeWidth={1.5} aria-hidden />
              {selectedPlace.name}
              <X className="size-3" aria-hidden />
            </button>
          ) : null}
          {selectedRoom ? (
            <button
              type="button"
              onClick={clearRoom}
              aria-label={`Remove Room: ${selectedRoom.name}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground outline-none transition-colors hover:bg-accent/80 focus-visible:ring-2 focus-visible:ring-ring"
            >
              {selectedRoom.name}
              <X className="size-3" aria-hidden />
            </button>
          ) : null}
          <button
            type="button"
            onClick={clearPlaceAndRoom}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            Clear all
          </button>
        </div>
      ) : null}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Filters</SheetTitle>
            <SheetDescription>
              Narrow the list to one place, one room, or both.
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-4 px-4 pb-4">
            <div>
              <p className="pb-1 text-xs font-medium text-muted-foreground">
                Place
              </p>
              <div className="rounded-xl border border-border/70 p-1">
                <OptionRow
                  selected={!selectedPlaceSlug}
                  onSelect={() => {
                    handlePlace(null);
                    setSheetOpen(false);
                  }}
                >
                  Any place
                </OptionRow>
                {places.map((place) => (
                  <OptionRow
                    key={place.id}
                    selected={selectedPlaceSlug === place.slug}
                    onSelect={() => {
                      handlePlace(place);
                      setSheetOpen(false);
                    }}
                    ariaLabel={`Place: ${place.name}`}
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="truncate">{place.name}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {place.count}
                      </span>
                    </span>
                  </OptionRow>
                ))}
              </div>
            </div>
            <div>
              <p className="pb-1 text-xs font-medium text-muted-foreground">
                Room
              </p>
              <div className="rounded-xl border border-border/70 p-1">
                <OptionRow
                  selected={!selectedRoomId}
                  onSelect={() => {
                    handleRoom(null);
                    setSheetOpen(false);
                  }}
                >
                  Any room
                </OptionRow>
                {rooms
                  .filter(
                    (room) =>
                      !selectedPlaceSlug ||
                      room.propertySlug === selectedPlaceSlug,
                  )
                  .map((room) => (
                    <OptionRow
                      key={room.id}
                      selected={selectedRoomId === room.id}
                      onSelect={() => {
                        handleRoom(room);
                        setSheetOpen(false);
                      }}
                      ariaLabel={`Room: ${room.name} at ${room.propertyName}`}
                    >
                      {room.name}
                    </OptionRow>
                  ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearPlaceAndRoom}
              >
                Show everything
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setSheetOpen(false)}
              >
                Done
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
