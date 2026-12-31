import { describe, expect, it } from "vitest";
import {
  globalViewCounts,
  groupRecordsByProperty,
  recordCountLabel,
} from "@/lib/global";

describe("global view presentation helpers", () => {
  it("counts the rendered properties, projects, and metrics", () => {
    expect(
      globalViewCounts({
        properties: [{ id: "p1" }, { id: "p2" }],
        projects: [{ id: "pr1" }],
        metrics: [{ id: "m1" }, { id: "m2" }, { id: "m3" }],
      }),
    ).toEqual({ propertyCount: 2, projectCount: 1, metricCount: 3 });
    expect(globalViewCounts({ properties: [], projects: [], metrics: [] })).toEqual({
      propertyCount: 0,
      projectCount: 0,
      metricCount: 0,
    });
  });

  it("groups projects and metrics by property in property order", () => {
    const grouped = groupRecordsByProperty(["p1", "p2"], [
      { id: "a", propertyId: "p2" },
      { id: "b", propertyId: "p1" },
      { id: "c", propertyId: "p2" },
    ]);
    expect(
      grouped.map((group) => ({
        propertyId: group.propertyId,
        ids: group.records.map((record) => record.id),
      })),
    ).toEqual([
      { propertyId: "p1", ids: ["b"] },
      { propertyId: "p2", ids: ["a", "c"] },
    ]);
  });

  it("ignores records outside the accessible property list and keeps empty groups", () => {
    const grouped = groupRecordsByProperty(["p1", "p2"], [
      { id: "x", propertyId: "someone-else" },
      { id: "y", propertyId: "p2" },
    ]);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]).toEqual({ propertyId: "p1", records: [] });
    expect(grouped[1]).toEqual({
      propertyId: "p2",
      records: [{ id: "y", propertyId: "p2" }],
    });
  });

  it("uses singular and plural count labels", () => {
    expect(recordCountLabel(1, "project", "projects")).toBe("1 project");
    expect(recordCountLabel(3, "project", "projects")).toBe("3 projects");
    expect(recordCountLabel(0, "metric", "metrics")).toBe("0 metrics");
  });
});
