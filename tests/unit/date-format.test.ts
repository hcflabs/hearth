import { describe, expect, it } from "vitest";
import { formatUtcDate, formatUtcDateTime } from "@/lib/date-format";

describe("UTC date formatting helpers", () => {
  it("formats instants in UTC so server and browser markup match", () => {
    expect(formatUtcDate("2026-12-31T00:30:00Z")).toBe("Dec 31, 2026");
    expect(formatUtcDateTime("2026-12-31T23:30:00Z")).toBe("Dec 31, 2026 · 11:30 PM");
  });

  it("returns the fallback for missing or invalid values", () => {
    expect(formatUtcDate(null)).toBe("—");
    expect(formatUtcDateTime(undefined)).toBe("—");
    expect(formatUtcDate("not-a-date", "fallback")).toBe("fallback");
    expect(formatUtcDateTime("not-a-date", "fallback")).toBe("fallback");
  });
});
