import { describe, expect, it } from "vitest";
import {
  formatMoney,
  formatQuantity,
  itemConditionBadgeVariant,
  itemConditionLabel,
  itemStatusBadgeVariant,
  itemStatusLabel,
  locationPath,
  maintenanceState,
  warrantyState,
} from "@/lib/items";

describe("inventory item presentation helpers", () => {
  it("maps status and condition labels without losing human wording", () => {
    expect(itemStatusLabel("loaned")).toBe("Loaned");
    expect(itemStatusLabel("unknown-status")).toBe("Owned");
    expect(itemConditionLabel("fair")).toBe("Fair");
    expect(itemConditionLabel(null)).toBe("Unknown");
    expect(itemStatusBadgeVariant("lost")).toBe("destructive");
    expect(itemStatusBadgeVariant("owned")).toBe("success");
    expect(itemConditionBadgeVariant("poor")).toBe("destructive");
    expect(itemConditionBadgeVariant("good")).toBe("info");
  });

  it("formats money, quantities, and location breadcrumbs", () => {
    expect(formatMoney(123456, "USD")).toContain("1,234.56");
    expect(formatMoney(null, "USD")).toBe("—");
    expect(formatQuantity("2.5000")).toBe("2.5");
    expect(formatQuantity("3.0000")).toBe("3");
    const locations = [
      { id: "root", parentId: null, name: "Garage" },
      { id: "child", parentId: "root", name: "Tool shelf" },
    ];
    expect(locationPath(locations, "child")).toBe("Garage / Tool shelf");
    expect(locationPath(locations, null)).toBeNull();
  });

  it("classifies warranty and maintenance dates against today", () => {
    const today = new Date(2026, 5, 15);
    expect(warrantyState("2026-06-01", today).tone).toBe("overdue");
    expect(warrantyState("2026-07-01", today).tone).toBe("soon");
    expect(warrantyState("2027-01-01", today).tone).toBe("active");
    expect(warrantyState(null, today).tone).toBe("none");
    expect(maintenanceState("2026-06-01", today).tone).toBe("overdue");
    expect(maintenanceState("2026-06-30", today).tone).toBe("soon");
    expect(maintenanceState("2026-12-01", today).tone).toBe("active");
  });
});
