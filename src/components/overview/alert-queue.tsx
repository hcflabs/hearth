import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/items";
import {
  alertKindLabel,
  alertSeverityBadgeVariant,
  alertSeverityLabel,
  alertSummary,
  groupAlertsBySeverity,
} from "@/lib/overview";
import type { Alert } from "@/server/services/overview";

function alertHref(alert: Alert, fallbackSlug?: string): string | null {
  const slug = alert.propertySlug ?? fallbackSlug;
  if (!slug) return null;
  if (alert.entityType === "item") return `/p/${slug}/inventory/items/${alert.entityId}`;
  if (alert.entityType === "maintenance_plan") return `/p/${slug}/inventory/maintenance`;
  if (alert.entityType === "item_loan") return `/p/${slug}/inventory`;
  return `/p/${slug}/inventory`;
}

function AlertRow({ alert, propertySlug }: { alert: Alert; propertySlug?: string }) {
  const href = alertHref(alert, propertySlug);
  const body = (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm text-foreground">{alert.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{alertKindLabel(alert.kind)}</span>
          {alert.propertyName ? <span>· {alert.propertyName}</span> : null}
          {alert.dueOn ? <span>· {formatDate(alert.dueOn)}</span> : null}
        </p>
      </div>
      <Badge variant={alertSeverityBadgeVariant(alert.severity)}>
        {alertSeverityLabel(alert.severity)}
      </Badge>
    </div>
  );
  return href ? (
    <Link href={href} className="block rounded-[0.75rem] px-2 transition-colors hover:bg-muted/40">
      {body}
    </Link>
  ) : (
    <div className="rounded-[0.75rem] px-2">{body}</div>
  );
}

export function AlertQueue({
  alerts,
  propertySlug,
}: {
  alerts: Alert[];
  propertySlug?: string;
}) {
  const grouped = groupAlertsBySeverity(alerts);

  return (
    <section
      aria-label="Alerts"
      className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-heading text-lg font-semibold text-foreground">Needs a little attention</h2>
          <p className="mt-1 text-sm text-muted-foreground">{alertSummary(alerts.length)}</p>
        </div>
      </div>

      {alerts.length === 0 ? (
        <div className="flex items-center gap-3 rounded-[0.75rem] bg-muted/40 px-4 py-5">
          <CheckCircle2 className="size-5 text-success" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-muted-foreground">
            Nothing is overdue, expiring, or running low right now.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.overdue.length > 0 ? (
            <div>
              <h3 className="px-2 text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Overdue
              </h3>
              <div className="mt-1 divide-y divide-border/60">
                {grouped.overdue.map((alert) => (
                  <AlertRow
                    key={`${alert.kind}-${alert.entityId}-${alert.title}`}
                    alert={alert}
                    propertySlug={propertySlug}
                  />
                ))}
              </div>
            </div>
          ) : null}
          {grouped.warning.length > 0 ? (
            <div>
              <h3 className="px-2 text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Worth a look
              </h3>
              <div className="mt-1 divide-y divide-border/60">
                {grouped.warning.map((alert) => (
                  <AlertRow
                    key={`${alert.kind}-${alert.entityId}-${alert.title}`}
                    alert={alert}
                    propertySlug={propertySlug}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
