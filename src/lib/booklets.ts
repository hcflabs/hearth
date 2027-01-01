import { SHAREABLE_DESIGN_FIELDS, type ShareBookletDesignField } from "@/server/validation/share-booklet";
import type { RoomType } from "@/server/db/schema/rooms";

const DESIGN_FIELD_COPY: Record<ShareBookletDesignField, { label: string; hint: string }> = {
  notes: { label: "Room notes", hint: "Day-to-day details about the space." },
  paintColor: { label: "Paint colour", hint: "The colour name." },
  paintColorHex: { label: "Paint colour swatch", hint: "The hex value used for the swatch." },
  paintBrand: { label: "Paint brand", hint: "Who made the paint." },
  paintFinish: { label: "Paint finish", hint: "Matte, eggshell, satin, and so on." },
  paintCode: { label: "Paint code", hint: "The tint or product code." },
  changes: { label: "Room changes", hint: "Dreamed, planned, or completed work on the room." },
};

export const BOOKLET_DESIGN_FIELD_OPTIONS = SHAREABLE_DESIGN_FIELDS.map((value) => ({
  value,
  ...DESIGN_FIELD_COPY[value],
}));

export function bookletDesignFieldLabel(field: ShareBookletDesignField): string {
  return DESIGN_FIELD_COPY[field]?.label ?? field;
}

const ROOM_TYPE_LABELS: Record<RoomType, string> = {
  living_room: "Living room",
  bedroom: "Bedroom",
  kitchen: "Kitchen",
  dining_room: "Dining room",
  bathroom: "Bathroom",
  office: "Office",
  hallway: "Hallway",
  laundry: "Laundry",
  garage: "Garage",
  basement: "Basement",
  attic: "Attic",
  outdoor: "Outdoor",
  other: "Other",
};

export function bookletRoomTypeLabel(type: string): string {
  return ROOM_TYPE_LABELS[type as RoomType] ?? "Other";
}

export function bookletChangeCountLabel(count: number): string {
  return count === 1 ? "1 change" : `${count} changes`;
}

/**
 * Builds a download-safe file name for a booklet export. Used by both the
 * JSON and PDF export routes so the file is always a single, portable token.
 */
export function bookletExportFileName(
  title: string,
  exportedAt: string,
  extension: "json" | "pdf",
): string {
  const cleaned = title
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = cleaned || "hearth-share-booklet";
  const stamp = exportedAt.slice(0, 10) || "export";
  return `${base}-share-booklet-${stamp}.${extension}`;
}
