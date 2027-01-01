"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, Home, LayoutGrid, List, Search, SlidersHorizontal, X } from "lucide-react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PlaceRoomFilterBar } from "@/components/list/place-room-filter-bar";
import { formatDate } from "@/lib/items";
import type { PlaceFilterOption, RoomFilterOption } from "@/lib/place-filter";
import {
  PROJECT_PRIORITY_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  projectPriorityBadgeVariant,
  projectPriorityLabel,
  projectStatusBadgeVariant,
  projectStatusLabel,
  type ProjectListRow,
} from "@/lib/projects";
import { BudgetBar } from "./project-summary-cards";

export interface ProjectFilterValues {
  q?: string;
  status?: string;
  priority?: string;
  includeArchived?: boolean;
  place?: string;
  room?: string;
}

interface ProjectTableProps {
  propertySlug?: string;
  currency?: string;
  projects: ProjectListRow[];
  filters: ProjectFilterValues;
  view: "cards" | "table";
  places: PlaceFilterOption[];
  rooms: RoomFilterOption[];
  overallTotal: number;
  selectedPlaceSlug?: string | null;
  selectedRoomId?: string | null;
  invalidPlace?: boolean;
  invalidRoom?: boolean;
}

const ANY_VALUE = "__any__";
const VIEW_OPTIONS: { value: "cards" | "table"; label: string; icon: typeof LayoutGrid }[] = [
  { value: "cards", label: "Cards", icon: LayoutGrid },
  { value: "table", label: "Table", icon: List },
];

export function ProjectTable({
  propertySlug = "",
  currency = "USD",
  projects,
  filters,
  view,
  places,
  rooms,
  overallTotal,
  selectedPlaceSlug,
  selectedRoomId,
  invalidPlace,
  invalidRoom,
}: ProjectTableProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState(filters.q ?? "");
  const [panelOpen, setPanelOpen] = useState(false);

  const activeFilterEntries: { key: keyof ProjectFilterValues; label: string }[] = [];
  if (filters.q) activeFilterEntries.push({ key: "q", label: `Search: ${filters.q}` });
  if (filters.status) {
    activeFilterEntries.push({
      key: "status",
      label: `Status: ${
        PROJECT_STATUS_OPTIONS.find((option) => option.value === filters.status)?.label ??
        filters.status
      }`,
    });
  }
  if (filters.priority) {
    activeFilterEntries.push({
      key: "priority",
      label: `Priority: ${
        PROJECT_PRIORITY_OPTIONS.find((option) => option.value === filters.priority)?.label ??
        filters.priority
      }`,
    });
  }
  if (filters.includeArchived) {
    activeFilterEntries.push({ key: "includeArchived", label: "Including archived" });
  }

  function navigate(overrides: Record<string, string | undefined>) {
    const merged: Record<string, string | undefined> = {
      ...filters,
      includeArchived: filters.includeArchived ? "true" : undefined,
      view: view === "table" ? "table" : undefined,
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

  function clearAll() {
    setSearch("");
    navigate({
      q: undefined,
      status: undefined,
      priority: undefined,
      includeArchived: undefined,
    });
  }

  function clearEverything() {
    setSearch("");
    navigate({
      q: undefined,
      status: undefined,
      priority: undefined,
      includeArchived: undefined,
      place: undefined,
      room: undefined,
    });
  }

  const statusItems = [{ value: ANY_VALUE, label: "Any status" }].concat(
    PROJECT_STATUS_OPTIONS.map((option) => ({ value: option.value as string, label: option.label })),
  );
  const priorityItems = [{ value: ANY_VALUE, label: "Any priority" }].concat(
    PROJECT_PRIORITY_OPTIONS.map((option) => ({
      value: option.value as string,
      label: option.label,
    })),
  );

  const isPlaceRoomFiltered = Boolean(selectedPlaceSlug || selectedRoomId);
  const selectedPlace = places.find((place) => place.slug === selectedPlaceSlug);
  const selectedRoom = rooms.find((room) => room.id === selectedRoomId);
  const emptyCopy = selectedRoom
    ? `No projects in ${selectedRoom.name}${selectedPlace ? ` at ${selectedPlace.name}` : ""}.`
    : selectedPlace
      ? `No projects in ${selectedPlace.name} with those filters.`
      : "Try clearing a filter or two to see what's here.";

  return (
    <div className="space-y-5">
      <div className="rounded-[1rem] bg-card p-4 ring-1 ring-foreground/10">
        <PlaceRoomFilterBar
          places={places}
          rooms={rooms}
          selectedPlaceSlug={selectedPlaceSlug}
          selectedRoomId={selectedRoomId}
          total={projects.length}
          overallTotal={overallTotal}
          noun="project"
          onNavigate={navigate}
          invalidPlace={invalidPlace}
          invalidRoom={invalidRoom}
        />

        <div className="mt-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form onSubmit={submitSearch} className="flex flex-1 items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                aria-label="Search projects"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search projects"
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
              {activeFilterEntries.length > 0 ? (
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
                    onClick={() =>
                      navigate({ view: option.value === "table" ? "table" : undefined })
                    }
                  >
                    <Icon className="size-4" aria-hidden />
                    <span className="hidden sm:inline">{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {panelOpen ? (
          <div className="mt-4 border-t border-border/70 pt-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="project-filter-status">Status</Label>
                <Select
                  items={statusItems}
                  value={filters.status ?? ANY_VALUE}
                  onValueChange={(value) => {
                    if (typeof value === "string") {
                      navigate({ status: value === ANY_VALUE ? undefined : value });
                    }
                  }}
                >
                  <SelectTrigger id="project-filter-status" className="h-9 w-full">
                    <SelectValue>
                      {statusItems.find((item) => item.value === (filters.status ?? ANY_VALUE))
                        ?.label ?? "Any status"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {statusItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="project-filter-priority">Priority</Label>
                <Select
                  items={priorityItems}
                  value={filters.priority ?? ANY_VALUE}
                  onValueChange={(value) => {
                    if (typeof value === "string") {
                      navigate({ priority: value === ANY_VALUE ? undefined : value });
                    }
                  }}
                >
                  <SelectTrigger id="project-filter-priority" className="h-9 w-full">
                    <SelectValue>
                      {priorityItems.find((item) => item.value === (filters.priority ?? ANY_VALUE))
                        ?.label ?? "Any priority"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {priorityItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end pb-1 sm:col-span-2">
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <Checkbox
                    checked={Boolean(filters.includeArchived)}
                    onCheckedChange={(checked) =>
                      navigate({ includeArchived: checked ? "true" : undefined })
                    }
                  />
                  Include archived projects
                </label>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                className="h-9 px-3 text-muted-foreground"
                onClick={clearAll}
              >
                Clear filters
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {activeFilterEntries.length > 0 ? (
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

      {projects.length === 0 ? (
        <section className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <h2 className="font-heading text-xl font-semibold text-foreground">
            Nothing matches those filters
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            {emptyCopy}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {selectedRoom ? (
              <Button
                type="button"
                variant="outline"
                className="h-9 px-4"
                onClick={() => navigate({ room: undefined })}
              >
                Clear room
              </Button>
            ) : selectedPlace ? (
              <Button
                type="button"
                variant="outline"
                className="h-9 px-4"
                onClick={() => navigate({ place: undefined, room: undefined })}
              >
                Clear place
              </Button>
            ) : null}
            {activeFilterEntries.length > 0 && !isPlaceRoomFiltered ? (
              <Button type="button" variant="outline" className="h-9 px-4" onClick={clearAll}>
                Clear filters
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              className="h-9 px-4"
              onClick={clearEverything}
            >
              Show everything
            </Button>
          </div>
        </section>
      ) : view === "table" ? (
        <div className="overflow-x-auto rounded-[1rem] ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-11 px-3">Project</TableHead>
                <TableHead className="h-11 px-3">Place</TableHead>
                <TableHead className="h-11 px-3">Room</TableHead>
                <TableHead className="h-11 px-3">Status</TableHead>
                <TableHead className="h-11 px-3">Priority</TableHead>
                <TableHead className="h-11 px-3">Budget</TableHead>
                <TableHead className="h-11 px-3">Target date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.map((project) => (
                <TableRow key={project.id}>
                  <TableCell className="max-w-[320px] px-3 py-3">
                    <Link
                      href={`/p/${project.propertySlug ?? propertySlug}/projects/${project.id}`}
                      className="font-medium text-foreground hover:text-primary"
                    >
                      {project.name}
                    </Link>
                    {project.description ? (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {project.description}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell className="px-3 py-3">
                    <Badge variant="secondary" className="gap-1">
                      <Home className="size-3" strokeWidth={1.5} aria-hidden />
                      {project.propertyName ?? "—"}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-3 py-3">
                    {project.roomNames.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {project.roomNames.map((roomName) => (
                          <Badge key={roomName} variant="outline">
                            {roomName}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-sm text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="px-3 py-3">
                    <Badge variant={projectStatusBadgeVariant(project.status)}>
                      {projectStatusLabel(project.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-3 py-3">
                    <Badge variant={projectPriorityBadgeVariant(project.priority)}>
                      {projectPriorityLabel(project.priority)}
                    </Badge>
                  </TableCell>
                  <TableCell className="w-[260px] px-3 py-3">
                    <BudgetBar
                      budgetCents={project.budgetCents}
                      actualCents={project.actualCents}
                      currency={project.currency ?? currency}
                      compact
                    />
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-3 py-3 text-sm text-muted-foreground">
                    {formatDate(project.targetDate)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((project) => (
            <article
              key={project.id}
              className="flex flex-col rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 transition-colors hover:ring-foreground/20"
            >
              <div className="flex items-start justify-between gap-3">
                <Link
                  href={`/p/${project.propertySlug ?? propertySlug}/projects/${project.id}`}
                  className="font-heading text-lg font-semibold leading-snug text-foreground hover:text-primary"
                >
                  {project.name}
                </Link>
                <Badge variant={projectStatusBadgeVariant(project.status)}>
                  {projectStatusLabel(project.status)}
                </Badge>
              </div>
              {project.description ? (
                <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted-foreground">
                  {project.description}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge variant="secondary" className="gap-1">
                  <Home className="size-3" strokeWidth={1.5} aria-hidden />
                  {project.propertyName ?? "—"}
                </Badge>
                {project.roomNames.map((roomName) => (
                  <Badge key={roomName} variant="outline">
                    {roomName}
                  </Badge>
                ))}
                <Badge variant={projectPriorityBadgeVariant(project.priority)}>
                  {projectPriorityLabel(project.priority)}
                </Badge>
                {project.targetDate ? (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <CalendarDays className="size-3.5" aria-hidden />
                    {formatDate(project.targetDate)}
                  </span>
                ) : null}
              </div>
              <div className="mt-4 border-t border-border/70 pt-3">
                <BudgetBar
                  budgetCents={project.budgetCents}
                  actualCents={project.actualCents}
                  currency={project.currency ?? currency}
                  compact
                />
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
