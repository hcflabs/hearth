import { describe, expect, it } from "vitest";
import {
  buildChartSeries,
  formatMetricDelta,
  formatMetricNumber,
  metricAggregationLabel,
  metricKindLabel,
} from "@/lib/metrics";
import {
  alertKindLabel,
  alertSeverityBadgeVariant,
  alertSeverityLabel,
  alertSummary,
  groupAlertsBySeverity,
  portfolioCurrencyTotals,
} from "@/lib/overview";
import { auditActionLabel } from "@/components/overview/recent-activity";

describe("metric presentation helpers", () => {
  it("marks target overruns and keeps missing values neutral", () => {
    expect(formatMetricDelta(250, 200, "sum").tone).toBe("warn");
    expect(formatMetricDelta(250, 200, "sum").value).toBe(50);
    expect(formatMetricDelta(150, 200, "sum").tone).toBe("ok");
    expect(formatMetricDelta(200, 200, "sum").tone).toBe("ok");
    expect(formatMetricDelta(null, 200, "sum")).toEqual({ value: null, tone: "none" });
    expect(formatMetricDelta(250, null, "sum")).toEqual({ value: null, tone: "none" });
  });

  it("buckets readings contiguously and leaves gaps as null", () => {
    const points = buildChartSeries(
      [
        { recordedOn: "2026-03-01", value: 10 },
        { recordedOn: "2026-03-03", value: 4 },
        { recordedOn: "2026-03-03", value: 6 },
      ],
      new Date("2026-03-01"),
      new Date("2026-03-04"),
      "day",
    );
    expect(points).toHaveLength(4);
    expect(points[0]?.value).toBe(10);
    expect(points[1]?.value).toBeNull();
    expect(points[2]?.value).toBe(10);
    expect(points[3]?.value).toBeNull();
    expect(buildChartSeries([], "2026-03-05", "2026-03-01", "day")).toEqual([]);
  });

  it("formats metric numbers and labels for people", () => {
    expect(formatMetricNumber(12.5, "currency", "USD")).toContain("12.50");
    expect(formatMetricNumber(12.5, "measurement", "kWh")).toContain("12.5");
    expect(formatMetricNumber(null, "currency", "USD")).toBe("—");
    expect(metricKindLabel("currency")).toBe("Money");
    expect(metricAggregationLabel("avg")).toBe("Average");
  });
});

describe("overview presentation helpers", () => {
  it("summarises alerts in calm household language", () => {
    expect(alertSummary(0)).toBe("Everything looks settled for now");
    expect(alertSummary(1)).toBe("1 thing needs a little attention");
    expect(alertSummary(3)).toBe("3 things need a little attention");
  });

  it("groups alerts by severity and maps calm labels", () => {
    const grouped = groupAlertsBySeverity([
      { severity: "warning", title: "a" },
      { severity: "overdue", title: "b" },
    ]);
    expect(grouped.overdue).toHaveLength(1);
    expect(grouped.warning).toHaveLength(1);
    expect(alertSeverityLabel("overdue")).toBe("Overdue");
    expect(alertSeverityLabel("warning")).toBe("Worth a look");
    expect(alertSeverityBadgeVariant("overdue")).toBe("destructive");
    expect(alertKindLabel("low_stock")).toBe("Low stock");
  });

  it("groups portfolio money by currency instead of mixing codes", () => {
    const totals = portfolioCurrencyTotals([
      { currency: "USD", currentValueCents: 1000 },
      { currency: "USD", currentValueCents: 500 },
      { currency: "EUR", currentValueCents: 700 },
    ]);
    expect(totals.USD).toEqual({ currentValueCents: 1500, propertyCount: 2 });
    expect(totals.EUR).toEqual({ currentValueCents: 700, propertyCount: 1 });
  });

  it("turns audit actions into human labels", () => {
    expect(auditActionLabel("metric_reading.create")).toBe("Reading added");
    expect(auditActionLabel("custom.event")).toBe("custom event");
  });
});
