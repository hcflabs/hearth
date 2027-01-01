import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { FolderKanban, Plus } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { ExportMenu } from "@/components/import-export/export-menu";
import { ImportDialog } from "@/components/import-export/import-dialog";
import { ProjectTable, type ProjectFilterValues } from "@/components/projects/project-table";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { resolveReadableProperties } from "@/server/services/properties";
import { listProjectsForActor } from "@/server/services/projects";
import { listSelectableRooms } from "@/server/services/rooms";
import {
  projectPriorityFilterSchema,
  projectStatusFilterSchema,
} from "@/server/validation/projects";
import type { ProjectListRow } from "@/lib/projects";
import {
  resolvePlaceRoomFilter,
  type PlaceFilterOption,
  type RoomFilterOption,
} from "@/lib/place-filter";

export const metadata = {
  title: `Projects · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-10 h-56 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const rawParams = await readSearchParams(searchParams);
  const rawRecord: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string" && first.trim() !== "") rawRecord[key] = first.trim();
  }

  const accessible = await resolveReadableProperties(actor);
  const selectableRooms = await listSelectableRooms(actor);
  const roomOptions: RoomFilterOption[] = selectableRooms.houses.flatMap((house) =>
    house.rooms.map((room) => ({
      id: room.id,
      name: room.name,
      propertyId: house.propertyId,
      propertyName: house.propertyName,
      propertySlug: house.propertySlug,
    })),
  );

  const status = projectStatusFilterSchema.safeParse(rawRecord.status).success
    ? rawRecord.status
    : undefined;
  const priority = projectPriorityFilterSchema.safeParse(rawRecord.priority).success
    ? rawRecord.priority
    : undefined;
  const includeArchived = rawRecord.includeArchived === "true";
  const view: "cards" | "table" = rawRecord.view === "table" ? "table" : "cards";

  const resolution = resolvePlaceRoomFilter({
    propertySlug: rawRecord.place,
    roomId: rawRecord.room,
    properties: accessible,
    rooms: roomOptions,
  });
  const effectivePlace = resolution.place;
  const selectedRoom = resolution.room;

  const moduleQuery = {
    status,
    priority,
    search: rawRecord.q,
    includeArchived,
  };
  const [baseResult, filteredResult] = await Promise.all([
    listProjectsForActor(actor, moduleQuery),
    listProjectsForActor(actor, {
      ...moduleQuery,
      propertyId: effectivePlace?.id,
      roomId: selectedRoom?.id,
    }),
  ]);

  const places: PlaceFilterOption[] = accessible.map((property) => ({
    id: property.id,
    slug: property.slug,
    name: property.name,
    count: baseResult.propertyCounts[property.id] ?? 0,
  }));

  const roles = await Promise.all(
    accessible.map(async (property) => ({
      id: property.id,
      role: await getEffectiveRole(actor, property.id),
    })),
  );
  const writablePropertyIds = roles
    .filter(({ role }) => role === "admin" || role === "editor" || role === "owner")
    .map(({ id }) => id);
  const writableProperties = accessible.filter((property) =>
    writablePropertyIds.includes(property.id),
  );
  const effectivePlaceWritable = effectivePlace
    ? writablePropertyIds.includes(effectivePlace.id)
    : false;
  const newProjectSlug = effectivePlace
    ? effectivePlaceWritable
      ? effectivePlace.slug
      : null
    : (writableProperties[0]?.slug ?? null);
  const singlePlaceForIo =
    effectivePlace ?? (accessible.length === 1 ? accessible[0] : null);

  const filters: ProjectFilterValues = {
    q: rawRecord.q,
    status,
    priority,
    includeArchived,
    place: effectivePlace?.slug,
    room: selectedRoom?.id,
  };
  const hasModuleFilters = Boolean(
    filters.q || filters.status || filters.priority || filters.includeArchived,
  );
  const showEmptyState =
    filteredResult.projects.length === 0 &&
    !hasModuleFilters &&
    !effectivePlace &&
    !selectedRoom &&
    !resolution.invalidPlace &&
    !resolution.invalidRoom;

  const rows: ProjectListRow[] = filteredResult.projects.map((project) => ({
    id: project.id,
    propertyId: project.propertyId,
    propertyName: project.propertyName,
    propertySlug: project.propertySlug,
    currency: project.currency,
    roomNames: project.roomNames,
    name: project.name,
    description: project.description,
    status: project.status,
    priority: project.priority,
    budgetCents: project.budgetCents > 0 ? project.budgetCents : null,
    actualCents: project.actualCents,
    startDate: project.startDate,
    targetDate: project.targetDate,
    tags: project.tags ?? [],
    updatedAt: project.updatedAt.toISOString(),
  }));

  const fallbackSlug =
    effectivePlace?.slug ??
    writableProperties[0]?.slug ??
    accessible[0]?.slug ??
    "";
  const fallbackCurrency =
    (effectivePlace
      ? accessible.find((property) => property.id === effectivePlace.id)?.currency
      : null) ??
    accessible[0]?.currency ??
    "USD";

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Projects"
        title="Everything you're working on"
        description="Every project across your places, in one list. Narrow by place or room when you want."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {singlePlaceForIo ? (
              <>
                <ImportDialog
                  propertyId={singlePlaceForIo.id}
                  module="projects"
                  canWrite={writablePropertyIds.includes(singlePlaceForIo.id)}
                />
                <ExportMenu
                  propertyId={singlePlaceForIo.id}
                  options={[
                    { module: "projects", label: "Projects (CSV)" },
                    { module: "tasks", label: "Tasks (CSV)" },
                    { module: "expenses", label: "Expenses (CSV)" },
                  ]}
                />
              </>
            ) : null}
            {newProjectSlug ? (
              <Link
                href={`/p/${newProjectSlug}/projects/new`}
                className={buttonVariants({ className: "h-9 gap-1.5 px-3.5" })}
              >
                <Plus className="size-4" aria-hidden />
                New project
              </Link>
            ) : null}
          </div>
        }
      />

      {showEmptyState ? (
        <EmptyState
          icon={<FolderKanban className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No projects yet"
          description="Start with what's next on your list — a fix, a refresh, or a bigger plan."
          {...(newProjectSlug
            ? {
                actionLabel: "New project",
                actionHref: `/p/${newProjectSlug}/projects/new`,
              }
            : {})}
        />
      ) : (
        <div className="mt-8">
          <ProjectTable
            propertySlug={fallbackSlug}
            currency={fallbackCurrency}
            projects={rows}
            filters={filters}
            view={view}
            places={places}
            rooms={roomOptions}
            overallTotal={baseResult.total}
            selectedPlaceSlug={effectivePlace?.slug}
            selectedRoomId={selectedRoom?.id}
            invalidPlace={resolution.invalidPlace}
            invalidRoom={resolution.invalidRoom}
          />
        </div>
      )}
    </div>
  );
}

export default function ProjectsPage({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
