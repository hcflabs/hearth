import { expect, it } from "vitest";
import {
  extractPropertySlug,
  householdNavItems,
  isNavActive,
  navHref,
  visibleFooterNav,
  visibleNav,
  visibleNavGroups,
} from "@/components/nav";
import { NAV_ITEM_IDS } from "@/lib/nav-layout";

it("groups the sidebar into Household and Admin only", () => {
  const groups = visibleNavGroups(false);
  expect(groups.map((group) => ({ key: group.key, label: group.label }))).toEqual([
    { key: "household", label: "Household" },
  ]);
  expect(groups[0]?.items.map((item) => item.label)).toEqual([
    "Overview",
    "Inventory",
    "Projects",
    "Rooms",
    "Pets",
    "Sitting instructions",
    "Metrics",
    "Datasets",
    "Booklets",
  ]);

  const adminGroups = visibleNavGroups(true);
  expect(adminGroups.map((group) => group.key)).toEqual(["household", "admin"]);
  expect(adminGroups[1]?.items.map((item) => item.label)).toEqual(["Admin"]);
});

it("has no standalone Places destination in the sidebar or palette", () => {
  for (const isAdmin of [false, true]) {
    const items = visibleNavGroups(isAdmin).flatMap((group) => group.items);
    expect(items.some((item) => item.href.startsWith("/properties"))).toBe(false);
    expect(visibleNav(isAdmin).some((item) => item.href.startsWith("/properties"))).toBe(false);
  }
});

it("keeps Settings as a footer destination, not a sidebar group", () => {
  expect(visibleFooterNav()).toEqual({ label: "Settings", href: "/settings", icon: "settings" });
  expect(visibleNavGroups(false).flatMap((group) => group.items).some((item) => item.href === "/settings")).toBe(false);
});

it("hides Admin from non-admins in the flat palette list", () => {
  expect(visibleNav(false).some((n) => n.href === "/admin")).toBe(false);
  expect(visibleNav(true).some((n) => n.href === "/admin")).toBe(true);
});

it("lists flat navigation in the spec order with Settings before Admin", () => {
  const labels = visibleNav(true).map((n) => n.label);
  expect(labels).toEqual([
    "Overview",
    "Inventory",
    "Projects",
    "Rooms",
    "Pets",
    "Sitting instructions",
    "Metrics",
    "Datasets",
    "Booklets",
    "Settings",
    "Admin",
  ]);
});

it("uses stable top-level destinations for every sidebar link", () => {
  expect(navHref("/")).toBe("/");
  expect(navHref("/inventory")).toBe("/inventory");
  expect(navHref("/projects")).toBe("/projects");
  expect(navHref("/rooms")).toBe("/rooms");
  expect(navHref("/pets")).toBe("/pets");
  expect(navHref("/sitting-instructions")).toBe("/sitting-instructions");
  expect(navHref("/booklets")).toBe("/booklets");
  expect(navHref("/settings")).toBe("/settings");
  expect(navHref("/admin")).toBe("/admin");
});

it("gives every customizable Household item a stable id in default order", () => {
  expect(householdNavItems().map((item) => item.id)).toEqual([
    "overview",
    "inventory",
    "projects",
    "rooms",
    "pets",
    "sitting-instructions",
    "metrics",
    "datasets",
    "booklets",
  ]);
  expect(householdNavItems().map((item) => item.id)).toEqual([...NAV_ITEM_IDS]);
});

it("keeps Pets active on detail pages and never property-prefixed", () => {
  expect(isNavActive("/pets", "/pets")).toBe(true);
  expect(isNavActive("/pets/90000000-0000-4000-8000-000000000001", "/pets")).toBe(true);
  expect(isNavActive("/p/oak/pets", "/pets")).toBe(false);
});

it("exposes Sitting instructions as a top-level destination with its own active state", () => {
  expect(visibleNav(false).find((item) => item.label === "Sitting instructions")).toEqual({
    id: "sitting-instructions",
    label: "Sitting instructions",
    href: "/sitting-instructions",
    icon: "sitting",
  });
  expect(visibleNavGroups(false)[0]?.items.some((item) => item.href === "/sitting-instructions")).toBe(true);
  expect(isNavActive("/sitting-instructions", "/sitting-instructions")).toBe(true);
  expect(isNavActive("/pets", "/sitting-instructions")).toBe(false);
});

it("lights global sections on unified routes and legacy property URLs", () => {
  expect(isNavActive("/inventory", "/inventory")).toBe(true);
  expect(isNavActive("/inventory/items/123", "/inventory")).toBe(true);
  expect(isNavActive("/p/oak/inventory", "/inventory")).toBe(true);
  expect(isNavActive("/p/oak/inventory/items/123", "/inventory")).toBe(true);
  expect(isNavActive("/p/oak/projects", "/projects")).toBe(true);
  expect(isNavActive("/p/oak/rooms/123", "/rooms")).toBe(true);
  expect(isNavActive("/p/oak/projects", "/inventory")).toBe(false);
});

it("lights Overview on the portfolio overview and the legacy place overview", () => {
  expect(isNavActive("/", "/")).toBe(true);
  expect(isNavActive("/p/oak", "/")).toBe(true);
  expect(isNavActive("/p/oak/projects", "/")).toBe(false);
  expect(isNavActive("/inventory", "/")).toBe(false);
});

it("extracts the active property slug from a path", () => {
  expect(extractPropertySlug("/p/oak/inventory")).toBe("oak");
  expect(extractPropertySlug("/p/oak")).toBe("oak");
  expect(extractPropertySlug("/properties")).toBeNull();
  expect(extractPropertySlug("/")).toBeNull();
});
