import type { OverviewAuditEvent } from "@/server/services/overview";
import { formatUtcDateTime } from "@/lib/date-format";

const ACTION_LABELS: Record<string, string> = {
  "item.create": "Item added",
  "item.update": "Item updated",
  "item.archive": "Item archived",
  "item_loan.create": "Item lent out",
  "item_loan.return": "Item returned",
  "project.create": "Project started",
  "project.update": "Project updated",
  "project.archive": "Project archived",
  "task.create": "Task added",
  "task.update": "Task updated",
  "task.archive": "Task removed",
  "project_expense.create": "Expense recorded",
  "maintenance_plan.create": "Upkeep scheduled",
  "maintenance_plan.update": "Upkeep updated",
  "maintenance_plan.archive": "Upkeep paused",
  "maintenance_log.create": "Upkeep logged",
  "metric.create": "Metric created",
  "metric.update": "Metric updated",
  "metric.archive": "Metric archived",
  "metric_reading.create": "Reading added",
  "metric_reading.update": "Reading updated",
  "metric_reading.delete": "Reading removed",
  "room.create": "Room designed",
  "room.update": "Room details updated",
  "room.archive": "Room archived",
  "room_project.create": "Project linked to room",
  "room_project.delete": "Project unlinked from room",
  "room_change.create": "Room change dreamed",
  "room_change.update": "Room change updated",
  "room_change.archive": "Room change removed",
};

export function auditActionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, " ");
}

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
