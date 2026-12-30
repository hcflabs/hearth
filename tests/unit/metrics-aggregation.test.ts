import { describe, expect, it } from "vitest";
import {
  aggregateReadings,
  bucketStartFor,
  roundCurrency,
} from "@/server/services/metrics";

describe("aggregateReadings", () => {
  it("aggregates by every supported mode", () => {
    expect(aggregateReadings([1, 2, 3], "sum")).toBe(6);
    expect(aggregateReadings([1, 2, 3], "avg")).toBe(2);
    expect(aggregateReadings([1, 2, 3], "max")).toBe(3);
    expect(aggregateReadings([1, 2, 3], "min")).toBe(1);
    expect(aggregateReadings([1, 2, 3], "last")).toBe(3);
    expect(aggregateReadings([], "avg")).toBeNull();
    expect(aggregateReadings([], "sum")).toBeNull();
  });

  it("handles negative values for max and min", () => {
    expect(aggregateReadings([-5, -1, -3], "max")).toBe(-1);
    expect(aggregateReadings([-5, -1, -3], "min")).toBe(-5);
  });

  it("rejects unknown aggregations", () => {
    expect(() => aggregateReadings([1], "median" as never)).toThrow();
  });
});

describe("roundCurrency", () => {
  it("rounds to two decimals", () => {
    expect(roundCurrency(123.456)).toBe(123.46);
    expect(roundCurrency(123.454)).toBe(123.45);
    expect(roundCurrency(1.005)).toBe(1.01);
    expect(roundCurrency(0)).toBe(0);
  });
});

describe("bucketStartFor", () => {
  it("keeps day buckets as-is", () => {
    expect(bucketStartFor("2026-03-15", "day")).toBe("2026-03-15");
  });

  it("truncates months to the first day", () => {
    expect(bucketStartFor("2026-03-15", "month")).toBe("2026-03-01");
    expect(bucketStartFor("2026-12-31", "month")).toBe("2026-12-01");
  });

  it("starts weeks on Monday", () => {
    expect(bucketStartFor("2026-03-01", "week")).toBe("2026-02-23");
    expect(bucketStartFor("2026-03-02", "week")).toBe("2026-03-02");
    expect(bucketStartFor("2026-03-08", "week")).toBe("2026-03-02");
    expect(bucketStartFor("2026-03-09", "week")).toBe("2026-03-09");
  });
});
