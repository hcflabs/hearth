import { describe, expect, it } from "vitest";
import {
  GLOBAL_VIEW_PATH,
  isGlobalViewPath,
  propertyFilterHref,
  propertySlugFromPathname,
  resolvePropertyFilterId,
} from "@/lib/property-filter";

const properties = [
  { id: "11111111-1111-1111-1111-111111111111", slug: "oak", name: "Oak Cottage" },
  { id: "22222222-2222-2222-2222-222222222222", slug: "lake view", name: "Lake View" },
];

describe("property filter helpers", () => {
  it("defaults to all properties with a clean global view URL", () => {
    expect(GLOBAL_VIEW_PATH).toBe("/global");
    expect(propertyFilterHref(null)).toBe("/global");
    expect(propertyFilterHref(undefined)).toBe("/global");
    expect(propertyFilterHref("   ")).toBe("/global");
  });

  it("drives the property_id query parameter for the global aggregation API", () => {
    expect(propertyFilterHref(properties[0].id)).toBe(
      `/global?property_id=${properties[0].id}`,
    );
    expect(propertyFilterHref("id with spaces")).toBe(
      "/global?property_id=id%20with%20spaces",
    );
  });

  it("recognises global view paths without matching lookalikes", () => {
    expect(isGlobalViewPath("/global")).toBe(true);
    expect(isGlobalViewPath("/global/")).toBe(true);
    expect(isGlobalViewPath("/global/details")).toBe(true);
    expect(isGlobalViewPath("/globalx")).toBe(false);
    expect(isGlobalViewPath("/")).toBe(false);
  });

  it("extracts and decodes property slugs from property-scoped paths", () => {
    expect(propertySlugFromPathname("/p/oak/inventory")).toBe("oak");
    expect(propertySlugFromPathname("/p/lake%20view/projects")).toBe("lake view");
    expect(propertySlugFromPathname("/global")).toBeNull();
    expect(propertySlugFromPathname("/")).toBeNull();
  });

  it("defaults the filter to All properties on the global view", () => {
    expect(resolvePropertyFilterId("/global", null, properties)).toBeNull();
    expect(resolvePropertyFilterId("/global", "", properties)).toBeNull();
    expect(resolvePropertyFilterId("/", null, properties)).toBeNull();
  });

  it("narrows to an accessible property_id from the query string", () => {
    expect(
      resolvePropertyFilterId("/global", properties[1].id, properties),
    ).toBe(properties[1].id);
  });

  it("falls back to All properties for unknown or inaccessible ids", () => {
    expect(
      resolvePropertyFilterId(
        "/global",
        "33333333-3333-3333-3333-333333333333",
        properties,
      ),
    ).toBeNull();
  });

  it("reflects the active property on property-scoped pages", () => {
    expect(resolvePropertyFilterId("/p/oak/inventory", null, properties)).toBe(
      properties[0].id,
    );
    expect(
      resolvePropertyFilterId("/p/oak/projects", properties[1].id, properties),
    ).toBe(properties[0].id);
    expect(
      resolvePropertyFilterId("/p/lake%20view/metrics", null, properties),
    ).toBe(properties[1].id);
  });
});
