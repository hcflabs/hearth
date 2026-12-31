import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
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
import { getPropertyBySlug } from "@/server/services/properties";
import { listProjects } from "@/server/services/projects";
import {
  projectPriorityFilterSchema,
  projectStatusFilterSchema,
} from "@/server/validation/projects";
import type { ProjectListRow } from "@/lib/projects";

export const metadata = {
  title: `Projects · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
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

async function Content({ params, searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug } = await params;
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch {
    notFound();
  }

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  const rawParams = await readSearchParams(searchParams);
  const rawQuery: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string" && first.trim() !== "") rawQuery[key] = first.trim();
  }

  const status = projectStatusFilterSchema.safeParse(rawQuery.status).success
    ? rawQuery.status
    : undefined;
  const priority = projectPriorityFilterSchema.safeParse(rawQuery.priority).success
    ? rawQuery.priority
    : undefined;
  const filters: ProjectFilterValues = {
    q: rawQuery.q,
    status,
    priority,
    includeArchived: rawQuery.includeArchived === "true",
  };
  const view: "cards" | "table" = rawQuery.view === "table" ? "table" : "cards";
  const hasActiveFilters = Boolean(
    filters.q || filters.status || filters.priority || filters.includeArchived,
  );

  const projectRows = await listProjects(actor, property.id, {
    status: filters.status,
    priority: filters.priority,
    search: filters.q,
    includeArchived: filters.includeArchived,
  });

  const rows: ProjectListRow[] = projectRows.map((project) => ({
    id: project.id,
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

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Projects"
        title={`Projects at ${property.name}`}
        description="What you're working on around the house, from small fixes to bigger plans."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ImportDialog propertyId={property.id} module="projects" canWrite={canWrite} />
            <ExportMenu
              propertyId={property.id}
              options={[
                { module: "projects", label: "Projects (CSV)" },
                { module: "tasks", label: "Tasks (CSV)" },
                { module: "expenses", label: "Expenses (CSV)" },
              ]}
            />
            {canWrite ? (
              <Link
                href={`/p/${property.slug}/projects/new`}
                className={buttonVariants({ className: "h-9 gap-1.5 px-3.5" })}
              >
                <Plus className="size-4" aria-hidden />
                New project
              </Link>
            ) : null}
          </div>
        }
      />

      {rows.length === 0 && !hasActiveFilters ? (
        <EmptyState
          icon={<FolderKanban className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No projects yet"
          description="Start with what's next on your list — a fix, a refresh, or a bigger plan."
          actionLabel={canWrite ? "New project" : undefined}
          actionHref={canWrite ? `/p/${property.slug}/projects/new` : undefined}
        />
      ) : (
        <div className="mt-8">
          <ProjectTable
            propertySlug={property.slug}
            currency={property.currency}
            projects={rows}
            filters={filters}
            view={view}
          />
        </div>
      )}
    </div>
  );
}

export default function ProjectsPage({ params, searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}
