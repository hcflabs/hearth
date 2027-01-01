import { describe, expect, it } from "vitest";
import {
  hasPaintDetails,
  roomPaintSummary,
  roomSwatchColor,
} from "@/lib/item-rooms";

describe("linked catalog room presentation helpers", () => {
  it("handles rooms with no paint or finish details gracefully", () => {
    const bare = {
      paintColor: null,
      paintColorHex: null,
      paintBrand: null,
      paintFinish: null,
      paintCode: null,
    };
    expect(hasPaintDetails(bare)).toBe(false);
    expect(roomPaintSummary(bare)).toBe("No paint recorded");
    expect(roomSwatchColor(null)).toBeNull();
  });

  it("shows paint details and only valid hex swatches when present", () => {
    const painted = {
      paintColor: "Sage",
      paintColorHex: "#A7B39A",
      paintBrand: "Benjamin Moore",
      paintFinish: "Eggshell",
      paintCode: "OC-123",
    };
    expect(hasPaintDetails(painted)).toBe(true);
    expect(roomPaintSummary(painted)).toBe("Sage");
    expect(roomSwatchColor("#A7B39A")).toBe("#A7B39A");
    expect(roomSwatchColor("not-a-color")).toBeNull();
    expect(hasPaintDetails({ ...painted, paintColor: " ", paintColorHex: null })).toBe(true);
  });
});
