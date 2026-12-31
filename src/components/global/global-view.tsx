import Link from "next/link";
import { ArrowRight, FolderKanban, Home, Ruler } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import {
  formatMetricNumber,
  metricAggregationLabel,
  metricDeltaToneBadgeVariant,
  metricKindLabel,
} from "@/lib/metrics";
import {
  projectPriorityBadgeVariant,
  projectPriorityLabel,
  projectStatusBadgeVariant,
  projectStatusLabel,
} from "@/lib/projects";
import { propertyKindLabel } from "@/lib/properties";
import { formatMoney } from "@/lib/items";
import { globalViewCounts, groupRecordsByProperty, recordCountLabel } from "@/lib/global";
import type { GlobalAggregation } from "@/server/services/aggregation";

interface GlobalViewProps {
  aggregation: GlobalAggregation;
  isAdmin: boolean;
}

function SummaryCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: number;
  hint: string;
}) {
  return (
    <div className="rounded-[1rem] bg-card px-5 py-4 ring-1 ring-foreground/10">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-heading text-2xl font-semibold tabular-nums text-foreground">
        {value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function SectionHeading({
  title,
  description,
  count,
}: {
  title: string;
  description: string;
  count: number;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="font-heading text-xl font-semibold tracking-tight text-foreground">
          {title}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <Badge variant="secondary" className="tabular-nums">
        {count}
      </Badge>
    </div>
  );
}

export function GlobalView({ aggregation, isAdmin }: GlobalViewProps) {
  const { properties, projects, metrics, meta } = aggregation;
  const counts = globalViewCounts({ properties, projects, metrics });

  if (properties.length === 0) {
    if (meta.propertyId) {
      return (
        <EmptyState
          icon={<Home className="size-5" strokeWidth={1.5} aria-hidden />}
          title="That property wasn't found"
          description="It may be archived, or it isn't one you can open. Show everything you have access to instead."
          actionLabel="Show all properties"
          actionHref="/global"
        />
      );
    }
    return (
      <EmptyState
        icon={<Home className="size-5" strokeWidth={1.5} aria-hidden />}
        title="No properties yet"
        description={
          isAdmin
            ? "Add your first property to start keeping track of a home, rental, or storage space."
            : "When someone shares a property with you, it will appear here."
        }
        actionLabel={isAdmin ? "Add a property" : undefined}
        actionHref={isAdmin ? "/properties" : undefined}
      />
    );
  }

  const projectsByProperty = new Map(
    groupRecordsByProperty(
      properties.map((property) => property.id),
      projects,
    ).map((group) => [group.propertyId, group.records]),
  );
  const metricsByProperty = new Map(
    groupRecordsByProperty(
      properties.map((property) => property.id),
      metrics,
    ).map((group) => [group.propertyId, group.records]),
  );

  return (
    <div className="mt-8 space-y-10">
      <section aria-label="At a glance" className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          label="Properties"
          value={counts.propertyCount}
          hint={meta.propertyId ? "Matching this filter" : "Places you can open"}
        />
        <SummaryCard
          label="Projects"
          value={counts.projectCount}
          hint={
            meta.projectsTruncated
              ? `Showing ${counts.projectCount} of ${meta.projectTotal}`
              : "Across every property"
          }
        />
        <SummaryCard
          label="Metrics"
          value={counts.metricCount}
          hint={
            meta.metricsTruncated
              ? `Showing ${counts.metricCount} of ${meta.metricTotal}`
              : "Across every property"
          }
        />
      </section>

      {meta.projectsTruncated || meta.metricsTruncated ? (
        <p className="rounded-[0.75rem] bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          Some records aren&apos;t shown because there are more than fit on one screen. Narrow
          by property to see a smaller set.
        </p>
      ) : null}

      <section aria-label="Properties" className="space-y-4">
        <SectionHeading
          title="Properties"
          description="Every place you look after, in one list."
          count={properties.length}
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {properties.map((property) => {
            const projectCount = projectsByProperty.get(property.id)?.length ?? 0;
            const metricCount = metricsByProperty.get(property.id)?.length ?? 0;
            return (
              <article
                key={property.id}
                id={`property-${property.id}`}
                className="flex flex-col rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                    <Home className="size-4" strokeWidth={1.5} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-heading text-lg font-semibold leading-snug text-foreground">
                      {property.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {propertyKindLabel(property.kind)} · {property.currency}
                    </p>
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-[0.75rem] bg-muted/40 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">Projects</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-foreground">
                      {projectCount}
                    </dd>
                  </div>
                  <div className="rounded-[0.75rem] bg-muted/40 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">Metrics</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-foreground">
                      {metricCount}
                    </dd>
                  </div>
                </dl>
                <div className="mt-5 flex items-center justify-end">
                  <Link
                    href={`/p/${property.slug}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                      className: "h-8 gap-1.5 px-3",
                    })}
                  >
                    Open
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-label="Projects" className="space-y-4">
        <SectionHeading
          title="Projects"
          description="Grouped by property, newest first."
          count={counts.projectCount}
        />
        {projects.length === 0 ? (
          <div className="rounded-[1rem] bg-card p-6 ring-1 ring-foreground/10">
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <FolderKanban className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
              <p>No projects yet across these properties.</p>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {properties.map((property) => {
              const propertyProjects = projectsByProperty.get(property.id) ?? [];
              if (propertyProjects.length === 0) return null;
              return (
                <div
                  key={property.id}
                  className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      href={`/p/${property.slug}`}
                      className="font-heading text-base font-semibold text-foreground underline-offset-4 hover:underline"
                    >
                      {property.name}
                    </Link>
                    <Badge variant="secondary" className="tabular-nums">
                      {recordCountLabel(propertyProjects.length, "project", "projects")}
                    </Badge>
                  </div>
                  <ul className="mt-3 divide-y divide-border/70">
                    {propertyProjects.map((project) => (
                      <li
                        key={project.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/p/${property.slug}/projects/${project.id}`}
                            className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
                          >
                            {project.name}
                          </Link>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <Badge variant={projectStatusBadgeVariant(project.status)}>
                              {projectStatusLabel(project.status)}
                            </Badge>
                            <Badge variant={projectPriorityBadgeVariant(project.priority)}>
                              {projectPriorityLabel(project.priority)}
                            </Badge>
                          </div>
                        </div>
                        {project.budgetCents > 0 ? (
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {formatMoney(project.budgetCents, property.currency)} budget
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section aria-label="Metrics" className="space-y-4">
        <SectionHeading
          title="Metrics"
          description="Grouped by property, newest first."
          count={counts.metricCount}
        />
        {metrics.length === 0 ? (
          <div className="rounded-[1rem] bg-card p-6 ring-1 ring-foreground/10">
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <Ruler className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
              <p>No metrics yet across these properties.</p>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {properties.map((property) => {
              const propertyMetrics = metricsByProperty.get(property.id) ?? [];
              if (propertyMetrics.length === 0) return null;
              return (
                <div
                  key={property.id}
                  className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      href={`/p/${property.slug}`}
                      className="font-heading text-base font-semibold text-foreground underline-offset-4 hover:underline"
                    >
                      {property.name}
                    </Link>
                    <Badge variant="secondary" className="tabular-nums">
                      {recordCountLabel(propertyMetrics.length, "metric", "metrics")}
                    </Badge>
                  </div>
                  <ul className="mt-3 divide-y divide-border/70">
                    {propertyMetrics.map((metric) => (
                      <li
                        key={metric.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/p/${property.slug}/metrics/${metric.id}`}
                            className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
                          >
                            {metric.name}
                          </Link>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {metricKindLabel(metric.kind)} ·{" "}
                            {metricAggregationLabel(metric.aggregation)}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-heading text-base font-semibold tabular-nums text-foreground">
                            {formatMetricNumber(metric.latestValue, metric.kind, metric.unit)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="secondary">{metric.unit}</Badge>
                            {metric.targetDelta !== null ? (
                              <Badge
                                variant={metricDeltaToneBadgeVariant(
                                  metric.targetDelta > 0 ? "warn" : "ok",
                                )}
                              >
                                {metric.targetDelta > 0 ? "Over target" : "Within target"}
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
