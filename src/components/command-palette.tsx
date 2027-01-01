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
  visibleNav,
} from "@/components/nav";
import { NAV_ICONS } from "@/components/nav-icons";
import type { PlaceOption } from "@/lib/place-filter";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  properties: PlaceOption[];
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
  const createSlug = currentSlug ?? properties[0]?.slug ?? null;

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
      description="Jump to a page, open a place, or start something new."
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
                onSelect={() => run(navHref(item.href))}
              >
                <Icon className="size-4 text-muted-foreground" />
                {item.label}
              </CommandItem>
            );
          })}
        </CommandGroup>

        {properties.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Places">
              {properties.map((property) => (
                <CommandItem
                  key={property.id}
                  value={`${property.name} ${property.slug}`}
                  onSelect={() => run(`/p/${property.slug}`)}
                >
                  <Home className="size-4 text-muted-foreground" />
                  {property.name}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        {createSlug ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Create">
              <CommandItem
                value="New item"
                onSelect={() => run(`/p/${createSlug}/inventory/items/new`)}
              >
                <Plus className="size-4 text-muted-foreground" />
                New item
              </CommandItem>
              <CommandItem
                value="New project"
                onSelect={() => run(`/p/${createSlug}/projects/new`)}
              >
                <Plus className="size-4 text-muted-foreground" />
                New project
              </CommandItem>
              <CommandItem
                value="New metric"
                onSelect={() => run(`/p/${createSlug}/metrics/new`)}
              >
                <Plus className="size-4 text-muted-foreground" />
                New metric
              </CommandItem>
              <CommandItem
                value="New dataset"
                onSelect={() => run(`/p/${createSlug}/datasets/new`)}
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
