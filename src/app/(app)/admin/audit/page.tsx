import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/empty-state";
import { AdminNav } from "@/components/admin/admin-nav";
import { AuditTable, type AuditRow } from "@/components/admin/audit-table";
import { getSessionActor } from "@/server/auth/actor";
import { listAuditEvents } from "@/server/services/audit";

export const metadata = {
  title: `Audit log · Admin · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

const ENTITY_TYPES = [
  "item",
  "item_link",
  "item_loan",
  "item_field_definition",
  "maintenance_plan",
  "maintenance_log",
  "project",
  "task",
  "project_expense",
  "metric",
  "dataset",
  "dataset_row",
  "room",
  "room_project",
  "room_change",
  "property",
  "user",
  "invitation",
  "api_token",
];

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function first(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-10 h-48 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  if (!actor.isAdmin) redirect("/");

  const params = await readSearchParams(searchParams);
  const actorId = first(params.actorId);
  const entityType = first(params.entityType);
  const action = first(params.action);
  const from = first(params.from);
  const to = first(params.to);
  const offsetRaw = Number.parseInt(first(params.offset) || "0", 10);
  const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;

  const fromDate = from ? new Date(`${from}T00:00:00`) : undefined;
  const toDate = to ? new Date(`${to}T23:59:59.999`) : undefined;

  const page = await listAuditEvents(actor, {
    actorId: actorId || undefined,
    entityType: entityType || undefined,
    action: action || undefined,
    from: fromDate,
    to: toDate,
    limit: 50,
    offset,
  });

  const rows: AuditRow[] = page.events.map((event) => ({
    id: event.id,
    action: event.action,
    entityType: event.entityType,
    entityId: event.entityId,
    actorId: event.actorId,
    actorName: event.actorName,
    propertyName: event.propertyName,
    diff: event.diff,
    createdAt: event.createdAt.toISOString(),
  }));

  const query = new URLSearchParams();
  if (actorId) query.set("actorId", actorId);
  if (entityType) query.set("entityType", entityType);
  if (action) query.set("action", action);
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  const hasFilters = Boolean(actorId || entityType || action || from || to);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Household admin"
        title="Audit log"
        description="A plain record of who changed what, across every property. Read-only and always in time order."
      />
      <AdminNav />

      <form
        method="get"
        action="/admin/audit"
        className="mt-6 grid gap-3 rounded-[1rem] bg-muted/30 p-4 ring-1 ring-foreground/10 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_10rem_10rem_auto] lg:items-end"
      >
        <div className="space-y-1.5">
          <Label htmlFor="audit-actor" className="text-xs">
            Actor ID
          </Label>
          <Input
            id="audit-actor"
            name="actorId"
            defaultValue={actorId}
            placeholder="user id"
            className="h-9"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-entity" className="text-xs">
            Record type
          </Label>
          <select
            id="audit-entity"
            name="entityType"
            defaultValue={entityType}
            className="h-9 w-full rounded-[0.625rem] border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
          >
            <option value="">Any record</option>
            {ENTITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-action" className="text-xs">
            Action contains
          </Label>
          <Input
            id="audit-action"
            name="action"
            defaultValue={action}
            placeholder="token.create"
            className="h-9"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-from" className="text-xs">
            From
          </Label>
          <Input id="audit-from" name="from" type="date" defaultValue={from} className="h-9" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-to" className="text-xs">
            To
          </Label>
          <Input id="audit-to" name="to" type="date" defaultValue={to} className="h-9" />
        </div>
        <div className="flex items-center gap-2">
          <Button type="submit" className="h-9 px-4">
            Apply
          </Button>
          {hasFilters ? (
            <a
              href="/admin/audit"
              className="rounded-[0.625rem] px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Clear
            </a>
          ) : null}
        </div>
      </form>

      <div className="mt-6">
        <AuditTable
          events={rows}
          total={page.total}
          offset={page.offset}
          limit={page.limit}
          hasFilters={hasFilters}
          queryString={query.toString()}
        />
      </div>
    </div>
  );
}

export default function AdminAuditPage({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
