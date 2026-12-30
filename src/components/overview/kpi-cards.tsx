import { AlertCircle, FolderKanban, Package, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/items";
import type { Overview } from "@/server/services/overview";

function CurrencyValues({
  totalsByCurrency,
}: {
  totalsByCurrency: Overview["totalsByCurrency"];
}) {
  const entries = Object.entries(totalsByCurrency);
  if (entries.length === 0) return <span className="text-foreground">—</span>;
  return (
    <span className="flex flex-col gap-0.5">
      {entries.map(([currency, totals]) => (
        <span key={currency} className="tabular-nums text-foreground">
          {formatMoney(totals.currentValueCents, currency)}
        </span>
      ))}
    </span>
  );
}

export function KpiCards({
  overview,
  propertyName,
}: {
  overview: Overview;
  propertyName: string;
}) {
  const cards = [
    {
      label: "Things tracked",
      value: String(overview.inventoryCount),
      hint: "Items kept at this property",
      icon: <Package className="size-4" strokeWidth={1.5} aria-hidden />,
    },
    {
      label: "Active projects",
      value: String(overview.activeProjects),
      hint: overview.overdueTasks > 0 ? `${overview.overdueTasks} task${overview.overdueTasks === 1 ? "" : "s"} overdue` : "Nothing overdue",
      icon: <FolderKanban className="size-4" strokeWidth={1.5} aria-hidden />,
    },
    {
      label: "Open loans",
      value: String(overview.openLoans),
      hint: "Things lent out and not back yet",
      icon: <Wallet className="size-4" strokeWidth={1.5} aria-hidden />,
    },
  ];

  const attentionCount = overview.alerts.length;
  const loanAlerts = overview.alerts.filter((alert) => alert.kind === "loan").length;
  const badges = [
    { count: overview.maintenanceDue, label: (n: number) => `${n} maintenance due` },
    { count: overview.warrantiesExpiring, label: (n: number) => `${n} ${n === 1 ? "warranty" : "warranties"} ending` },
    { count: overview.expiringItems, label: (n: number) => `${n} expiring ${n === 1 ? "item" : "items"}` },
    { count: overview.lowStock, label: (n: number) => `${n} low stock` },
    { count: loanAlerts, label: (n: number) => `${n} overdue ${n === 1 ? "loan" : "loans"}` },
  ];

  return (
    <section aria-label={`Overview for ${propertyName}`} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <article
            key={card.label}
            className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {card.label}
              </p>
              <span className="flex size-8 items-center justify-center rounded-full bg-accent text-accent-foreground">
                {card.icon}
              </span>
            </div>
            <p className="mt-2 font-heading text-2xl font-semibold tabular-nums text-foreground">
              {card.value}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{card.hint}</p>
          </article>
        ))}
        <article className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Current value
            </p>
            <span className="flex size-8 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <Wallet className="size-4" strokeWidth={1.5} aria-hidden />
            </span>
          </div>
          <p className="mt-2 font-heading text-2xl font-semibold text-foreground">
            <CurrencyValues totalsByCurrency={overview.totalsByCurrency} />
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Across {overview.inventoryCount} {overview.inventoryCount === 1 ? "thing" : "things"}
          </p>
        </article>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[1rem] bg-card px-5 py-4 ring-1 ring-foreground/10">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <AlertCircle className="size-4 text-primary" strokeWidth={1.5} aria-hidden />
          <span>
            {attentionCount === 0
              ? "Everything looks settled for now"
              : `${attentionCount} ${attentionCount === 1 ? "thing needs" : "things need"} a little attention`}
          </span>
        </div>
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
