"use client";

import { usePathname, useRouter } from "next/navigation";
import { Home, Plus } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  extractPropertySlug,
  navHref,
  switchPropertyPath,
  visibleNav,
} from "@/components/nav";
import { NAV_ICONS } from "@/components/nav-icons";
import {
  GLOBAL_VIEW_PATH,
  isGlobalViewPath,
  propertyFilterHref,
  type PropertyOption,
} from "@/lib/property-filter";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  properties: PropertyOption[];
  isAdmin: boolean;
}

export function CommandPalette({
  open,
  onOpenChange,
  properties,
  isAdmin,
}: CommandPaletteProps) {
  const router = useRouter();
  const pathname = usePathname();
  const currentSlug = extractPropertySlug(pathname);

  function run(href: string) {
    onOpenChange(false);
    router.push(href);
    router.refresh();
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Search and jump"
      description="Jump to a page, switch property, or start something new."
    >
      <Command>
        <CommandInput placeholder="Search pages and actions..." />
        <CommandList>
        <CommandEmpty>Nothing matches that yet.</CommandEmpty>

        <CommandGroup heading="Pages">
          {visibleNav(isAdmin).map((item) => {
            const Icon = NAV_ICONS[item.icon];
            return (
              <CommandItem
                key={item.href}
                value={`${item.label} ${item.href}`}
                onSelect={() => run(navHref(item.href, currentSlug))}
              >
                <Icon className="size-4 text-muted-foreground" />
                {item.label}
              </CommandItem>
            );
          })}
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Properties">
          <CommandItem
            value="All properties"
            onSelect={() => run(GLOBAL_VIEW_PATH)}
          >
            <Home className="size-4 text-muted-foreground" />
            All properties
          </CommandItem>
          {properties.map((property) => (
            <CommandItem
              key={property.id}
              value={`${property.name} ${property.slug}`}
              onSelect={() =>
                run(
                  isGlobalViewPath(pathname)
                    ? propertyFilterHref(property.id)
                    : switchPropertyPath(pathname, property.slug),
                )
              }
            >
              <Home className="size-4 text-muted-foreground" />
              {property.name}
            </CommandItem>
          ))}
        </CommandGroup>

        {currentSlug ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Create">
              <CommandItem
                value="New item"
                onSelect={() => run(`/p/${currentSlug}/inventory/items/new`)}
              >
                <Plus className="size-4 text-muted-foreground" />
                New item
              </CommandItem>
              <CommandItem
                value="New project"
                onSelect={() => run(`/p/${currentSlug}/projects/new`)}
              >
                <Plus className="size-4 text-muted-foreground" />
                New project
              </CommandItem>
              <CommandItem
                value="New metric"
                onSelect={() => run(`/p/${currentSlug}/metrics/new`)}
              >
                <Plus className="size-4 text-muted-foreground" />
                New metric
              </CommandItem>
              <CommandItem
                value="New dataset"
                onSelect={() => run(`/p/${currentSlug}/datasets/new`)}
              >
                <Plus className="size-4 text-muted-foreground" />
                New dataset
              </CommandItem>
            </CommandGroup>
          </>
        ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
