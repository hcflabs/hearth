import { describe, expect, it } from "vitest";
import { format } from "date-fns";
import {
  classifyDueState,
  computeNextDue,
  formatDueDate,
} from "@/server/services/inventory/maintenance";

function ymd(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

describe("computeNextDue", () => {
  it("clamps month-end next-due dates", () => {
    expect(
      ymd(
        computeNextDue({
          intervalValue: 1,
          intervalUnit: "months",
          lastPerformedOn: new Date("2026-01-31T12:00:00Z"),
          createdAt: new Date("2025-01-01T00:00:00Z"),
        }),
      ),
    ).toBe("2026-02-28");
  });

  it("keeps leap days when the next month allows them", () => {
    expect(
      ymd(
        computeNextDue({
          intervalValue: 1,
          intervalUnit: "months",
          lastPerformedOn: new Date("2028-01-31T00:00:00Z"),
          createdAt: new Date("2025-01-01T00:00:00Z"),
        }),
      ),
    ).toBe("2028-02-29");
  });

  it("clamps leap-day yearly intervals to February 28", () => {
    expect(
      ymd(
        computeNextDue({
          intervalValue: 1,
          intervalUnit: "years",
          lastPerformedOn: new Date("2024-02-29T00:00:00Z"),
          createdAt: new Date("2024-01-01T00:00:00Z"),
        }),
      ),
    ).toBe("2025-02-28");
  });

  it("adds days and weeks on the calendar", () => {
    expect(
      ymd(
        computeNextDue({
          intervalValue: 10,
          intervalUnit: "days",
          lastPerformedOn: new Date("2026-03-01T08:30:00Z"),
          createdAt: new Date("2025-01-01T00:00:00Z"),
        }),
      ),
    ).toBe("2026-03-11");
    expect(
      ymd(
        computeNextDue({
          intervalValue: 2,
          intervalUnit: "weeks",
          lastPerformedOn: new Date("2026-03-01T08:30:00Z"),
          createdAt: new Date("2025-01-01T00:00:00Z"),
        }),
      ),
    ).toBe("2026-03-15");
  });

  it("bases the first due date on creation when never performed", () => {
    expect(
      ymd(
        computeNextDue({
          intervalValue: 3,
          intervalUnit: "months",
          lastPerformedOn: null,
          createdAt: new Date("2026-11-30T18:45:00Z"),
        }),
      ),
    ).toBe("2027-02-28");
  });

  it("accepts date-only strings from the database", () => {
    expect(
      ymd(
        computeNextDue({
          intervalValue: 1,
          intervalUnit: "months",
          lastPerformedOn: "2026-01-31",
          createdAt: "2025-01-01",
        }),
      ),
    ).toBe("2026-02-28");
  });

  it("rejects invalid intervals", () => {
    expect(() =>
      computeNextDue({
        intervalValue: 0,
        intervalUnit: "months",
        lastPerformedOn: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      }),
    ).toThrow();
    expect(() =>
      computeNextDue({
        intervalValue: 1,
        intervalUnit: "fortnights" as never,
        lastPerformedOn: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      }),
    ).toThrow();
  });
});

describe("due-state helpers", () => {
  it("formats dates as YYYY-MM-DD", () => {
    expect(formatDueDate(new Date("2026-06-15T23:59:59Z"))).toBe("2026-06-15");
  });

  it("classifies overdue, upcoming, and active plans", () => {
    expect(classifyDueState("2026-06-01", "2026-06-15", 30)).toBe("overdue");
    expect(classifyDueState("2026-06-30", "2026-06-15", 30)).toBe("upcoming");
    expect(classifyDueState("2026-12-01", "2026-06-15", 30)).toBe("active");
    expect(classifyDueState(null, "2026-06-15", 30)).toBe("none");
  });
});
