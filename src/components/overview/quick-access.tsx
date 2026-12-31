import Link from "next/link";
import { AlertCircle, ChevronRight, FolderKanban, Package } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/items";
import { overviewShortcuts, type OverviewShortcutCounts } from "@/lib/overview";
import type { Overview } from "@/server/services/overview";

const SHORTCUT_ICONS = {
  inventory: Package,
  projects: FolderKanban,
} as const;

/**
 * Dense, one-click entry points into the two places households visit most:
 * inventory and projects. Counts come from the lightweight overview aggregate
 * queries — no item or project rows are loaded to render this section.
 */
export function QuickAccess({
  overview,
  propertySlug,
}: {
  overview: Overview;
  propertySlug: string;
}) {
  const shortcuts = overviewShortcuts(propertySlug, overview);
  const attentionCount = overview.alerts.length;
  const loanAlerts = overview.alerts.filter((alert) => alert.kind === "loan").length;
  const badges = [
    { count: overview.maintenanceDue, label: (n: number) => `${n} maintenance due` },
    {
      count: overview.warrantiesExpiring,
      label: (n: number) => `${n} ${n === 1 ? "warranty" : "warranties"} ending`,
    },
    { count: overview.expiringItems, label: (n: number) => `${n} expiring ${n === 1 ? "item" : "items"}` },
    { count: overview.lowStock, label: (n: number) => `${n} low stock` },
    { count: loanAlerts, label: (n: number) => `${n} overdue ${n === 1 ? "loan" : "loans"}` },
  ];

  return (
    <section aria-label="Jump to inventory and projects" className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {shortcuts.map((shortcut) => {
          const Icon = SHORTCUT_ICONS[shortcut.key];
          return (
            <Link
              key={shortcut.key}
              href={shortcut.href}
              className="group flex min-w-0 items-center gap-3 rounded-[1rem] bg-card px-4 py-3.5 ring-1 ring-foreground/10 transition-colors hover:bg-muted/40"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                <Icon className="size-4" strokeWidth={1.5} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-heading text-base font-semibold text-foreground">
                  {shortcut.label}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{shortcut.hint}</span>
              </span>
              <span className="font-heading text-2xl font-semibold tabular-nums text-foreground">
                {shortcut.count}
              </span>
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                aria-hidden
              />
            </Link>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[1rem] bg-card px-4 py-3 ring-1 ring-foreground/10">
        <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          <AlertCircle className="size-4 shrink-0 text-primary" strokeWidth={1.5} aria-hidden />
          <span>
            {attentionCount === 0
              ? "Everything looks settled for now"
              : `${attentionCount} ${attentionCount === 1 ? "thing needs" : "things need"} a little attention`}
          </span>
        </div>
        <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <div className="flex items-baseline gap-1.5">
            <dt>Inventory value</dt>
            <dd className="font-medium tabular-nums text-foreground">
              {formatMoney(overview.totalValueCents, overview.currency)}
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {badges
            .filter((badge) => badge.count > 0)
            .map((badge) => (
              <Badge key={badge.label(badge.count)} variant="warning">
                {badge.label(badge.count)}
              </Badge>
            ))}
        </div>
      </div>
    </section>
  );
}

export type { OverviewShortcutCounts };
