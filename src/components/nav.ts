export type NavIcon =
  | "overview"
  | "inventory"
  | "projects"
  | "rooms"
  | "pets"
  | "metrics"
  | "datasets"
  | "booklets"
  | "properties"
  | "settings"
  | "admin";

export interface NavItem {
  label: string;
  href: string;
  icon: NavIcon;
}

const PRIMARY_NAV: readonly NavItem[] = [
  { label: "Overview", href: "/", icon: "overview" },
  { label: "Inventory", href: "/inventory", icon: "inventory" },
  { label: "Projects", href: "/projects", icon: "projects" },
  { label: "Rooms", href: "/rooms", icon: "rooms" },
  { label: "Pets", href: "/pets", icon: "pets" },
  { label: "Metrics", href: "/metrics", icon: "metrics" },
  { label: "Datasets", href: "/datasets", icon: "datasets" },
  { label: "Booklets", href: "/booklets", icon: "booklets" },
  { label: "Properties", href: "/properties", icon: "properties" },
  { label: "Settings", href: "/settings", icon: "settings" },
];

const ADMIN_NAV: NavItem = {
  label: "Admin",
  href: "/admin",
  icon: "admin",
};

/** Primary navigation in spec order; Admin is added for app admins only. */
export function visibleNav(isAdmin: boolean): NavItem[] {
  const items = [...PRIMARY_NAV];
  if (isAdmin) items.push(ADMIN_NAV);
  return items;
}

/**
 * Replaces the `/p/<oldSlug>` segment with `/p/<newSlug>`, preserving the
 * module path. Paths outside a property scope land on the property overview.
 */
export function switchPropertyPath(pathname: string, slug: string): string {
  const match = /^\/p\/[^/]+(\/.*)?$/.exec(pathname);
  if (!match) return `/p/${slug}`;
  return `/p/${slug}${match[1] ?? ""}`;
}

/** Returns the slug for `/p/<slug>/...` paths, or null outside a property. */
export function extractPropertySlug(pathname: string): string | null {
  const match = /^\/p\/([^/]+)(?:\/|$)/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Prefixes a module href with the current property when one is active.
 * Global destinations (Properties, Settings, Admin) stay unprefixed.
 */
export function navHref(
  href: string,
  currentSlug: string | null,
  fallbackSlug: string | null = null,
): string {
  if (!currentSlug) {
    if (!fallbackSlug) return href;
    if (
      href === "/" ||
      href === "/properties" ||
      href === "/settings" ||
      href === "/pets" ||
      href === "/booklets" ||
      href.startsWith("/admin")
    ) {
      return href;
    }
    return `/p/${fallbackSlug}${href}`;
  }
  if (href === "/") return `/p/${currentSlug}`;
  if (
    href === "/properties" ||
    href === "/settings" ||
    href === "/pets" ||
    href === "/booklets" ||
    href.startsWith("/admin")
  ) {
    return href;
  }
  return `/p/${currentSlug}${href}`;
}

/** Active-state check: exact for overview, prefix for section routes. */
export function isNavActive(
  pathname: string,
  href: string,
  currentSlug: string | null,
  fallbackSlug: string | null = null,
): boolean {
  const target = navHref(href, currentSlug, fallbackSlug);
  if (target === "/" || target === `/p/${currentSlug ?? ""}`) {
    return pathname === target;
  }
  return pathname === target || pathname.startsWith(`${target}/`);
}
