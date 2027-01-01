/**
 * Optional Place/Room narrowing for unified list pages.
 *
 * URL state is `?place=<property-slug>&room=<room-id>`. Both values are
 * optional; an empty value is omitted. Selecting a room always carries its
 * place (room implies place), clearing the place also clears the room, and
 * clearing the room keeps the place.
 */
export const PLACE_PARAM = "place";
export const ROOM_PARAM = "room";

export interface PlaceOption {
  id: string;
  slug: string;
  name: string;
}

export interface PlaceFilterOption extends PlaceOption {
  count: number;
}

export interface RoomFilterOption {
  id: string;
  name: string;
  propertyId: string;
  propertyName: string;
  propertySlug: string;
}

export interface PlaceRoomFilterInput {
  propertySlug?: string | null;
  roomId?: string | null;
  properties: readonly PlaceOption[];
  rooms: readonly RoomFilterOption[];
}

export interface PlaceRoomFilterResolution {
  /** Effective place, either from the URL or implied by a valid room. */
  place: PlaceOption | null;
  /** Valid room filter from an accessible place. */
  room: RoomFilterOption | null;
  /** True when a place value was supplied but is unknown/inaccessible. */
  invalidPlace: boolean;
  /** True when a room value was supplied but is unknown/inaccessible. */
  invalidRoom: boolean;
  /** True when the place filter was inferred from the selected room. */
  placeImpliedByRoom: boolean;
}

export function parsePlaceSlug(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function parseRoomId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * Resolves requested place/room URL values against the actor's accessible
 * places and rooms. Invalid values are dropped rather than leaking anything;
 * a valid room whose place was not supplied implies its place.
 */
export function resolvePlaceRoomFilter({
  propertySlug,
  roomId,
  properties,
  rooms,
}: PlaceRoomFilterInput): PlaceRoomFilterResolution {
  const requestedSlug = parsePlaceSlug(propertySlug);
  const requestedRoomId = parseRoomId(roomId);

  const explicitPlace = requestedSlug
    ? (properties.find((property) => property.slug === requestedSlug) ?? null)
    : null;
  const invalidPlace = Boolean(requestedSlug && !explicitPlace);

  const room = requestedRoomId
    ? (rooms.find((option) => option.id === requestedRoomId) ?? null)
    : null;
  const invalidRoom = Boolean(requestedRoomId && !room);

  const impliedPlace = room
    ? (properties.find((property) => property.id === room.propertyId) ?? null)
    : null;
  const placeImpliedByRoom = Boolean(!explicitPlace && impliedPlace);

  return {
    place: explicitPlace ?? impliedPlace,
    room,
    invalidPlace,
    invalidRoom,
    placeImpliedByRoom,
  };
}

/**
 * Builds a list URL with optional place/room parameters. Blank values are
 * omitted so the default (unfiltered) list has a clean URL.
 */
export function listFilterHref(
  pathname: string,
  filters: { place?: string | null; room?: string | null } = {},
  extra: Record<string, string | undefined> = {},
): string {
  const params = new URLSearchParams();
  const entries: Record<string, string | null | undefined> = {
    ...extra,
    [PLACE_PARAM]: filters.place,
    [ROOM_PARAM]: filters.room,
  };
  for (const [key, value] of Object.entries(entries)) {
    if (typeof value === "string" && value.trim() !== "") {
      params.set(key, value.trim());
    }
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** Place selection semantics: clearing/switching place drops the room. */
export function placeSelectionState(
  currentPlaceSlug: string | null | undefined,
  nextPlaceSlug: string | null | undefined,
): { place?: string; room?: string } {
  const next = parsePlaceSlug(nextPlaceSlug);
  if (!next) return { place: undefined, room: undefined };
  if (next === parsePlaceSlug(currentPlaceSlug)) return { place: next };
  return { place: next, room: undefined };
}

/** Room selection semantics: choosing a room also selects its place. */
export function roomSelectionState(
  room: RoomFilterOption | null | undefined,
): { place?: string; room?: string } {
  if (!room) return { room: undefined };
  return { place: room.propertySlug, room: room.id };
}

/** Count line shown beside the narrowing controls. */
export function formatFilterCountLabel({
  total,
  overallTotal,
  noun,
  placeCount,
  isFiltered,
}: {
  total: number;
  overallTotal: number;
  noun: "item" | "project";
  placeCount: number;
  isFiltered: boolean;
}): string {
  const plural = (count: number) => (count === 1 ? noun : `${noun}s`);
  if (isFiltered) {
    return `${total} of ${overallTotal} ${plural(overallTotal)}`;
  }
  if (placeCount === 0) return `0 ${plural(0)}`;
  return `${total} ${plural(total)} across ${placeCount} ${placeCount === 1 ? "place" : "places"}`;
}
