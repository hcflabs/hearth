"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ImageIcon, Palette, Plus, Search, X } from "lucide-react";
import { PageHeader } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { formatUtcDate } from "@/lib/date-format";
import {
  describeRoomsError,
  listRoomCards,
  type RoomCatalogCard,
} from "@/lib/rooms-ui/api";
import { paintSummary, roomMediaSrc, roomTypeLabel, ROOM_TYPE_OPTIONS } from "@/lib/rooms-ui/format";
import type { RoomType } from "@/lib/rooms-ui/types";
import { RoomForm } from "./room-form";
import { RoomFormDialog, SectionError } from "./ui";

const ALL_TYPES = "__all__";

export interface HouseOption {
  id: string;
  slug: string;
  name: string;
}

interface RoomCatalogProps {
  propertyId: string;
  propertySlug: string;
  propertyName: string;
  canWrite: boolean;
  houses: HouseOption[];
}

function CatalogLoadingGrid() {
  return (
    <div
      role="status"
      aria-label="Loading rooms"
      className="mt-8 columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4"
    >
      {[0, 1, 2, 3, 4, 5, 6, 7].map((item) => (
        <div
          key={item}
          className="mb-4 break-inside-avoid overflow-hidden rounded-[1rem] bg-card ring-1 ring-foreground/10"
        >
          <Skeleton className={`w-full rounded-none ${item % 3 === 0 ? "h-64" : "h-44"}`} />
          <div className="space-y-2 p-4">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-3 w-40" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function RoomCard({ room, propertySlug }: { room: RoomCatalogCard; propertySlug: string }) {
  const paint = paintSummary(room);
  const paintHex = /^#[0-9a-fA-F]{6}$/.test(room.paintColorHex ?? "") ? room.paintColorHex : null;
  const cover = roomMediaSrc(room.coverUrl);
  const stats: string[] = [];
  if (room.counts.inspiration > 0) stats.push(`${room.counts.inspiration} inspiration`);
  if (room.counts.other > 0) stats.push(`${room.counts.other} photo${room.counts.other === 1 ? "" : "s"}`);
  if (room.counts.entries > 0) stats.push(`${room.counts.entries} idea${room.counts.entries === 1 ? "" : "s"}`);
  if (room.counts.links > 0) stats.push(`${room.counts.links} link${room.counts.links === 1 ? "" : "s"}`);

  return (
    <li className="mb-4 break-inside-avoid">
      <Link
        href={`/p/${propertySlug}/rooms/${room.id}`}
        className="group block overflow-hidden rounded-[1rem] bg-card ring-1 ring-foreground/10 transition-shadow hover:shadow-md hover:ring-foreground/25 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- authenticated room photo bytes cannot use the next/image optimizer
          <img
            src={cover}
            alt=""
            loading="lazy"
            className="w-full bg-muted/40 object-cover transition-transform duration-200 group-hover:scale-[1.015]"
          />
        ) : (
          <div
            className="flex aspect-[4/3] w-full items-center justify-center"
            style={
              paintHex
                ? { backgroundColor: paintHex }
                : undefined
            }
          >
            {paintHex ? (
              <Palette className="size-9 text-foreground/40" strokeWidth={1.4} aria-hidden />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-accent/60 via-muted/50 to-secondary/50">
                <ImageIcon className="size-9 text-muted-foreground/50" strokeWidth={1.4} aria-hidden />
              </div>
            )}
          </div>
        )}
        <div className="space-y-2 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{roomTypeLabel(room.roomType)}</Badge>
          </div>
          <h2 className="font-heading text-lg font-semibold leading-snug text-foreground">
            {room.name}
          </h2>
          {paint ? (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              {paintHex ? (
                <span
                  aria-hidden
                  className="mt-1 size-3 shrink-0 rounded-full ring-1 ring-foreground/15"
                  style={{ backgroundColor: paintHex }}
                />
              ) : null}
              <span className="line-clamp-2">{paint}</span>
            </p>
          ) : null}
          {stats.length > 0 ? (
            <p className="text-xs text-muted-foreground">{stats.join(" · ")}</p>
          ) : null}
          <p className="text-xs text-muted-foreground/80">Updated {formatUtcDate(room.updatedAt)}</p>
        </div>
      </Link>
    </li>
  );
}

export function RoomCatalog({
  propertyId,
  propertySlug,
  propertyName,
  canWrite,
  houses,
}: RoomCatalogProps) {
  const router = useRouter();
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [roomType, setRoomType] = useState<string>(ALL_TYPES);
  const [rooms, setRooms] = useState<RoomCatalogCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(queryInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const cards = await listRoomCards(propertyId, {
          search: query || undefined,
          roomType: roomType === ALL_TYPES ? undefined : (roomType as RoomType),
        });
        if (requestId.current !== current) return;
        setRooms(cards);
      } catch (caught) {
        if (requestId.current !== current) return;
        setRooms([]);
        setError(describeRoomsError(caught));
      } finally {
        if (requestId.current === current) setLoading(false);
      }
    }
    void load();
  }, [propertyId, query, roomType, reloadToken]);

  const hasFilters = query !== "" || roomType !== ALL_TYPES;
  const houseItems = useMemo(
    () => houses.map((house) => ({ value: house.id, label: house.name })),
    [houses],
  );

  function clearFilters() {
    setQueryInput("");
    setQuery("");
    setRoomType(ALL_TYPES);
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Room catalog"
        title={`Rooms at ${propertyName}`}
        description="Where changes are dreamed and recorded — paint and finishes, inspiration photos, and the projects that bring each room together."
        action={
          canWrite ? (
            <Button
              type="button"
              className="h-9 gap-1.5 px-3.5"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="size-4" aria-hidden />
              Add room
            </Button>
          ) : null
        }
      />

      <div className="mt-8 flex flex-col gap-3 rounded-[1rem] bg-card p-4 ring-1 ring-foreground/10 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="min-w-0 flex-1 sm:min-w-[220px]">
          <Label htmlFor="rooms-house">House</Label>
          <Select
            items={houseItems}
            value={propertyId}
            onValueChange={(value) => {
              if (typeof value !== "string" || value === propertyId) return;
              const target = houses.find((house) => house.id === value);
              if (target) router.push(`/p/${target.slug}/rooms`);
            }}
          >
            <SelectTrigger id="rooms-house" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {houses.map((house) => (
                <SelectItem key={house.id} value={house.id}>
                  {house.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-0 flex-1 sm:min-w-[200px]">
          <Label htmlFor="rooms-search">Search rooms</Label>
          <div className="relative mt-1.5">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.5}
              aria-hidden
            />
            <Input
              id="rooms-search"
              type="search"
              value={queryInput}
              placeholder="Name, paint colour, notes"
              className="h-9 pl-9"
              onChange={(event) => setQueryInput(event.target.value)}
            />
          </div>
        </div>

        <div className="w-full sm:w-52">
          <Label htmlFor="rooms-type">Room type</Label>
          <Select
            items={[
              { value: ALL_TYPES, label: "All rooms" },
              ...ROOM_TYPE_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
            ]}
            value={roomType}
            onValueChange={(value) => {
              if (typeof value === "string") setRoomType(value);
            }}
          >
            <SelectTrigger id="rooms-type" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_TYPES}>All rooms</SelectItem>
              {ROOM_TYPE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {hasFilters ? (
          <Button
            type="button"
            variant="ghost"
            className="h-9 gap-1.5 px-3"
            onClick={clearFilters}
          >
            <X className="size-3.5" aria-hidden />
            Clear filters
          </Button>
        ) : null}
      </div>

      {loading ? (
        <CatalogLoadingGrid />
      ) : error ? (
        <div className="mt-8">
          <SectionError
            message={error}
            title="We couldn't load the room catalog"
            onRetry={() => setReloadToken((token) => token + 1)}
          />
        </div>
      ) : rooms.length === 0 ? (
        <section className="mt-8 rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            {hasFilters ? (
              <Search className="size-5" strokeWidth={1.5} aria-hidden />
            ) : (
              <Palette className="size-5" strokeWidth={1.5} aria-hidden />
            )}
          </div>
          <h2 className="mt-4 font-heading text-xl font-semibold text-foreground">
            {hasFilters ? "No rooms match those filters" : "No rooms yet"}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            {hasFilters
              ? "Try a different room type or clear the search to see every room in this house."
              : "Start with the room you have the most ideas for — a name and a paint colour are plenty to begin."}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {hasFilters ? (
              <Button type="button" variant="outline" className="h-9" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : null}
            {!hasFilters && canWrite ? (
              <Button type="button" className="h-9 gap-1.5" onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" aria-hidden />
                Add room
              </Button>
            ) : null}
            {!hasFilters && !canWrite ? (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <AlertCircle className="size-3.5" aria-hidden />
                Ask an editor or owner to add rooms to this house.
              </p>
            ) : null}
          </div>
        </section>
      ) : (
        <ul className="mt-8 columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4">
          {rooms.map((room) => (
            <RoomCard key={room.id} room={room} propertySlug={propertySlug} />
          ))}
        </ul>
      )}

      {canWrite ? (
        <RoomFormDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          title="Add a room"
          description="Name the room and record any paint or finishes you already know. You can add photos and links next."
        >
          {createOpen ? (
            <RoomForm
              mode="create"
              propertyId={propertyId}
              onCancel={() => setCreateOpen(false)}
              onSaved={(room) => {
                setCreateOpen(false);
                router.push(`/p/${propertySlug}/rooms/${room.id}`);
              }}
            />
          ) : null}
        </RoomFormDialog>
      ) : null}
    </div>
  );
}
