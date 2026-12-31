import type { BadgeTone } from "./items";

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
] as const;

export type RoomTypeValue = (typeof ROOM_TYPE_OPTIONS)[number]["value"];

export function isRoomType(value: string): value is RoomTypeValue {
  return ROOM_TYPE_OPTIONS.some((option) => option.value === value);
}

export function roomTypeLabel(value: string | null | undefined): string {
  return ROOM_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? "Other";
}

export const ROOM_CHANGE_STATUS_OPTIONS = [
  { value: "dreaming", label: "Dreaming" },
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
] as const;

export type RoomChangeStatusValue = (typeof ROOM_CHANGE_STATUS_OPTIONS)[number]["value"];

export function roomChangeStatusLabel(value: string | null | undefined): string {
  return (
    ROOM_CHANGE_STATUS_OPTIONS.find((option) => option.value === value)?.label ?? "Dreaming"
  );
}

export function roomChangeStatusBadgeVariant(status: string | null | undefined): BadgeTone {
  switch (status) {
    case "done":
      return "success";
    case "in_progress":
      return "info";
    case "planned":
      return "warning";
    default:
      return "secondary";
  }
}

/** True when the value is a plain six-digit hex colour safe for CSS. */
export function isHexColor(value: string | null | undefined): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}
