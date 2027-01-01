import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BookletBuilder } from "@/components/booklets/booklet-builder";
import {
  BOOKLET_DESIGN_FIELD_OPTIONS,
  bookletDesignFieldLabel,
  bookletRoomTypeLabel,
} from "@/lib/booklets";

describe("booklet presentation helpers", () => {
  it("labels every selectable room-design field in plain household language", () => {
    expect(BOOKLET_DESIGN_FIELD_OPTIONS.map((option) => option.value)).toEqual([
      "notes",
      "paintColor",
      "paintColorHex",
      "paintBrand",
      "paintFinish",
      "paintCode",
      "changes",
    ]);
    expect(bookletDesignFieldLabel("paintColor")).toBe("Paint colour");
    expect(bookletDesignFieldLabel("changes")).toBe("Room changes");
    expect(bookletRoomTypeLabel("kitchen")).toBe("Kitchen");
    expect(bookletRoomTypeLabel("living_room")).toBe("Living room");
  });
});

describe("BookletBuilder", () => {
  it("starts with a property picker and the booklet workflow controls", () => {
    const html = renderToStaticMarkup(
      createElement(BookletBuilder, {
        properties: [
          { id: "11111111-1111-4111-8111-111111111111", name: "Willow Creek House" },
          { id: "22222222-2222-4222-8222-222222222222", name: "Blue Pine Cabin" },
        ],
      }),
    );
    expect(html).toContain("Choose the property");
    expect(html).toContain("Willow Creek House");
    expect(html).toContain("Booklet title");
    expect(html).toContain("Preview contents");
    expect(html).toContain("Save draft");
  });
});
