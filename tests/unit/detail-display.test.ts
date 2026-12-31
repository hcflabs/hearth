import { describe, expect, it } from "vitest";
import {
  hasValue,
  populatedTaskStatuses,
  shouldShowQuantity,
  visibleItemTabs,
  visibleProjectTabs,
} from "@/lib/detail-display";

describe("compact detail display helpers", () => {
  it("treats blank placeholders as empty while keeping real zero and false values", () => {
    expect(hasValue(null)).toBe(false);
    expect(hasValue(undefined)).toBe(false);
    expect(hasValue("")).toBe(false);
    expect(hasValue("   ")).toBe(false);
    expect(hasValue([])).toBe(false);
    expect(hasValue(0)).toBe(true);
    expect(hasValue(false)).toBe(true);
    expect(hasValue("garage")).toBe(true);
    expect(hasValue(["winter"])).toBe(true);
  });

  it("hides a default single-item quantity and keeps meaningful counts or units", () => {
    expect(shouldShowQuantity("1", "each")).toBe(false);
    expect(shouldShowQuantity("1", null)).toBe(false);
    expect(shouldShowQuantity("1", "unit")).toBe(false);
    expect(shouldShowQuantity("2", "each")).toBe(true);
    expect(shouldShowQuantity("1", "gallon")).toBe(true);
  });

  it("only exposes item tabs that have content or an add surface", () => {
    expect(
      visibleItemTabs({
        attachments: 0,
        maintenancePlans: 0,
        maintenanceLogs: 0,
        loans: 0,
        links: 0,
        childItems: 0,
        hasContainer: false,
        history: 0,
        canWrite: false,
        activeTab: "overview",
      }),
    ).toEqual(["overview"]);

    expect(
      visibleItemTabs({
        attachments: 0,
        maintenancePlans: 0,
        maintenanceLogs: 0,
        loans: 0,
        links: 0,
        childItems: 0,
        hasContainer: false,
        history: 0,
        canWrite: true,
        activeTab: "overview",
      }),
    ).toEqual(["overview", "files", "related"]);

    expect(
      visibleItemTabs({
        attachments: 0,
        maintenancePlans: 0,
        maintenanceLogs: 0,
        loans: 0,
        links: 0,
        childItems: 0,
        hasContainer: false,
        history: 0,
        canWrite: true,
        activeTab: "maintenance",
      }),
    ).toEqual(["overview", "files", "maintenance", "related"]);

    expect(
      visibleItemTabs({
        attachments: 2,
        maintenancePlans: 1,
        maintenanceLogs: 1,
        loans: 1,
        links: 1,
        childItems: 1,
        hasContainer: true,
        history: 3,
        canWrite: false,
        activeTab: "overview",
      }),
    ).toEqual(["overview", "files", "maintenance", "loans", "related", "history"]);
  });

  it("only exposes project tabs that have content or an add surface", () => {
    expect(
      visibleProjectTabs({
        tasks: 0,
        expenses: 0,
        attachments: 0,
        history: 0,
        canWrite: false,
        activeTab: "overview",
      }),
    ).toEqual(["overview"]);

    expect(
      visibleProjectTabs({
        tasks: 0,
        expenses: 0,
        attachments: 0,
        history: 0,
        canWrite: true,
        activeTab: "overview",
      }),
    ).toEqual(["overview", "tasks", "expenses", "files"]);

    expect(
      visibleProjectTabs({
        tasks: 1,
        expenses: 1,
        attachments: 1,
        history: 1,
        canWrite: false,
        activeTab: "overview",
      }),
    ).toEqual(["overview", "tasks", "expenses", "files", "history"]);
  });

  it("keeps only populated task board columns in a stable order", () => {
    expect(populatedTaskStatuses([])).toEqual([]);
    expect(
      populatedTaskStatuses([
        { status: "done" },
        { status: "todo" },
        { status: "todo" },
        { status: "unknown" },
      ]),
    ).toEqual(["todo", "done"]);
  });
});
