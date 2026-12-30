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
      {currencyTotals.length > 0 ? (
        <section
          aria-label="Value by currency"
          className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10"
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {currencyTotals.map(([currency, totals]) => (
              <div key={currency} className="rounded-[0.75rem] bg-muted/40 px-4 py-3">
                <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                  Value in {currency}
                </p>
                <p className="mt-1 font-heading text-2xl font-semibold tabular-nums text-foreground">
                  {formatMoney(totals.currentValueCents, currency)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {totals.count} {totals.count === 1 ? "thing" : "things"} across{" "}
                  {totals.propertyCount} {totals.propertyCount === 1 ? "place" : "places"}
                </p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-label="Properties">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {portfolio.properties.map((property) => {
            const valueEntries = Object.entries(property.totalsByCurrency);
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
                </dl>

                <div className="mt-4">
                  <p className="text-xs text-muted-foreground">Current value</p>
                  {valueEntries.length === 0 ? (
                    <p className="mt-0.5 text-sm text-foreground">—</p>
                  ) : (
                    <p className="mt-0.5 flex flex-col gap-0.5 font-heading text-lg font-semibold tabular-nums text-foreground">
                      {valueEntries.map(([currency, totals]) => (
                        <span key={currency}>
                          {formatMoney(totals.currentValueCents, currency)}
                          <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                            {currency}
                          </span>
                        </span>
                      ))}
                    </p>
                  )}
                </div>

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
