import { describe, expect, it } from "vitest";
import { computeAge, utcTodayDateOnly } from "@/lib/pets/age";
import { normalizeWeightToGrams } from "@/lib/pets/weight";
import {
  addDaysDateOnly,
  computeVaccinationStatus,
  daysUntilDue,
} from "@/lib/pets/vaccinations";

describe("pet derived field helpers", () => {
  it("computes calendar age in UTC date-only terms", () => {
    expect(computeAge(null, "2026-12-31")).toBeNull();
    expect(computeAge("2020-07-15", "2026-12-31")).toEqual({ years: 6, months: 5, days: 16 });
    expect(computeAge("2026-12-31", "2026-12-31")).toEqual({ years: 0, months: 0, days: 0 });
  });

  it("normalizes weight to grams with three decimals", () => {
    expect(normalizeWeightToGrams(1, "g")).toBe(1);
    expect(normalizeWeightToGrams(2.5, "kg")).toBe(2500);
    expect(normalizeWeightToGrams(1, "oz")).toBe(28.35);
    expect(normalizeWeightToGrams(1, "lb")).toBe(453.592);
    expect(normalizeWeightToGrams(12.345, "kg")).toBe(12345);
  });

  it("computes vaccination status and days until due", () => {
    const today = "2026-12-31";
    expect(addDaysDateOnly(today, 30)).toBe("2027-01-30");
    expect(computeVaccinationStatus({ dueOn: null, today, alertDays: 30 })).toBe("ok");
    expect(computeVaccinationStatus({ dueOn: "2026-12-30", today, alertDays: 30 })).toBe("overdue");
    expect(computeVaccinationStatus({ dueOn: "2026-12-31", today, alertDays: 30 })).toBe("due_soon");
    expect(computeVaccinationStatus({ dueOn: "2027-01-30", today, alertDays: 30 })).toBe("due_soon");
    expect(computeVaccinationStatus({ dueOn: "2027-01-31", today, alertDays: 30 })).toBe("ok");
    expect(daysUntilDue(null, today)).toBeNull();
    expect(daysUntilDue("2026-12-31", today)).toBe(0);
    expect(daysUntilDue("2027-01-05", today)).toBe(5);
    expect(daysUntilDue("2026-12-21", today)).toBe(-10);
  });

  it("returns a YYYY-MM-DD UTC today string", () => {
    expect(utcTodayDateOnly(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12-31");
  });
});
