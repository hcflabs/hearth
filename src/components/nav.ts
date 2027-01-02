export type NavIcon =
  | "overview"
  | "inventory"
  | "projects"
  | "rooms"
  | "pets"
  | "sitting"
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

export type NavGroupKey = "household" | "places" | "admin";

export interface NavGroup {
  key: NavGroupKey;
  label: string;
  items: NavItem[];
}

const HOUSEHOLD_NAV: readonly NavItem[] = [
  { label: "Overview", href: "/", icon: "overview" },
  { label: "Inventory", href: "/inventory", icon: "inventory" },
  { label: "Projects", href: "/projects", icon: "projects" },
  { label: "Rooms", href: "/rooms", icon: "rooms" },
  { label: "Pets", href: "/pets", icon: "pets" },
  { label: "Sitting instructions", href: "/sitting-instructions", icon: "sitting" },
  { label: "Metrics", href: "/metrics", icon: "metrics" },
  { label: "Datasets", href: "/datasets", icon: "datasets" },
  { label: "Booklets", href: "/booklets", icon: "booklets" },
];

const PLACES_NAV: readonly NavItem[] = [
  { label: "Places", href: "/properties", icon: "properties" },
];

const SETTINGS_NAV: NavItem = {
  label: "Settings",
  href: "/settings",
  icon: "settings",
};

const ADMIN_NAV: NavItem = {
  label: "Admin",
  href: "/admin",
  icon: "admin",
};

/**
 * Sidebar groups: the household things you track, the places they live in,
 * and (for app admins) admin. Settings lives in the sidebar footer.
 */
export function visibleNavGroups(isAdmin: boolean): NavGroup[] {
  const groups: NavGroup[] = [
    { key: "household", label: "Household", items: [...HOUSEHOLD_NAV] },
    { key: "places", label: "Places", items: [...PLACES_NAV] },
  ];
  if (isAdmin) {
    groups.push({ key: "admin", label: "Admin", items: [ADMIN_NAV] });
  }
  return groups;
}

/**
 * Flat navigation list for the command palette: the sidebar groups in order,
 * with Settings before Admin.
 */
export function visibleNav(isAdmin: boolean): NavItem[] {
  const items = [...HOUSEHOLD_NAV, ...PLACES_NAV, SETTINGS_NAV];
  if (isAdmin) items.push(ADMIN_NAV);
  return items;
}

/** Footer destination pinned at the bottom of the sidebar. */
export function visibleFooterNav(): NavItem {
  return SETTINGS_NAV;
}

/** Returns the slug for `/p/<slug>/...` paths, or null outside a property. */
export function extractPropertySlug(pathname: string): string | null {
  const match = /^\/p\/([^/]+)(?:\/|$)/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Sidebar destinations are stable global routes. Legacy `/p/<slug>/<module>`
 * deep links keep working through their redirects; the sidebar never rewrites
 * its hrefs based on the current property.
 */
export function navHref(href: string): string {
  return href;
}

const LEGACY_MODULE_BY_HREF: Record<string, string> = {
  "/inventory": "inventory",
  "/projects": "projects",
  "/rooms": "rooms",
  "/metrics": "metrics",
  "/datasets": "datasets",
};

/**
 * Active-state check: exact for overview, prefix for section routes. Legacy
 * `/p/<slug>/<module>` URLs light the matching global section, and `/p/<slug>`
 * lights Overview.
 */
export function isNavActive(pathname: string, href: string): boolean {
  const target = navHref(href);
  const slug = extractPropertySlug(pathname);

  if (target === "/") {
    if (pathname === "/") return true;
    if (!slug) return false;
    return pathname === `/p/${slug}` || pathname === `/p/${slug}/`;
  }

  if (pathname === target || pathname.startsWith(`${target}/`)) return true;

  const legacyModule = LEGACY_MODULE_BY_HREF[target];
  if (!slug || !legacyModule) return false;
  const rest = pathname.slice(`/p/${slug}`.length).replace(/^\//, "");
  const firstSegment = rest.split("/")[0];
  return firstSegment === legacyModule;
}
