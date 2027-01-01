import { expect, it } from "vitest";
import {
  extractPropertySlug,
  isNavActive,
  navHref,
  switchPropertyPath,
  visibleNav,
} from "@/components/nav";

it("preserves the module when switching properties", () => {
  expect(switchPropertyPath("/p/oak/inventory/items/123", "lake")).toBe(
    "/p/lake/inventory/items/123",
  );
  expect(switchPropertyPath("/p/oak", "lake")).toBe("/p/lake");
});

it("falls back to the property overview when not property-scoped", () => {
  expect(switchPropertyPath("/properties", "lake")).toBe("/p/lake");
  expect(switchPropertyPath("/settings", "lake")).toBe("/p/lake");
  expect(switchPropertyPath("/", "lake")).toBe("/p/lake");
});

it("keeps the target slug when switching to the same property", () => {
  expect(switchPropertyPath("/p/oak/projects", "oak")).toBe("/p/oak/projects");
});

it("hides Admin from non-admins", () => {
  expect(visibleNav(false).some((n) => n.href === "/admin")).toBe(false);
  expect(visibleNav(true).some((n) => n.href === "/admin")).toBe(true);
});

it("lists primary navigation in the spec order", () => {
  const labels = visibleNav(false).map((n) => n.label);
  expect(labels.slice(0, 10)).toEqual([
    "Overview",
    "Inventory",
    "Projects",
    "Rooms",
    "Pets",
    "Metrics",
    "Datasets",
    "Booklets",
    "Properties",
    "Settings",
  ]);
});

it("scopes the room catalog under the active property", () => {
  expect(navHref("/rooms", "oak")).toBe("/p/oak/rooms");
  expect(navHref("/rooms", null, "oak")).toBe("/p/oak/rooms");
  expect(isNavActive("/p/oak/rooms/123", "/rooms", "oak")).toBe(true);
  expect(isNavActive("/p/oak/projects", "/rooms", "oak")).toBe(false);
});

it("keeps Pets top-level and never property-prefixed", () => {
  expect(navHref("/pets", "oak")).toBe("/pets");
  expect(navHref("/pets", null)).toBe("/pets");
  expect(navHref("/pets", null, "oak")).toBe("/pets");
  expect(isNavActive("/pets", "/pets", null)).toBe(true);
  expect(isNavActive("/pets", "/pets", "oak")).toBe(true);
  expect(isNavActive("/pets/90000000-0000-4000-8000-000000000001", "/pets", null)).toBe(true);
  expect(isNavActive("/p/oak/pets", "/pets", "oak")).toBe(false);
});

it("prefixes module links with the active property", () => {
  expect(navHref("/", "oak")).toBe("/p/oak");
  expect(navHref("/inventory", "oak")).toBe("/p/oak/inventory");
  expect(navHref("/properties", "oak")).toBe("/properties");
  expect(navHref("/settings", "oak")).toBe("/settings");
  expect(navHref("/admin", "oak")).toBe("/admin");
  expect(navHref("/", null)).toBe("/");
  expect(navHref("/inventory", null)).toBe("/inventory");
});

it("uses the first accessible property for module links on the overview", () => {
  expect(navHref("/", null, "oak")).toBe("/");
  expect(navHref("/inventory", null, "oak")).toBe("/p/oak/inventory");
  expect(navHref("/properties", null, "oak")).toBe("/properties");
  expect(navHref("/settings", null, "oak")).toBe("/settings");
  expect(navHref("/admin", null, "oak")).toBe("/admin");
  expect(isNavActive("/", "/", null, "oak")).toBe(true);
  expect(isNavActive("/p/oak/inventory", "/inventory", null, "oak")).toBe(true);
});

it("marks only the matching section active", () => {
  expect(isNavActive("/p/oak/inventory", "/inventory", "oak")).toBe(true);
  expect(isNavActive("/p/oak/inventory", "/overview", "oak")).toBe(false);
  expect(isNavActive("/p/oak", "/", "oak")).toBe(true);
  expect(isNavActive("/p/oak/projects", "/", "oak")).toBe(false);
  expect(isNavActive("/", "/", null)).toBe(true);
  expect(isNavActive("/inventory", "/", null)).toBe(false);
});

it("extracts the active property slug from a path", () => {
  expect(extractPropertySlug("/p/oak/inventory")).toBe("oak");
  expect(extractPropertySlug("/p/oak")).toBe("oak");
  expect(extractPropertySlug("/properties")).toBeNull();
  expect(extractPropertySlug("/")).toBeNull();
});
