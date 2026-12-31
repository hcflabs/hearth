import Link from "next/link";
import { Home } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { formatMoney } from "@/lib/items";
import { propertyKindLabel } from "@/lib/properties";
import type { PortfolioOverview } from "@/server/services/overview";

function alertBadgeVariant(count: number) {
  if (count === 0) return "success" as const;
  if (count <= 2) return "warning" as const;
  return "destructive" as const;
}

function alertBadgeLabel(count: number): string {
  if (count === 0) return "All settled";
  return count === 1 ? "1 thing to look at" : `${count} things to look at`;
}

export function PortfolioCards({ portfolio }: { portfolio: PortfolioOverview }) {
  const currencyTotals = Object.entries(portfolio.totalsByCurrency);

  return (
    <div className="space-y-8">
      <section
        aria-label="At a glance"
        className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[1rem] bg-card px-5 py-3 ring-1 ring-foreground/10"
      >
        <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <div className="flex items-baseline gap-2">
            <dt className="text-xs text-muted-foreground">Places</dt>
            <dd className="font-medium tabular-nums text-foreground">{portfolio.properties.length}</dd>
          </div>
          {currencyTotals.map(([currency, totals]) => (
            <div key={currency} className="flex items-baseline gap-2">
              <dt className="text-xs text-muted-foreground">Inventory value ({currency})</dt>
              <dd className="font-medium tabular-nums text-foreground">
                {formatMoney(totals.currentValueCents, currency)}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-label="Properties">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {portfolio.properties.map((property) => {
            return (
              <article
                key={property.id}
                className="flex flex-col rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 transition-shadow hover:shadow-[0_18px_44px_-30px_oklch(0.52_0.13_42/0.45)]"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                    <Home className="size-4" strokeWidth={1.5} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-heading text-lg font-semibold leading-snug text-foreground">
                      {property.name}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {propertyKindLabel(property.kind)}
                    </p>
                  </div>
                </div>
                <div className="mt-3">
                  <Badge variant={alertBadgeVariant(property.openAlertCount)}>
                    {alertBadgeLabel(property.openAlertCount)}
                  </Badge>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-[0.75rem] bg-muted/40 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">Things</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-foreground">
                      {property.inventoryCount}
                    </dd>
                  </div>
                  <div className="rounded-[0.75rem] bg-muted/40 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">Active projects</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-foreground">
                      {property.activeProjects}
                    </dd>
                  </div>
                  <div className="col-span-2 flex items-baseline justify-between gap-3 rounded-[0.75rem] bg-muted/40 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">Inventory value</dt>
                    <dd className="font-medium tabular-nums text-foreground">
                      {formatMoney(property.totalValueCents, property.currency)}
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        {property.currency}
                      </span>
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
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
