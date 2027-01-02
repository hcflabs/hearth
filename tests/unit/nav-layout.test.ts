import { describe, expect, it } from "vitest";
import {
  DEFAULT_NAV_LAYOUT,
  NAV_ITEM_IDS,
  describeMove,
  hide,
  move,
  normalizeNavLayout,
  pin,
  reorderIndex,
  show,
  unpin,
  type NavLayout,
} from "@/lib/nav-layout";

function layout(overrides: Partial<NavLayout> = {}): NavLayout {
  return { ...DEFAULT_NAV_LAYOUT, ...overrides };
}

describe("normalizeNavLayout", () => {
  it("falls back to the default layout for anything that is not a version 1 shape", () => {
    expect(normalizeNavLayout(null, NAV_ITEM_IDS)).toEqual(DEFAULT_NAV_LAYOUT);
    expect(normalizeNavLayout({ version: 2, pinned: [], order: [], hidden: [] }, NAV_ITEM_IDS)).toEqual(
      DEFAULT_NAV_LAYOUT,
    );
    expect(normalizeNavLayout({ version: 1, pinned: [], order: [] }, NAV_ITEM_IDS)).toEqual(
      DEFAULT_NAV_LAYOUT,
    );
    expect(normalizeNavLayout("nope", NAV_ITEM_IDS)).toEqual(DEFAULT_NAV_LAYOUT);
  });

  it("drops unknown ids, non-strings, and duplicates", () => {
    const result = normalizeNavLayout(
      {
        version: 1,
        pinned: ["inventory", "inventory", 42, "not-a-thing"],
        order: ["projects", "projects", "inventory", 7],
        hidden: ["metrics", "metrics"],
      },
      NAV_ITEM_IDS,
    );
    expect(result.pinned).toEqual(["inventory"]);
    expect(result.order).not.toContain("not-a-thing");
    expect(new Set(result.order).size).toBe(result.order.length);
    expect(new Set(result.hidden).size).toBe(result.hidden.length);
    // metrics was hidden but missing from order, so it is dropped from hidden
    // and re-inserted as a visible item.
    expect(result.hidden).toEqual([]);
    expect(result.order).toContain("metrics");
  });

  it("lets pinned win over hidden and drops hidden ids that are not in order", () => {
    const result = normalizeNavLayout(
      {
        version: 1,
        pinned: ["inventory"],
        order: ["projects", "metrics"],
        hidden: ["inventory", "rooms", "metrics"],
      },
      NAV_ITEM_IDS,
    );
    expect(result.pinned).toEqual(["inventory"]);
    expect(result.order).not.toContain("inventory");
    expect(result.hidden).not.toContain("inventory");
    expect(result.hidden).not.toContain("rooms");
    expect(result.hidden).toContain("metrics");
  });

  it("inserts missing known ids after the nearest preceding default id", () => {
    const result = normalizeNavLayout(
      { version: 1, pinned: [], order: ["projects", "datasets"], hidden: [] },
      NAV_ITEM_IDS,
    );
    // overview/inventory land before projects; rooms..metrics land between
    // projects and datasets; booklets lands after datasets.
    expect(result.order).toEqual([
      "overview",
      "inventory",
      "projects",
      "rooms",
      "pets",
      "sitting-instructions",
      "metrics",
      "datasets",
      "booklets",
    ]);
    expect(result.hidden).toEqual([]);
  });

  it("inserts a missing id at the start when no preceding default id is present", () => {
    const result = normalizeNavLayout(
      { version: 1, pinned: [], order: ["booklets"], hidden: [] },
      NAV_ITEM_IDS,
    );
    expect(result.order[0]).toBe("overview");
    expect(result.order).toHaveLength(NAV_ITEM_IDS.length);
  });
});

describe("pin, unpin, hide, show", () => {
  it("pins by removing the id from order and hidden", () => {
    const result = pin(layout({ hidden: ["inventory"] }), "inventory");
    expect(result.pinned).toEqual(["inventory"]);
    expect(result.order).not.toContain("inventory");
    expect(result.hidden).not.toContain("inventory");
  });

  it("unpins by putting the id back at the start of order as visible", () => {
    const result = unpin(layout({ pinned: ["inventory"] }), "inventory");
    expect(result.pinned).toEqual([]);
    expect(result.order[0]).toBe("inventory");
    expect(result.hidden).not.toContain("inventory");
  });

  it("hides by keeping the place in order and unpinned", () => {
    const result = hide(layout({ pinned: ["inventory"] }), "inventory");
    expect(result.pinned).toEqual([]);
    expect(result.hidden).toContain("inventory");
    expect(result.order[0]).toBe("inventory");
  });

  it("shows by removing the id from hidden and keeping its place", () => {
    const start = layout({ hidden: ["metrics"] });
    const result = show(start, "metrics");
    expect(result.hidden).not.toContain("metrics");
    expect(result.order).toEqual(start.order);
  });
});

describe("move", () => {
  it("moves an item up inside the household section", () => {
    const result = move(layout(), "projects", "household", 1);
    expect(result.order.indexOf("projects")).toBe(1);
    expect(result.order[1]).toBe("projects");
  });

  it("disables moving past the section edges by clamping the index", () => {
    const result = move(layout(), "overview", "household", 0);
    expect(result.order.indexOf("overview")).toBe(0);
  });

  it("moves an item into the pinned section at the requested index", () => {
    const result = move(layout(), "projects", "pinned", 0);
    expect(result.pinned).toEqual(["projects"]);
    expect(result.order).not.toContain("projects");
    expect(result.hidden).not.toContain("projects");
  });

  it("moves an item into the more section, which hides it", () => {
    const result = move(layout(), "projects", "more", 0);
    expect(result.hidden).toContain("projects");
    expect(result.pinned).not.toContain("projects");
  });

  it("moves a hidden item back into the household section, which shows it", () => {
    const start = layout({ hidden: ["metrics"] });
    const result = move(start, "metrics", "household", 0);
    expect(result.hidden).not.toContain("metrics");
    expect(result.order[0]).toBe("metrics");
  });

  it("unpins an item moved into the household section", () => {
    const start = layout({ pinned: ["projects"] });
    const result = move(start, "projects", "household", 0);
    expect(result.pinned).not.toContain("projects");
    expect(result.order[0]).toBe("projects");
    expect(result.hidden).not.toContain("projects");
  });

  it("reorders hidden items relative to each other inside the more section", () => {
    const start = layout({ hidden: ["metrics", "datasets"] });
    const result = move(start, "datasets", "more", 0);
    const moreOrder = result.order.filter((id) => result.hidden.includes(id));
    expect(moreOrder).toEqual(["datasets", "metrics"]);
  });
});

describe("reorderIndex", () => {
  it("moves one step within the section", () => {
    expect(reorderIndex(2, 7, "up")).toBe(1);
    expect(reorderIndex(2, 7, "down")).toBe(3);
  });

  it("returns null at the section edges", () => {
    expect(reorderIndex(0, 7, "up")).toBeNull();
    expect(reorderIndex(6, 7, "down")).toBeNull();
  });
});

describe("describeMove", () => {
  it("reports the direction and the new position inside the section", () => {
    const start = layout();
    const after = move(start, "projects", "household", 1);
    expect(describeMove(start, after, "projects", "household", "Projects")).toBe(
      "Projects moved up, position 2 of 9.",
    );
  });

  it("reports a downward move", () => {
    const start = layout();
    const after = move(start, "overview", "household", 2);
    expect(describeMove(start, after, "overview", "household", "Overview")).toBe(
      "Overview moved down, position 3 of 9.",
    );
  });

  it("reports a move between sections without a direction", () => {
    const start = layout();
    const after = move(start, "projects", "pinned", 0);
    expect(describeMove(start, after, "projects", "pinned", "Projects")).toBe(
      "Projects moved, position 1 of 1.",
    );
  });
});
