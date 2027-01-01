import type { OverviewAuditEvent } from "@/server/services/overview";
import { formatUtcDateTime } from "@/lib/date-format";
import { auditActionLabel } from "@/lib/audit-labels";

export { auditActionLabel };

function formatTimestamp(value: Date | string): string {
  return formatUtcDateTime(value);
}

export function RecentActivity({ events }: { events: OverviewAuditEvent[] }) {
  return (
    <section aria-label="Recent activity" className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
      <div className="mb-3">
        <h2 className="font-heading text-lg font-semibold text-foreground">What&apos;s been happening</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A quiet record of changes around this property.
        </p>
      </div>
      {events.length === 0 ? (
        <p className="rounded-[0.75rem] bg-muted/40 px-4 py-6 text-sm text-muted-foreground">
          Nothing has changed here yet — activity will appear as you add and update things.
        </p>
      ) : (
        <ul className="divide-y divide-border/60">
          {events.map((event) => (
            <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="text-sm text-foreground">{auditActionLabel(event.action)}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {event.actorName ? `${event.actorName} · ` : ""}
                  {formatTimestamp(event.createdAt)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
