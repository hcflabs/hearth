import { expect, it } from "vitest";
import { buildCrumbs } from "@/components/app-shell";

it("builds the overview breadcrumb without a root group crumb", () => {
  expect(buildCrumbs("/", [])).toEqual([{ label: "Overview" }]);
});

it("starts global route breadcrumbs at the section", () => {
  expect(buildCrumbs("/inventory", [])).toEqual([
    { label: "Inventory", href: undefined },
  ]);
  expect(buildCrumbs("/inventory/items/90000000-0000-4000-8000-000000000001", [])).toEqual([
    { label: "Inventory", href: "/inventory" },
    { label: "Items" },
    { label: "Details" },
  ]);
});

it("keeps place-scoped breadcrumbs location-based", () => {
  expect(
    buildCrumbs("/p/oak/inventory", [{ id: "1", name: "Oak House", slug: "oak" }]),
  ).toEqual([
    { label: "Oak House", href: "/p/oak" },
    { label: "Inventory", href: undefined },
  ]);
});

it("shows Admin > Places for the admin places list", () => {
  expect(buildCrumbs("/admin/places", [])).toEqual([
    { label: "Admin", href: "/admin" },
    { label: "Places" },
  ]);
});

it("shows Admin > Places > <place name> for a place settings page", () => {
  const id = "90000000-0000-4000-8000-000000000001";
  expect(
    buildCrumbs(`/admin/places/${id}`, [{ id, name: "Oak House", slug: "oak" }]),
  ).toEqual([
    { label: "Admin", href: "/admin" },
    { label: "Places", href: "/admin/places" },
    { label: "Oak House" },
  ]);
});
