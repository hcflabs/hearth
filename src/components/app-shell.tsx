"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Flame,
  LogOut,
  Menu,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  UserRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { authClient } from "@/lib/auth-client";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import type { PlaceOption } from "@/lib/place-filter";
import { CommandPalette } from "@/components/command-palette";
import { GitHubRepoLink } from "@/components/github-links";
import { NAV_ICONS } from "@/components/nav-icons";
import {
  extractPropertySlug,
  isNavActive,
  navHref,
  visibleFooterNav,
  visibleNavGroups,
  type NavItem,
} from "@/components/nav";

type PropertyOption = PlaceOption;

interface ShellActor {
  name: string;
  email: string;
  isAdmin: boolean;
}

interface AppShellProps {
  actor: ShellActor;
  properties: PropertyOption[];
  children: ReactNode;
}

const MODULE_LABELS: Record<string, string> = {
  inventory: "Inventory",
  projects: "Projects",
  rooms: "Rooms",
  pets: "Pets",
  "sitting-instructions": "Sitting instructions",
  metrics: "Metrics",
  datasets: "Datasets",
  admin: "Admin",
  settings: "Settings",
  places: "Places",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DETAIL_LABELS: Record<string, string> = {
  inventory: "Item details",
  projects: "Project details",
  metrics: "Metric details",
  datasets: "Dataset details",
  pets: "Pet details",
  rooms: "Room details",
  booklets: "Booklet details",
};

interface Crumb {
  label: string;
  href?: string;
}

export function buildCrumbs(pathname: string, properties: PropertyOption[]): Crumb[] {
  const slug = extractPropertySlug(pathname);
  const segments = pathname.split("/").filter(Boolean);

  if (slug) {
    const property = properties.find((item) => item.slug === slug);
    const crumbs: Crumb[] = [
      { label: property?.name ?? "Property", href: `/p/${slug}` },
    ];
    const rest = segments.slice(2);
    const moduleKey = rest[0];
    if (moduleKey && MODULE_LABELS[moduleKey]) {
      crumbs.push({
        label: MODULE_LABELS[moduleKey],
        href: rest.length > 1 ? `/p/${slug}/${moduleKey}` : undefined,
      });
      const detail = rest.slice(1).filter((part) => part !== "items");
      if (moduleKey === "rooms" && detail.length > 0) {
        crumbs.push({ label: "Room details" });
      } else if (detail.length === 1 && UUID_PATTERN.test(detail[0])) {
        crumbs.push({ label: DETAIL_LABELS[moduleKey] ?? "Details" });
      } else {
        for (const part of detail) {
          crumbs.push({
            label: UUID_PATTERN.test(part)
              ? (DETAIL_LABELS[moduleKey] ?? "Details")
              : prettifySegment(part),
          });
        }
      }
    }
    return crumbs;
  }

  const crumbs: Crumb[] = [];
  const top = segments[0];
  if (!top) {
    // The portfolio overview has a single crumb.
    crumbs.push({ label: "Overview" });
    return crumbs;
  }
  crumbs.push({
    label: MODULE_LABELS[top] ?? prettifySegment(top),
    href: segments.length > 1 ? `/${top}` : undefined,
  });
  for (const part of segments.slice(1)) {
    if (top === "pets") {
      crumbs.push({ label: part === "new" ? "Add a pet" : "Pet details" });
    } else if (top === "admin" && part === "places") {
      crumbs.push({
        label: "Places",
        href: segments.length > 2 ? "/admin/places" : undefined,
      });
    } else if (UUID_PATTERN.test(part)) {
      const property = properties.find((item) => item.id === part);
      crumbs.push({ label: property?.name ?? "Details" });
    } else {
      crumbs.push({ label: prettifySegment(part) });
    }
  }
  return crumbs;
}

function prettifySegment(segment: string): string {
  const decoded = decodeURIComponent(segment).replace(/[-_]/g, " ");
  return decoded.charAt(0).toUpperCase() + decoded.slice(1);
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "H";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function SidebarLink({
  item,
  pathname,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  onNavigate: () => void;
}) {
  const Icon = NAV_ICONS[item.icon];
  const href = navHref(item.href);
  const active = isNavActive(pathname, item.href);

  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex items-center gap-2.5 rounded-[0.625rem] px-3 py-2 text-sm font-medium transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring",
        active
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
      )}
    >
      {active ? (
        <span
          aria-hidden
          className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-primary"
        />
      ) : null}
      <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
      <span>{item.label}</span>
    </Link>
  );
}

function UserMenu({
  actor,
  onNavigate,
  compact = false,
}: {
  actor: ShellActor;
  onNavigate: () => void;
  compact?: boolean;
}) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      await authClient.signOut();
    } finally {
      setSigningOut(false);
      onNavigate();
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          compact
            ? cn(
                buttonVariants({ variant: "ghost", size: "icon" }),
                "size-10 rounded-full sm:size-8",
              )
            : cn(
                buttonVariants({ variant: "ghost", size: "lg" }),
                "h-10 w-full justify-start gap-2.5 rounded-[0.625rem] px-2 text-left",
              ),
        )}
        aria-label={compact ? `Account menu for ${actor.name}` : undefined}
      >
        <span
          aria-hidden={compact ? true : undefined}
          className={cn(
            "flex shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground",
            compact ? "size-8" : "size-7",
          )}
        >
          {initials(actor.name)}
        </span>
        {compact ? null : (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground">
              {actor.name}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {actor.email}
            </span>
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={compact ? "end" : "start"}
        side={compact ? "bottom" : "top"}
        className="w-56"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 py-1.5">
            <span className="block text-sm font-medium text-foreground">{actor.name}</span>
            <span className="block truncate text-xs font-normal text-muted-foreground">
              {actor.email}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              onNavigate();
              router.push("/settings");
            }}
          >
            <UserRound className="size-4" />
            Profile and settings
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              onNavigate();
              router.push("/settings?tab=appearance");
            }}
          >
            <Palette className="size-4" />
            Appearance
          </DropdownMenuItem>
          <DropdownMenuItem onClick={signOut} disabled={signingOut}>
            <LogOut className="size-4" />
            {signingOut ? "Signing out..." : "Sign out"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarPanel({
  actor,
  pathname,
  onNavigate,
}: {
  actor: ShellActor;
  pathname: string;
  onNavigate: () => void;
}) {
  const groups = visibleNavGroups(actor.isAdmin);
  const settingsItem = visibleFooterNav();

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="space-y-3 px-4 pt-5 pb-4">
        <Link
          href="/"
          onClick={onNavigate}
          className="inline-flex items-center gap-2.5 text-foreground"
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Flame className="size-4" strokeWidth={1.5} aria-hidden />
          </span>
          <span className="font-heading text-lg font-semibold tracking-tight">
            Hearth
          </span>
        </Link>
      </div>

      <nav aria-label="Main" className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {groups.map((group) => (
          <div
            key={group.key}
            className={
              group.key === "admin"
                ? "border-t border-sidebar-border pt-4"
                : undefined
            }
          >
            <p className="px-3 pb-2 text-[0.65rem] font-medium uppercase tracking-[0.18em] text-muted-foreground">
              {group.label}
            </p>
            <div className="space-y-1">
              {group.items.map((item) => (
                <SidebarLink
                  key={item.href}
                  item={item}
                  pathname={pathname}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="space-y-1 border-t border-sidebar-border px-3 py-3">
        <SidebarLink
          item={settingsItem}
          pathname={pathname}
          onNavigate={onNavigate}
        />
        <UserMenu actor={actor} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

export function AppShell({ actor, properties, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const currentSlug = extractPropertySlug(pathname);
  const activeSlug = currentSlug ?? properties[0]?.slug ?? null;
  const activePropertyName =
    properties.find((property) => property.slug === activeSlug)?.name ??
    properties[0]?.name ??
    null;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const crumbs = buildCrumbs(pathname, properties);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const quickAddItems = activeSlug
    ? [
        { label: "New item", href: `/p/${activeSlug}/inventory/items/new` },
        { label: "New project", href: `/p/${activeSlug}/projects/new` },
        { label: "New metric", href: `/p/${activeSlug}/metrics/new` },
        { label: "New dataset", href: `/p/${activeSlug}/datasets/new` },
      ]
    : [];

  return (
    <div className="flex min-h-screen bg-background">
      {sidebarCollapsed ? null : (
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 self-start overflow-hidden border-r border-sidebar-border lg:flex lg:flex-col">
          <SidebarPanel
            actor={actor}
            pathname={pathname}
            onNavigate={() => setMobileNavOpen(false)}
          />
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border/70 bg-background px-3 sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            aria-label={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
            aria-pressed={sidebarCollapsed}
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
            className="hidden lg:inline-flex"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="size-4" strokeWidth={1.5} aria-hidden />
            ) : (
              <PanelLeftClose className="size-4" strokeWidth={1.5} aria-hidden />
            )}
          </Button>

          <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
            <SheetTrigger
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon" }),
                "size-10 lg:hidden",
              )}
              aria-label="Open navigation"
            >
              <Menu className="size-4" strokeWidth={1.5} aria-hidden />
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-0">
              <SheetHeader className="sr-only">
                <SheetTitle>Navigation</SheetTitle>
              </SheetHeader>
              <SidebarPanel
                actor={actor}
                pathname={pathname}
                onNavigate={() => setMobileNavOpen(false)}
              />
            </SheetContent>
          </Sheet>

          <Breadcrumb className="min-w-0 flex-1">
            <BreadcrumbList className="text-sm">
              {crumbs.map((crumb, index) => {
                const last = index === crumbs.length - 1;
                return (
                  <Fragment key={`${crumb.label}-${index}`}>
                    <BreadcrumbItem className="min-w-0">
                      {last || !crumb.href ? (
                        <BreadcrumbPage className="truncate">
                          {crumb.label}
                        </BreadcrumbPage>
                      ) : (
                        <Link
                          href={crumb.href}
                          className="inline-flex min-h-10 items-center truncate rounded-sm transition-colors hover:text-foreground sm:min-h-0"
                        >
                          {crumb.label}
                        </Link>
                      )}
                    </BreadcrumbItem>
                    {!last ? <BreadcrumbSeparator /> : null}
                  </Fragment>
                );
              })}
            </BreadcrumbList>
          </Breadcrumb>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPaletteOpen(true)}
              className="h-10 gap-2 rounded-[0.625rem] border-border/80 bg-card px-2.5 text-muted-foreground sm:h-8"
              aria-label="Search ⌘K"
            >
              <Search className="size-3.5" strokeWidth={1.5} aria-hidden />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden rounded border border-border px-1 font-sans text-[0.65rem] text-muted-foreground sm:inline">
                ⌘K
              </kbd>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  buttonVariants({ variant: "outline", size: "sm" }),
                  "h-10 gap-1.5 rounded-[0.625rem] border-border/80 bg-card px-2.5 sm:h-8",
                )}
                aria-label="Quick add"
                disabled={!activeSlug}
              >
                <Plus className="size-3.5" strokeWidth={1.5} aria-hidden />
                <span className="hidden sm:inline">Add</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="px-2 py-1.5 text-xs text-muted-foreground">
                    {activePropertyName
                      ? `Add to ${activePropertyName}`
                      : "Add"}
                  </DropdownMenuLabel>
                  {quickAddItems.map((item) => (
                    <DropdownMenuItem
                      key={item.href}
                      onClick={() => {
                        router.push(item.href);
                        router.refresh();
                      }}
                    >
                      {item.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <GitHubRepoLink />

            <Button
              variant="ghost"
              size="icon"
              aria-label="Alerts"
              className="relative size-10 sm:size-8"
            >
              <Bell className="size-4" strokeWidth={1.5} aria-hidden />
            </Button>

            <UserMenu
              actor={actor}
              onNavigate={() => setMobileNavOpen(false)}
              compact
            />
          </div>
        </header>

        <main className="flex-1">{children}</main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        properties={properties}
        isAdmin={actor.isAdmin}
      />
    </div>
  );
}
