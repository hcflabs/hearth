import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GlobalView } from "@/components/global/global-view";
import type { GlobalAggregation } from "@/server/services/aggregation";

function baseMeta(overrides: Partial<GlobalAggregation["meta"]> = {}): GlobalAggregation["meta"] {
  return {
    propertyId: null,
    limit: 200,
    propertyCount: 0,
    projectTotal: 0,
    projectsTruncated: false,
    metricTotal: 0,
    metricsTruncated: false,
    ...overrides,
  };
}

function render(aggregation: GlobalAggregation, isAdmin = false): string {
  return renderToStaticMarkup(createElement(GlobalView, { aggregation, isAdmin }));
}

describe("GlobalView states", () => {
  it("shows the empty state when the user has no properties", () => {
    const html = render(
      {
        properties: [],
        projects: [],
        metrics: [],
        meta: baseMeta(),
      },
      true,
    );
    expect(html).toContain("No properties yet");
    expect(html).toContain("Add a property");
  });

  it("explains a filtered property that isn't available and links back to all properties", () => {
    const propertyId = "11111111-1111-4111-8111-111111111111";
    const html = render({
      properties: [],
      projects: [],
      metrics: [],
      meta: baseMeta({ propertyId }),
    });
    expect(html).toContain("That property wasn&#x27;t found");
    expect(html).toContain("Show all properties");
    expect(html).toContain("/global");
  });

  it("renders every property, project, and metric with counts", () => {
    const now = new Date("2026-12-31T00:00:00.000Z");
    const aggregation: GlobalAggregation = {
      properties: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          slug: "oak-house",
          name: "Oak House",
          kind: "primary_residence",
          currency: "USD",
          archivedAt: null,
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          slug: "lake-cabin",
          name: "Lake Cabin",
          kind: "secondary",
          currency: "USD",
          archivedAt: null,
        },
      ] as GlobalAggregation["properties"],
      projects: [
        {
          id: "33333333-3333-4333-8333-333333333333",
          propertyId: "11111111-1111-4111-8111-111111111111",
          name: "Rewire the kitchen",
          status: "active",
          priority: "high",
          budgetCents: 100000,
        },
        {
          id: "44444444-4444-4444-8444-444444444444",
          propertyId: "22222222-2222-4222-8222-222222222222",
          name: "Deck repair",
          status: "planned",
          priority: "medium",
          budgetCents: 0,
        },
      ] as GlobalAggregation["projects"],
      metrics: [
        {
          id: "55555555-5555-4555-8555-555555555555",
          propertyId: "11111111-1111-4111-8111-111111111111",
          name: "Electricity use",
          kind: "measurement",
          aggregation: "sum",
          unit: "kWh",
          latestValue: 12.5,
          targetValue: 15,
          targetDelta: -2.5,
          createdAt: now,
        },
        {
          id: "66666666-6666-4666-8666-666666666666",
          propertyId: "22222222-2222-4222-8222-222222222222",
          name: "Water use",
          kind: "measurement",
          aggregation: "sum",
          unit: "L",
          latestValue: 18,
          targetValue: 10,
          targetDelta: 8,
          createdAt: now,
        },
      ] as GlobalAggregation["metrics"],
      meta: baseMeta({
        propertyCount: 2,
        projectTotal: 2,
        metricTotal: 2,
      }),
    };

    const html = render(aggregation, true);
    expect(html).toContain("Oak House");
    expect(html).toContain("Lake Cabin");
    expect(html).toContain("Rewire the kitchen");
    expect(html).toContain("Deck repair");
    expect(html).toContain("Electricity use");
    expect(html).toContain("Water use");
    expect(html).toContain("Over target");
    expect(html).toContain("Within target");
    expect(html).not.toContain("No properties yet");
  });
});
