import type { BadgeTone } from "@/lib/items";
import type { RoomChangeStatus, RoomType } from "./types";

export const ROOM_TYPE_OPTIONS = [
  { value: "living_room", label: "Living room" },
  { value: "bedroom", label: "Bedroom" },
  { value: "kitchen", label: "Kitchen" },
  { value: "dining_room", label: "Dining room" },
  { value: "bathroom", label: "Bathroom" },
  { value: "office", label: "Office" },
  { value: "hallway", label: "Hallway" },
  { value: "laundry", label: "Laundry" },
  { value: "garage", label: "Garage" },
  { value: "basement", label: "Basement" },
  { value: "attic", label: "Attic" },
  { value: "outdoor", label: "Outdoor" },
  { value: "other", label: "Other" },
] as const satisfies ReadonlyArray<{ value: RoomType; label: string }>;

export const ROOM_STATUS_OPTIONS = [
  { value: "dreaming", label: "Dreaming" },
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
] as const satisfies ReadonlyArray<{ value: RoomChangeStatus; label: string }>;

export function roomTypeLabel(value: string | null | undefined): string {
  return ROOM_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? "Other";
}

export function roomStatusLabel(value: string | null | undefined): string {
  return ROOM_STATUS_OPTIONS.find((option) => option.value === value)?.label ?? "Dreaming";
}

export function roomStatusBadgeVariant(value: string | null | undefined): BadgeTone {
  switch (value) {
    case "planned":
      return "info";
    case "in_progress":
      return "warning";
    case "done":
      return "success";
    default:
      return "secondary";
  }
}

/** Readable summary of the paint used in a room, or null when none is recorded. */
export function paintSummary(room: {
  paintColor?: string | null;
  paintBrand?: string | null;
  paintFinish?: string | null;
  paintCode?: string | null;
  paintColorHex?: string | null;
}): string | null {
  const parts: string[] = [];
  if (room.paintColor) parts.push(room.paintColor);
  if (room.paintBrand) parts.push(room.paintBrand);
  if (room.paintFinish) parts.push(`${room.paintFinish} finish`);
  if (room.paintCode) parts.push(`Code ${room.paintCode}`);
  if (parts.length === 0 && room.paintColorHex) parts.push(room.paintColorHex);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * In the static demo there is no media route, so authenticated room-photo
 * URLs map to the bundled placeholder image. Real builds keep the contract URL.
 */
export function roomMediaSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "1" && url.startsWith("/api/v1/rooms/")) {
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    return `${basePath}/demo/placeholder.svg`;
  }
  return url;
}

export function roomPhotoSrc(
  photo: { contentUrl: string; thumbnailUrl: string | null } | null | undefined,
): string | null {
  if (!photo) return null;
  return roomMediaSrc(photo.thumbnailUrl ?? photo.contentUrl);
}
