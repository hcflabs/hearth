"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowUpDown,
  LayoutGrid,
  List,
  Map as MapIcon,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PlaceRoomFilterBar } from "@/components/list/place-room-filter-bar";
import {
  ITEM_CONDITION_OPTIONS,
  ITEM_STATUS_OPTIONS,
  formatMoney,
} from "@/lib/items";
import type { PlaceFilterOption, RoomFilterOption } from "@/lib/place-filter";

export type InventoryView = "table" | "gallery" | "location";

export interface FilterOption {
  id: string;
  name: string;
  parentId?: string | null;
}

export interface ItemFilterValues {
  q?: string;
  locationId?: string;
  categoryId?: string;
  status?: string;
  condition?: string;
  tag?: string;
  warrantyBefore?: string;
  maintenanceDue?: string;
  hasAttachments?: string;
  minValueCents?: string;
  maxValueCents?: string;
  place?: string;
  room?: string;
}

interface ItemFiltersProps {
  currency: string;
  filters: ItemFilterValues;
  view: InventoryView;
  sort: string;
  total: number;
  overallTotal: number;
  locations: FilterOption[];
  categories: FilterOption[];
  places: PlaceFilterOption[];
  rooms: RoomFilterOption[];
  selectedPlaceSlug?: string | null;
  selectedRoomId?: string | null;
  invalidPlace?: boolean;
  invalidRoom?: boolean;
}

const SORT_OPTIONS = [
  { value: "-updatedAt", label: "Recently updated" },
  { value: "name", label: "Name A–Z" },
  { value: "-currentValueCents", label: "Highest value" },
  { value: "currentValueCents", label: "Lowest value" },
  { value: "warrantyExpiresOn", label: "Warranty ending soon" },
  { value: "assetTag", label: "Asset tag" },
];

const VIEW_OPTIONS: { value: InventoryView; label: string; icon: typeof List }[] = [
  { value: "table", label: "Table", icon: List },
  { value: "gallery", label: "Gallery", icon: LayoutGrid },
  { value: "location", label: "By location", icon: MapIcon },
];

const ANY_VALUE = "__any__";
const TRUE_VALUE = "true";

function centsToMajorInput(cents: string | undefined): string {
  if (!cents) return "";
  const numeric = Number(cents);
  if (!Number.isFinite(numeric)) return "";
  return String(numeric / 100);
}

function majorInputToCents(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric < 0) return undefined;
  return String(Math.round(numeric * 100));
}

interface DraftFilters {
  locationId: string;
  categoryId: string;
  status: string;
  condition: string;
  tag: string;
  warrantyBefore: string;
  maintenanceDue: boolean;
  hasAttachments: boolean;
  minValue: string;
  maxValue: string;
}

function draftFromFilters(filters: ItemFilterValues): DraftFilters {
  return {
    locationId: filters.locationId ?? ANY_VALUE,
    categoryId: filters.categoryId ?? ANY_VALUE,
    status: filters.status ?? ANY_VALUE,
    condition: filters.condition ?? ANY_VALUE,
    tag: filters.tag ?? "",
    warrantyBefore: filters.warrantyBefore ?? "",
    maintenanceDue: filters.maintenanceDue === "true",
    hasAttachments: filters.hasAttachments === "true",
    minValue: centsToMajorInput(filters.minValueCents),
    maxValue: centsToMajorInput(filters.maxValueCents),
  };
}

function draftToQuery(draft: DraftFilters): Record<string, string | undefined> {
  return {
    locationId: draft.locationId === ANY_VALUE ? undefined : draft.locationId,
    categoryId: draft.categoryId === ANY_VALUE ? undefined : draft.categoryId,
    status: draft.status === ANY_VALUE ? undefined : draft.status,
    condition: draft.condition === ANY_VALUE ? undefined : draft.condition,
    tag: draft.tag.trim() || undefined,
    warrantyBefore: draft.warrantyBefore || undefined,
    maintenanceDue: draft.maintenanceDue ? TRUE_VALUE : undefined,
    hasAttachments: draft.hasAttachments ? TRUE_VALUE : undefined,
    minValueCents: majorInputToCents(draft.minValue),
    maxValueCents: majorInputToCents(draft.maxValue),
  };
}

export function ItemFilters({
  currency,
  filters,
  view,
  sort,
  total,
  overallTotal,
  locations,
  categories,
  places,
  rooms,
  selectedPlaceSlug,
  selectedRoomId,
  invalidPlace,
  invalidRoom,
}: ItemFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState(filters.q ?? "");
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState<DraftFilters>(() => draftFromFilters(filters));

  const activeFilterEntries = useMemo(() => {
    const locationName = locations.find((location) => location.id === filters.locationId)?.name;
    const categoryName = categories.find((category) => category.id === filters.categoryId)?.name;
    const entries: { key: keyof ItemFilterValues; label: string }[] = [];
    if (filters.q) entries.push({ key: "q", label: `Search: ${filters.q}` });
    if (filters.locationId) entries.push({ key: "locationId", label: `Location: ${locationName ?? "selected"}` });
    if (filters.categoryId) entries.push({ key: "categoryId", label: `Category: ${categoryName ?? "selected"}` });
    if (filters.status) {
      entries.push({
        key: "status",
        label: `Status: ${ITEM_STATUS_OPTIONS.find((option) => option.value === filters.status)?.label ?? filters.status}`,
      });
    }
    if (filters.condition) {
      entries.push({
        key: "condition",
        label: `Condition: ${
          ITEM_CONDITION_OPTIONS.find((option) => option.value === filters.condition)?.label ??
          filters.condition
        }`,
      });
    }
    if (filters.tag) entries.push({ key: "tag", label: `Tag: ${filters.tag}` });
    if (filters.warrantyBefore) {
      entries.push({ key: "warrantyBefore", label: `Warranty ends by ${filters.warrantyBefore}` });
    }
    if (filters.maintenanceDue === "true") entries.push({ key: "maintenanceDue", label: "Maintenance due" });
    if (filters.hasAttachments === "true") entries.push({ key: "hasAttachments", label: "Has attachments" });
    if (filters.hasAttachments === "false") entries.push({ key: "hasAttachments", label: "No attachments" });
    if (filters.minValueCents) {
      entries.push({ key: "minValueCents", label: `At least ${formatMoney(Number(filters.minValueCents), currency)}` });
    }
    if (filters.maxValueCents) {
      entries.push({ key: "maxValueCents", label: `At most ${formatMoney(Number(filters.maxValueCents), currency)}` });
    }
    return entries;
  }, [filters, locations, categories, currency]);

  function navigate(overrides: Record<string, string | undefined>) {
    const merged: Record<string, string | undefined> = {
      ...filters,
      view: view === "table" ? undefined : view,
      sort: sort === "-updatedAt" ? undefined : sort,
      ...overrides,
    };
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) {
      if (value !== undefined && value !== "") params.set(key, value);
    }
    const query = params.toString();
    router.push(`${pathname}${query ? `?${query}` : ""}`);
  }

  function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate({ q: search.trim() || undefined });
  }

  function applyDraft() {
    navigate(draftToQuery(draft));
    setPanelOpen(false);
  }

  function clearAll() {
    setSearch("");
    setDraft(draftFromFilters({}));
    navigate({
      q: undefined,
      locationId: undefined,
      categoryId: undefined,
      status: undefined,
      condition: undefined,
      tag: undefined,
      warrantyBefore: undefined,
      maintenanceDue: undefined,
      hasAttachments: undefined,
      minValueCents: undefined,
      maxValueCents: undefined,
    });
  }

  const hasActiveFilters = activeFilterEntries.length > 0;

  return (
    <div className="space-y-3">
      <div className="rounded-[1rem] bg-card p-4 ring-1 ring-foreground/10">
        <PlaceRoomFilterBar
          places={places}
          rooms={rooms}
          selectedPlaceSlug={selectedPlaceSlug}
          selectedRoomId={selectedRoomId}
          total={total}
          overallTotal={overallTotal}
          noun="item"
          onNavigate={navigate}
          invalidPlace={invalidPlace}
          invalidRoom={invalidRoom}
        />

        <div className="mt-3 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <form onSubmit={submitSearch} className="flex flex-1 items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                aria-label="Search items"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search items"
                className="h-9 pl-9"
              />
            </div>
            <Button type="submit" variant="outline" className="h-9 px-3">
              Search
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={panelOpen ? "secondary" : "outline"}
              className="h-9 gap-1.5 px-3"
              aria-expanded={panelOpen}
              onClick={() => setPanelOpen((open) => !open)}
            >
              <SlidersHorizontal className="size-4" aria-hidden />
              More filters
              {hasActiveFilters ? (
                <span className="ml-1 rounded-full bg-primary/15 px-1.5 text-xs text-primary">
                  {activeFilterEntries.length}
                </span>
              ) : null}
            </Button>

            <div className="flex items-center gap-1 rounded-[0.625rem] bg-muted/60 p-1">
              {VIEW_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = view === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-label={`${option.label} view`}
                    aria-pressed={active}
                    title={option.label}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-[0.5rem] px-2 text-xs font-medium transition-colors ${
                      active
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    onClick={() => navigate({ view: option.value === "table" ? undefined : option.value })}
                  >
                    <Icon className="size-4" aria-hidden />
                    <span className="hidden sm:inline">{option.label}</span>
                  </button>
                );
              })}
            </div>

            <Select
              items={SORT_OPTIONS}
              value={sort}
              onValueChange={(value) => {
                if (typeof value === "string") {
                  navigate({ sort: value === "-updatedAt" ? undefined : value });
                }
              }}
            >
              <SelectTrigger aria-label="Sort items" className="h-9 w-[190px] gap-2">
                <ArrowUpDown className="size-4 text-muted-foreground" aria-hidden />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

          </div>
        </div>

        {panelOpen ? (
          <div className="mt-4 border-t border-border/70 pt-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <FilterSelect
                id="filter-location"
                label="Location"
                value={draft.locationId}
                anyLabel="Any location"
                options={locations.map((location) => ({ value: location.id, label: location.name }))}
                onChange={(value) => setDraft({ ...draft, locationId: value })}
              />
              <FilterSelect
                id="filter-category"
                label="Category"
                value={draft.categoryId}
                anyLabel="Any category"
                options={categories.map((category) => ({ value: category.id, label: category.name }))}
                onChange={(value) => setDraft({ ...draft, categoryId: value })}
              />
              <FilterSelect
                id="filter-status"
                label="Status"
                value={draft.status}
                anyLabel="Any status"
                options={ITEM_STATUS_OPTIONS.map((option) => ({ ...option }))}
                onChange={(value) => setDraft({ ...draft, status: value })}
              />
              <FilterSelect
                id="filter-condition"
                label="Condition"
                value={draft.condition}
                anyLabel="Any condition"
                options={ITEM_CONDITION_OPTIONS.map((option) => ({ ...option }))}
                onChange={(value) => setDraft({ ...draft, condition: value })}
              />
              <div className="space-y-1.5">
                <Label htmlFor="filter-tag">Tag</Label>
                <Input
                  id="filter-tag"
                  value={draft.tag}
                  placeholder="shop"
                  className="h-9"
                  onChange={(event) => setDraft({ ...draft, tag: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="filter-warranty">Warranty ends before</Label>
                <Input
                  id="filter-warranty"
                  type="date"
                  value={draft.warrantyBefore}
                  className="h-9"
                  onChange={(event) => setDraft({ ...draft, warrantyBefore: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="filter-min">Minimum value ({currency})</Label>
                <Input
                  id="filter-min"
                  type="number"
                  min="0"
                  step="0.01"
                  value={draft.minValue}
                  placeholder="0.00"
                  className="h-9"
                  onChange={(event) => setDraft({ ...draft, minValue: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="filter-max">Maximum value ({currency})</Label>
                <Input
                  id="filter-max"
                  type="number"
                  min="0"
                  step="0.01"
                  value={draft.maxValue}
                  placeholder="0.00"
                  className="h-9"
                  onChange={(event) => setDraft({ ...draft, maxValue: event.target.value })}
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-5">
              <label className="flex items-center gap-2 text-sm text-foreground">
                <Checkbox
                  checked={draft.maintenanceDue}
                  onCheckedChange={(checked) =>
                    setDraft({ ...draft, maintenanceDue: Boolean(checked) })
                  }
                />
                Maintenance due
              </label>
              <label className="flex items-center gap-2 text-sm text-foreground">
                <Checkbox
                  checked={draft.hasAttachments}
                  onCheckedChange={(checked) =>
                    setDraft({ ...draft, hasAttachments: Boolean(checked) })
                  }
                />
                Has attachments
              </label>
              <div className="ml-auto flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="h-9 px-3 text-muted-foreground"
                  onClick={() => setDraft(draftFromFilters({}))}
                >
                  Reset
                </Button>
                <Button type="button" className="h-9 px-4" onClick={applyDraft}>
                  Apply filters
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {hasActiveFilters ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {activeFilterEntries.map((entry) => (
              <Badge key={entry.key} variant="secondary" className="h-6 gap-1 px-2 text-xs">
                {entry.label}
                <button
                  type="button"
                  aria-label={`Remove ${entry.label}`}
                  className="ml-0.5 inline-flex size-4 items-center justify-center rounded-full hover:bg-foreground/10"
                  onClick={() => navigate({ [entry.key]: undefined })}
                >
                  <X className="size-3" aria-hidden />
                </button>
              </Badge>
            ))}
            <button
              type="button"
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
              onClick={clearAll}
            >
              Clear all
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface FilterSelectProps {
  id: string;
  label: string;
  value: string;
  anyLabel: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

function FilterSelect({ id, label, value, anyLabel, options, onChange }: FilterSelectProps) {
  const items = [{ value: ANY_VALUE, label: anyLabel }, ...options];
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (typeof next === "string") onChange(next);
        }}
      >
        <SelectTrigger id={id} className="h-9 w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
