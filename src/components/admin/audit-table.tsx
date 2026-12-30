"use client";

import { useState } from "react";
import { format } from "date-fns";
import { FileSearch } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/empty-state";

export interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  actorId: string;
  actorName: string | null;
  propertyName: string | null;
  diff: unknown;
  createdAt: string;
}

interface AuditTableProps {
  events: AuditRow[];
  total: number;
  offset: number;
  limit: number;
  hasFilters: boolean;
  queryString: string;
}

function friendlyDateTime(value: string): string {
  try {
    return format(new Date(value), "MMM d, y · h:mm a");
  } catch {
    return value;
  }
}

function entityLabel(entityType: string): string {
  return entityType.replace(/_/g, " ");
}

export function AuditTable({
  events,
  total,
  offset,
  limit,
  hasFilters,
  queryString,
}: AuditTableProps) {
  const [selected, setSelected] = useState<AuditRow | null>(null);

  if (events.length === 0) {
    return (
      <EmptyState
        icon={<FileSearch className="size-5" strokeWidth={1.5} aria-hidden />}
        title={hasFilters ? "No events match those filters" : "Nothing has been recorded yet"}
        description={
          hasFilters
            ? "Try widening the date range or clearing a filter to see more of the trail."
            : "Once people start changing things, those changes will be listed here."
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-11 px-4">When</TableHead>
                <TableHead className="h-11 px-4">Who</TableHead>
                <TableHead className="h-11 px-4">Action</TableHead>
                <TableHead className="h-11 px-4">Record</TableHead>
                <TableHead className="h-11 px-4">Property</TableHead>
                <TableHead className="h-11 px-4 text-right">Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((event) => (
                <TableRow key={event.id} className="[&>td]:py-3">
                  <TableCell className="px-4 text-sm text-muted-foreground">
                    {friendlyDateTime(event.createdAt)}
                  </TableCell>
                  <TableCell className="px-4">
                    <div className="text-sm font-medium text-foreground">
                      {event.actorName ?? "Someone removed"}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">{event.actorId}</div>
                  </TableCell>
                  <TableCell className="px-4">
                    <Badge variant="secondary">{event.action}</Badge>
                  </TableCell>
                  <TableCell className="px-4">
                    <div className="text-sm text-foreground">{entityLabel(event.entityType)}</div>
                    <div className="truncate font-mono text-xs text-muted-foreground">
                      {event.entityId}
                    </div>
                  </TableCell>
                  <TableCell className="px-4 text-sm text-muted-foreground">
                    {event.propertyName ?? "—"}
                  </TableCell>
                  <TableCell className="px-4 text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 px-2.5"
                      onClick={() => setSelected(event)}
                    >
                      View diff
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Showing {offset + 1}–{Math.min(offset + events.length, total)} of {total}
        </span>
        <div className="flex items-center gap-2">
          {offset > 0 ? (
            <a
              href={`?${queryString ? `${queryString}&` : ""}offset=${Math.max(0, offset - limit)}`}
              className="rounded-[0.625rem] border border-border px-2.5 py-1 text-sm text-foreground hover:bg-muted"
            >
              Newer
            </a>
          ) : null}
          {offset + events.length < total ? (
            <a
              href={`?${queryString ? `${queryString}&` : ""}offset=${offset + limit}`}
              className="rounded-[0.625rem] border border-border px-2.5 py-1 text-sm text-foreground hover:bg-muted"
            >
              Older
            </a>
          ) : null}
        </div>
      </div>

      <Sheet
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <SheetContent side="right" className="w-full sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>Event details</SheetTitle>
            <SheetDescription>{selected?.action}</SheetDescription>
          </SheetHeader>
          {selected ? (
            <div className="space-y-4 px-4 pb-6">
              <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
                <dt className="text-muted-foreground">When</dt>
                <dd>{friendlyDateTime(selected.createdAt)}</dd>
                <dt className="text-muted-foreground">Actor</dt>
                <dd className="font-mono text-xs">{selected.actorId}</dd>
                <dt className="text-muted-foreground">Record</dt>
                <dd className="font-mono text-xs">
                  {selected.entityType} / {selected.entityId}
                </dd>
                <dt className="text-muted-foreground">Property</dt>
                <dd>{selected.propertyName ?? "Global"}</dd>
              </dl>
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-[0.15em] text-muted-foreground">
                  Change
                </p>
                <pre className="max-h-[60vh] overflow-auto rounded-[0.625rem] bg-muted/40 p-3 font-mono text-xs leading-5 text-foreground">
                  {selected.diff === null || selected.diff === undefined
                    ? "No extra details were recorded."
                    : JSON.stringify(selected.diff, null, 2)}
                </pre>
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
