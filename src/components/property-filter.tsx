"use client";

import { Suspense, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronsUpDown, ListFilter, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  PROPERTY_FILTER_PARAM,
  propertyFilterHref,
  resolvePropertyFilterId,
  type PropertyOption,
} from "@/lib/property-filter";

interface PropertyFilterProps {
  properties: PropertyOption[];
}

const TRIGGER_CLASS = cn(
  buttonVariants({ variant: "outline", size: "lg" }),
  "h-9 w-full justify-between gap-2 rounded-[0.625rem] border-border/80 bg-card px-3 text-left text-sm font-medium",
);

function FilterTriggerContent({ label }: { label: string }) {
  return (
    <>
      <span className="flex min-w-0 items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <ListFilter className="size-3" strokeWidth={1.5} aria-hidden />
        </span>
        <span className="truncate">{label}</span>
      </span>
      <ChevronsUpDown
        className="size-3.5 shrink-0 text-muted-foreground"
        aria-hidden
      />
    </>
  );
}

function PropertyFilterControl({ properties }: PropertyFilterProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const selectedId = useMemo(
    () =>
      resolvePropertyFilterId(
        pathname,
        searchParams.get(PROPERTY_FILTER_PARAM),
        properties,
      ),
    [pathname, properties, searchParams],
  );
  const selected = properties.find((property) => property.id === selectedId);
  const label = selected ? selected.name : "All properties";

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
        className={TRIGGER_CLASS}
        aria-label={`Filter by property: ${label}`}
      >
        <FilterTriggerContent label={label} />
      </PopoverTrigger>

      <PopoverContent align="start" className="w-64 gap-2 p-2">
        <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">
          Filter the global view
        </p>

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
            onClick={() => go(propertyFilterHref(null))}
            className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm text-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent"
          >
            <span>All properties</span>
            {selectedId === null ? (
              <Check className="size-3.5 text-primary" aria-hidden />
            ) : null}
          </button>

          {filtered.map((property) => (
            <button
              key={property.id}
              type="button"
              onClick={() => go(propertyFilterHref(property.id))}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent"
            >
              <span className="truncate">{property.name}</span>
              {selectedId === property.id ? (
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

/**
 * Property filter for the unified global view. "All properties" is the
 * default; picking one navigates to `/global?property_id=<id>`, which is the
 * exact parameter consumed by GET /api/v1/global and the global view page.
 */
export function PropertyFilter({ properties }: PropertyFilterProps) {
  return (
    <Suspense
      fallback={
        <div
          className={TRIGGER_CLASS}
          role="status"
          aria-label="Filter by property: All properties"
        >
          <FilterTriggerContent label="All properties" />
        </div>
      }
    >
      <PropertyFilterControl properties={properties} />
    </Suspense>
  );
}

export type { PropertyOption };
