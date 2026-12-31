"use client";

import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/items";
import {
  budgetState,
  budgetToneBadgeVariant,
  budgetToneBarClass,
  budgetToneLabel,
} from "@/lib/projects";

interface ProjectSummaryCardsProps {
  budgetCents: number | null;
  actualCents: number;
  remainingCents: number;
  currency: string;
}

export function BudgetBar({
  budgetCents,
  actualCents,
  currency,
  compact = false,
}: {
  budgetCents: number | null;
  actualCents: number;
  currency: string;
  compact?: boolean;
}) {
  const hasBudget = budgetCents !== null && budgetCents > 0;
  const state = budgetState(budgetCents ?? 0, actualCents);
  const width = Math.min(Math.max(state.percent, 0), 100);

  if (!hasBudget) {
    return (
      <div className={compact ? "space-y-1.5" : "space-y-2"}>
        <p className="text-sm text-muted-foreground">
          No budget set.{" "}
          <span className="tabular-nums text-foreground">{formatMoney(actualCents, currency)}</span>{" "}
          spent so far.
        </p>
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">
          <span className="tabular-nums text-foreground">{formatMoney(actualCents, currency)}</span>{" "}
          of{" "}
          <span className="tabular-nums text-foreground">{formatMoney(budgetCents, currency)}</span>
        </span>
        <Badge variant={budgetToneBadgeVariant(state.tone)}>
          {budgetToneLabel(state.tone)}
        </Badge>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(state.percent)}
        aria-label={`Budget used: ${state.percent}%`}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-200 ${budgetToneBarClass(state.tone)}`}
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  );
}

export function ProjectSummaryCards({
  budgetCents,
  actualCents,
  remainingCents,
  currency,
}: ProjectSummaryCardsProps) {
  const hasBudget = budgetCents !== null && budgetCents > 0;
  const hasSpending = actualCents > 0;
  if (!hasBudget && !hasSpending) return null;

  const state = budgetState(budgetCents ?? 0, actualCents);
  const overBy = hasBudget && remainingCents < 0 ? Math.abs(remainingCents) : 0;

  return (
    <section className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        {hasBudget ? (
          <article className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Budget
            </p>
            <p className="mt-2 font-heading text-2xl font-semibold tabular-nums text-foreground">
              {formatMoney(budgetCents, currency)}
            </p>
          </article>
        ) : null}
        <article className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Spent
          </p>
          <p className="mt-2 font-heading text-2xl font-semibold tabular-nums text-foreground">
            {formatMoney(actualCents, currency)}
          </p>
        </article>
        {hasBudget ? (
          <article className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
              {overBy > 0 ? "Over budget by" : "Remaining"}
            </p>
            <p
              className={`mt-2 font-heading text-2xl font-semibold tabular-nums ${
                overBy > 0 ? "text-destructive" : "text-foreground"
              }`}
            >
              {overBy > 0
                ? formatMoney(overBy, currency)
                : formatMoney(Math.max(remainingCents, 0), currency)}
            </p>
          </article>
        ) : null}
      </div>

      {hasBudget ? (
        <div className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-base font-semibold text-foreground">Budget progress</h2>
            <span className="text-xs text-muted-foreground tabular-nums">
              {state.percent}% used
            </span>
          </div>
          <BudgetBar budgetCents={budgetCents} actualCents={actualCents} currency={currency} />
        </div>
      ) : null}
    </section>
  );
}
