"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { switchPropertyPath } from "@/components/nav";

export interface PropertyOption {
  id: string;
  slug: string;
  name: string;
}

interface PropertySwitcherProps {
  properties: PropertyOption[];
  currentSlug?: string;
}

export function PropertySwitcher({ properties, currentSlug }: PropertySwitcherProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const current = properties.find((property) => property.slug === currentSlug);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return properties;
    return properties.filter((property) =>
      property.name.toLowerCase().includes(needle),
    );
  }, [properties, query]);

  function go(href: string) {
    setOpen(false);
    setQuery("");
    router.push(href);
    router.refresh();
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger
        className={cn(
          buttonVariants({ variant: "outline", size: "lg" }),
          "h-9 w-full justify-between gap-2 rounded-[0.625rem] border-border/80 bg-card px-3 text-left text-sm font-medium",
        )}
        aria-label="Switch property"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent text-[0.6rem] font-semibold text-accent-foreground">
            {current ? current.name.slice(0, 1).toUpperCase() : "All"}
          </span>
          <span className="truncate">
            {current ? current.name : "All properties"}
          </span>
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </PopoverTrigger>

      <PopoverContent align="start" className="w-64 gap-2 p-2">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a property"
            aria-label="Find a property"
            className="h-8 pl-7 text-sm"
          />
        </div>

        <div className="max-h-64 overflow-y-auto">
          <button
            type="button"
            onClick={() => go("/")}
            className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm text-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent"
          >
            <span>All properties</span>
            {!currentSlug ? (
              <Check className="size-3.5 text-primary" aria-hidden />
            ) : null}
          </button>

          {filtered.map((property) => (
            <button
              key={property.id}
              type="button"
              onClick={() => go(switchPropertyPath(pathname, property.slug))}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent"
            >
              <span className="truncate">{property.name}</span>
              {currentSlug === property.slug ? (
                <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
              ) : null}
            </button>
          ))}

          {filtered.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">
              No properties match that name.
            </p>
          ) : null}
        </div>

        <div className="border-t border-border/70 pt-2">
          <button
            type="button"
            onClick={() => go("/properties")}
            className="w-full rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent"
          >
            Manage properties
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
