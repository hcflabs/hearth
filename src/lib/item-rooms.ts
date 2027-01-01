/**
 * Presentation helpers for catalog rooms linked to inventory items. Missing
 * optional paint and finish fields are normal — every helper returns calm
 * fallback copy instead of throwing or showing blank labels.
 */
export interface RoomPaintFields {
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand?: string | null;
  paintFinish?: string | null;
  paintCode?: string | null;
}

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function hasPaintDetails(room: RoomPaintFields): boolean {
  return Boolean(
    room.paintColor ||
      room.paintColorHex ||
      room.paintBrand ||
      room.paintFinish ||
      room.paintCode,
  );
}

export function roomPaintSummary(room: RoomPaintFields): string {
  return room.paintColor?.trim() || "No paint recorded";
}

export function roomSwatchColor(hex: string | null): string | null {
  return hex && HEX_COLOR_PATTERN.test(hex) ? hex : null;
}
