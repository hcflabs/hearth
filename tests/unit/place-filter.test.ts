import { describe, expect, it } from "vitest";
import {
  formatFilterCountLabel,
  listFilterHref,
  parsePlaceSlug,
  parseRoomId,
  placeSelectionState,
  resolvePlaceRoomFilter,
  roomSelectionState,
  type PlaceOption,
  type RoomFilterOption,
} from "@/lib/place-filter";

const properties: PlaceOption[] = [
  { id: "11111111-1111-4111-8111-111111111111", slug: "oak", name: "Oak House" },
  { id: "22222222-2222-4222-8222-222222222222", slug: "lake-view", name: "Lake View" },
];
const rooms: RoomFilterOption[] = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    name: "Kitchen",
    propertyId: "11111111-1111-4111-8111-111111111111",
    propertyName: "Oak House",
    propertySlug: "oak",
  },
  {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    name: "Studio",
    propertyId: "22222222-2222-4222-8222-222222222222",
    propertyName: "Lake View",
    propertySlug: "lake-view",
  },
];

describe("place/room URL helpers", () => {
  it("trims and drops blank filter values", () => {
    expect(parsePlaceSlug("  oak ")).toBe("oak");
    expect(parsePlaceSlug("   ")).toBeNull();
    expect(parseRoomId(" abc ")).toBe("abc");
    expect(parseRoomId(null)).toBeNull();
  });

  it("builds clean URLs and omits blank values", () => {
    expect(listFilterHref("/inventory")).toBe("/inventory");
    expect(listFilterHref("/inventory", { place: "oak" })).toBe("/inventory?place=oak");
    expect(
      listFilterHref("/inventory", {
        place: "oak",
        room: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      }),
    ).toBe("/inventory?place=oak&room=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    expect(listFilterHref("/projects", { place: "lake view", room: null })).toBe(
      "/projects?place=lake+view",
    );
  });
});

describe("place/room selection semantics", () => {
  it("switching place drops the room; clearing place clears both", () => {
    expect(placeSelectionState("oak", "lake-view")).toEqual({
      place: "lake-view",
      room: undefined,
    });
    expect(placeSelectionState("oak", "oak")).toEqual({ place: "oak" });
    expect(placeSelectionState("oak", null)).toEqual({
      place: undefined,
      room: undefined,
    });
  });

  it("choosing a room also selects its place; clearing room keeps place", () => {
    expect(roomSelectionState(rooms[1])).toEqual({
      place: "lake-view",
      room: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    });
    expect(roomSelectionState(null)).toEqual({ room: undefined });
  });
});

describe("resolvePlaceRoomFilter", () => {
  it("resolves an accessible place", () => {
    const resolution = resolvePlaceRoomFilter({
      propertySlug: "oak",
      roomId: null,
      properties,
      rooms,
    });
    expect(resolution.place?.id).toBe(properties[0]?.id);
    expect(resolution.room).toBeNull();
    expect(resolution.invalidPlace).toBe(false);
    expect(resolution.placeImpliedByRoom).toBe(false);
  });

  it("implies the place when only a valid room is given", () => {
    const resolution = resolvePlaceRoomFilter({
      propertySlug: null,
      roomId: rooms[1]?.id,
      properties,
      rooms,
    });
    expect(resolution.place?.slug).toBe("lake-view");
    expect(resolution.room?.name).toBe("Studio");
    expect(resolution.placeImpliedByRoom).toBe(true);
    expect(resolution.invalidRoom).toBe(false);
  });

  it("drops unknown or inaccessible values without leaking", () => {
    const resolution = resolvePlaceRoomFilter({
      propertySlug: "unknown-place",
      roomId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      properties,
      rooms,
    });
    expect(resolution.place).toBeNull();
    expect(resolution.room).toBeNull();
    expect(resolution.invalidPlace).toBe(true);
    expect(resolution.invalidRoom).toBe(true);
  });

  it("keeps an explicit place and an accessible room for AND narrowing", () => {
    const resolution = resolvePlaceRoomFilter({
      propertySlug: "oak",
      roomId: rooms[1]?.id,
      properties,
      rooms,
    });
    expect(resolution.place?.slug).toBe("oak");
    expect(resolution.room?.propertySlug).toBe("lake-view");
    expect(resolution.invalidPlace).toBe(false);
    expect(resolution.invalidRoom).toBe(false);
  });
});

describe("count line", () => {
  it("shows the whole-list total across places when unfiltered", () => {
    expect(
      formatFilterCountLabel({
        total: 14,
        overallTotal: 14,
        noun: "item",
        placeCount: 3,
        isFiltered: false,
      }),
    ).toBe("14 items across 3 places");
    expect(
      formatFilterCountLabel({
        total: 1,
        overallTotal: 1,
        noun: "project",
        placeCount: 1,
        isFiltered: false,
      }),
    ).toBe("1 project across 1 place");
  });

  it("shows narrowed totals when a place or room filter is active", () => {
    expect(
      formatFilterCountLabel({
        total: 2,
        overallTotal: 14,
        noun: "item",
        placeCount: 3,
        isFiltered: true,
      }),
    ).toBe("2 of 14 items");
  });
});
