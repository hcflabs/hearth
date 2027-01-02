import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const read = (rel: string) =>
  existsSync(join(root, rel)) ? readFileSync(join(root, rel), "utf8") : "";

const listPage = "src/app/(app)/admin/places/page.tsx";
const settingsPage = "src/app/(app)/admin/places/[propertyId]/page.tsx";

it("moves the Places pages under Admin and removes the old routes", () => {
  expect(existsSync(join(root, listPage))).toBe(true);
  expect(existsSync(join(root, settingsPage))).toBe(true);
  expect(existsSync(join(root, "src/app/(app)/properties/page.tsx"))).toBe(false);
  expect(
    existsSync(join(root, "src/app/(app)/properties/[propertyId]/settings/page.tsx")),
  ).toBe(false);
});

it("gates the Places list on app admin before fetching and shows the admin chrome", () => {
  const source = read(listPage);
  const adminCheck = source.indexOf("actor.isAdmin");
  const fetch = source.indexOf("listPropertySummaries(actor)");
  expect(adminCheck).toBeGreaterThan(-1);
  expect(fetch).toBeGreaterThan(-1);
  expect(adminCheck).toBeLessThan(fetch);
  expect(source).toContain("<AdminOnlyPanel />");
  expect(source).toContain("<AdminNav />");
  expect(source).toContain("Household admin");
  expect(source).toContain("Places");
  expect(source).toContain("/admin/places/${property.id}");
});

it("gates the place settings page on app admin before fetching and keeps static params", () => {
  const source = read(settingsPage);
  const adminCheck = source.indexOf("actor.isAdmin");
  const fetch = source.indexOf("getProperty(actor");
  expect(adminCheck).toBeGreaterThan(-1);
  expect(fetch).toBeGreaterThan(-1);
  expect(adminCheck).toBeLessThan(fetch);
  expect(source).toContain("<AdminOnlyPanel />");
  expect(source).toContain("<AdminNav />");
  expect(source).toContain("generateStaticParams");
});

it("renders a calm 403 panel with a way back to Overview", () => {
  const panel = read("src/components/admin/admin-only-panel.tsx");
  expect(panel).toContain("Only admins can manage places");
  expect(panel).toContain('href="/"');
});

it("lets the admin layout render the in-shell 403 panel instead of redirecting", () => {
  const layout = read("src/app/(app)/admin/layout.tsx");
  expect(layout).toContain('redirect("/login")');
  expect(layout).not.toContain("if (!actor.isAdmin) redirect");
});

it("lists Places as the first Admin tab", () => {
  const nav = read("src/components/admin/admin-nav.tsx");
  const places = nav.indexOf('href: "/admin/places"');
  const people = nav.indexOf('href: "/admin/users"');
  expect(places).toBeGreaterThan(-1);
  expect(places).toBeLessThan(people);
});

it("points overview and the property form at the new Admin location", () => {
  const overview = read("src/app/(app)/page.tsx");
  expect(overview).not.toContain('"/properties"');
  expect(overview).toContain('"/admin/places"');
  const form = read("src/components/properties/property-form.tsx");
  expect(form).toContain('router.push("/admin/places")');
});