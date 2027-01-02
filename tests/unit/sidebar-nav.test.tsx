import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SidebarNav } from "@/components/sidebar/sidebar-nav";
import { DEFAULT_NAV_LAYOUT, type NavLayout } from "@/lib/nav-layout";
import type { NavLayoutController } from "@/components/sidebar/use-nav-layout";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

function controllerFor(layout: NavLayout): NavLayoutController {
  return {
    layout,
    announcement: "",
    isDefault: true,
    pin: vi.fn(),
    unpin: vi.fn(),
    hide: vi.fn(),
    show: vi.fn(),
    move: vi.fn(),
    reset: vi.fn(),
    undoReset: vi.fn(),
  };
}

function render(layout: NavLayout): string {
  return renderToStaticMarkup(
    createElement(SidebarNav, {
      pathname: "/",
      controller: controllerFor(layout),
      onNavigate: vi.fn(),
      adminItems: [],
    }),
  );
}

describe("SidebarNav", () => {
  it("renders the Household items in the default order", () => {
    const html = render(DEFAULT_NAV_LAYOUT);
    expect(html).toContain("Household");
    expect(html.indexOf("Overview")).toBeLessThan(html.indexOf("Inventory"));
    expect(html.indexOf("Inventory")).toBeLessThan(html.indexOf("Projects"));
  });

  it("renders pinned items above the Household section", () => {
    const html = render({
      version: 1,
      pinned: ["projects"],
      order: ["overview", "inventory", "projects", "rooms", "pets", "sitting-instructions", "metrics", "datasets", "booklets"],
      hidden: [],
    });
    expect(html).toContain("Pinned");
    expect(html.indexOf("Pinned")).toBeLessThan(html.indexOf("Household"));
    expect(html.indexOf("Projects")).toBeLessThan(html.indexOf("Overview"));
  });

  it("keeps hidden items reachable under More", () => {
    const html = render({
      version: 1,
      pinned: [],
      order: ["overview", "inventory", "projects", "rooms", "pets", "sitting-instructions", "metrics", "datasets", "booklets"],
      hidden: ["metrics"],
    });
    expect(html).toContain("More (1)");
    expect(html).toContain('aria-expanded="false"');
    // The disclosure's ids are unique per rendered instance.
    expect(html).toMatch(/aria-controls="sidebar-more-[^"]+"/);
  });

  it("omits the clear message when the Household section is empty only because items are pinned", () => {
    const html = render({
      version: 1,
      pinned: ["overview"],
      order: ["inventory", "projects", "rooms", "pets", "sitting-instructions", "metrics", "datasets", "booklets"],
      hidden: [],
    });
    expect(html).toContain("Pinned");
    expect(html).not.toContain("Your sidebar is clear");
  });

  it("shows the clear message when every item is hidden", () => {
    const html = render({
      version: 1,
      pinned: [],
      order: ["overview", "inventory", "projects", "rooms", "pets", "sitting-instructions", "metrics", "datasets", "booklets"],
      hidden: ["overview", "inventory", "projects", "rooms", "pets", "sitting-instructions", "metrics", "datasets", "booklets"],
    });
    expect(html).toContain("Your sidebar is clear");
    expect(html).toContain("More (9)");
  });

  it("uses list semantics and the reorder hint for each customizable row", () => {
    const html = render(DEFAULT_NAV_LAYOUT);
    expect(html).toContain("<ul");
    expect(html).toContain("<li");
    expect(html).toContain("Alt plus up or down arrows to reorder.");
    // The hint's id is unique per rendered instance.
    expect(html).toMatch(/aria-describedby="[^"]*-reorder-hint"/);
    expect(html).toContain('aria-label="Options for Inventory"');
  });

  it("does not use listbox or application roles", () => {
    const html = render(DEFAULT_NAV_LAYOUT);
    expect(html).not.toContain('role="listbox"');
    expect(html).not.toContain('role="application"');
  });

  it("uses motion-safe transitions only", () => {
    const html = render(DEFAULT_NAV_LAYOUT);
    expect(html).not.toMatch(/transition-[a-z]+ duration/);
  });
});
