"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, CheckCircle2, Pencil, Plus, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate, formatMoney } from "@/lib/items";
import {
  dueStateBadgeVariant,
  dueStateLabel,
  formatMaintenanceTrigger,
  type MaintenanceDueState,
  type MaintenanceIntervalUnit,
  type MaintenanceTriggerType,
} from "@/lib/maintenance";
import { CompletionDialog, type CompletionTarget } from "./completion-dialog";
import {
  MaintenancePlanForm,
  type MaintenancePlanFormExisting,
  type MaintenancePlanFormItem,
} from "./maintenance-plan-form";

export interface MaintenancePlanRow {
  id: string;
  itemId: string;
  itemName: string;
  name: string;
  triggerType: MaintenanceTriggerType;
  instructions: string | null;
  partsNeeded: string[] | null;
  provider: string | null;
  contact: string | null;
  intervalValue: number | null;
  intervalUnit: MaintenanceIntervalUnit | null;
  lastPerformedOn: string | null;
  nextDueOn: string | null;
  estimatedCostCents: number | null;
  isActive: boolean;
  dueState: MaintenanceDueState;
}

export interface MaintenanceLogRow {
  id: string;
  planId: string | null;
  planName: string | null;
  itemId: string;
  itemName: string;
  performedOn: string;
  costCents: number | null;
  notes: string | null;
}

interface MaintenanceSectionProps {
  propertyId: string;
  propertySlug: string;
  currency: string;
  plans: MaintenancePlanRow[];
  items: MaintenancePlanFormItem[];
  logs?: MaintenanceLogRow[];
  canWrite: boolean;
  showSummary?: boolean;
  fixedItemId?: string;
  hideItemColumn?: boolean;
}

const GROUPS: {
  state: MaintenanceDueState;
  title: string;
  description: string;
}[] = [
  {
    state: "overdue",
    title: "Overdue",
    description: "Past its date — worth a look when you have a moment.",
  },
  {
    state: "upcoming",
    title: "Due soon",
    description: "Coming up in the next few weeks.",
  },
  {
    state: "active",
    title: "Active",
    description: "Scheduled upkeep that's still on track.",
  },
  {
    state: "none",
    title: "Paused",
    description: "Plans that are switched off for now.",
  },
];

export function MaintenanceSection({
  propertyId,
  propertySlug,
  currency,
  plans,
  items,
  logs = [],
  canWrite,
  showSummary = true,
  fixedItemId,
  hideItemColumn = false,
}: MaintenanceSectionProps) {
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MaintenancePlanRow | null>(null);
  const [completionTarget, setCompletionTarget] = useState<CompletionTarget | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<MaintenancePlanRow | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const overdueCount = plans.filter((plan) => plan.dueState === "overdue").length;
  const upcomingCount = plans.filter((plan) => plan.dueState === "upcoming").length;
  const activeCount = plans.filter((plan) => plan.dueState === "active").length;

  function openCreate() {
    setEditing(null);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function openEdit(plan: MaintenancePlanRow) {
    setEditing(plan);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function toFormExisting(plan: MaintenancePlanRow | null): MaintenancePlanFormExisting | null {
    if (!plan) return null;
    return {
      id: plan.id,
      itemId: plan.itemId,
      itemName: plan.itemName,
      name: plan.name,
      triggerType: plan.triggerType,
      instructions: plan.instructions,
      partsNeeded: plan.partsNeeded,
      provider: plan.provider,
      contact: plan.contact,
      intervalValue: plan.intervalValue,
      intervalUnit: plan.intervalUnit,
      estimatedCostCents: plan.estimatedCostCents,
      isActive: plan.isActive,
    };
  }

  async function confirmArchive() {
    if (!archiveTarget) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/v1/properties/${propertyId}/maintenance/plans/${archiveTarget.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't archive. Try again.");
        return;
      }
      setArchiveTarget(null);
      setNotice("Plan archived");
      router.refresh();
    } catch {
      setError("That didn't archive. Try again.");
    } finally {
      setPending(false);
    }
  }

  function renderPlanTable(rows: MaintenancePlanRow[]) {
    return (
      <div className="overflow-x-auto rounded-[1rem] ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              {!hideItemColumn ? (
                <TableHead className="h-11 px-3 whitespace-nowrap">Item</TableHead>
              ) : null}
              <TableHead className="h-11 px-3">Plan</TableHead>
              <TableHead className="h-11 px-3 whitespace-nowrap">Interval</TableHead>
              <TableHead className="h-11 px-3 whitespace-nowrap">Last done</TableHead>
              <TableHead className="h-11 px-3 whitespace-nowrap">Next due</TableHead>
              <TableHead className="hidden h-11 px-3 whitespace-nowrap 2xl:table-cell">
                Provider
              </TableHead>
              <TableHead className="h-11 px-3 text-right whitespace-nowrap">Est. cost</TableHead>
              <TableHead className="h-11 px-3 whitespace-nowrap">Status</TableHead>
              {canWrite ? (
                <TableHead className="h-11 px-3 text-right whitespace-nowrap">Actions</TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((plan) => (
              <TableRow key={plan.id} className="[&>td]:py-3">
                {!hideItemColumn ? (
                  <TableCell className="px-3 whitespace-nowrap">
                    <Link
                      href={`/p/${propertySlug}/inventory/items/${plan.itemId}`}
                      className="font-medium text-primary underline underline-offset-4 hover:text-primary/80"
                    >
                      {plan.itemName}
                    </Link>
                  </TableCell>
                ) : null}
                <TableCell className="max-w-[12rem] px-3">
                  <p className="font-medium text-foreground">{plan.name}</p>
                  {plan.instructions ? (
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                      {plan.instructions}
                    </p>
                  ) : null}
                  {plan.partsNeeded && plan.partsNeeded.length > 0 ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Parts: {plan.partsNeeded.join(", ")}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="px-3 text-sm whitespace-nowrap text-muted-foreground">
                  {formatMaintenanceTrigger(
                    plan.triggerType,
                    plan.intervalValue,
                    plan.intervalUnit,
                  )}
                </TableCell>
                <TableCell className="px-3 text-sm whitespace-nowrap text-muted-foreground">
                  {formatDate(plan.lastPerformedOn)}
                </TableCell>
                <TableCell className="px-3 text-sm tabular-nums whitespace-nowrap text-foreground">
                  {formatDate(plan.nextDueOn)}
                </TableCell>
                <TableCell className="hidden px-3 text-sm whitespace-nowrap text-muted-foreground 2xl:table-cell">
                  {plan.provider || "—"}
                </TableCell>
                <TableCell className="px-3 text-right text-sm tabular-nums whitespace-nowrap text-muted-foreground">
                  {formatMoney(plan.estimatedCostCents, currency)}
                </TableCell>
                <TableCell className="px-3 whitespace-nowrap">
                  <Badge variant={dueStateBadgeVariant(plan.dueState)}>
                    {dueStateLabel(plan.dueState)}
                  </Badge>
                </TableCell>
                {canWrite ? (
                  <TableCell className="px-3 text-right whitespace-nowrap">
                    <div className="flex justify-end gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="size-8 p-0 text-muted-foreground hover:text-foreground"
                        aria-label={`Log completion for ${plan.name}`}
                        title="Log completion"
                        onClick={() =>
                          setCompletionTarget({
                            id: plan.id,
                            name: plan.name,
                            itemName: plan.itemName,
                            nextDueOn: plan.nextDueOn,
                          })
                        }
                      >
                        <CheckCircle2 className="size-3.5" aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="size-8 p-0 text-muted-foreground hover:text-foreground"
                        aria-label={`Edit ${plan.name}`}
                        title="Edit plan"
                        onClick={() => openEdit(plan)}
                      >
                        <Pencil className="size-3.5" aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="size-8 p-0 text-muted-foreground hover:text-foreground"
                        aria-label={`Archive ${plan.name}`}
                        title="Archive plan"
                        onClick={() => {
                          setError("");
                          setNotice("");
                          setArchiveTarget(plan);
                        }}
                      >
                        <Archive className="size-3.5" aria-hidden />
                      </Button>
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {showSummary ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-[1rem] bg-destructive/10 px-5 py-4 ring-1 ring-foreground/10">
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
              Overdue
            </p>
            <p className="mt-1 font-heading text-3xl font-semibold tabular-nums text-foreground">
              {overdueCount}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">Past their date</p>
          </div>
          <div className="rounded-[1rem] bg-warning/10 px-5 py-4 ring-1 ring-foreground/10">
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
              Due soon
            </p>
            <p className="mt-1 font-heading text-3xl font-semibold tabular-nums text-foreground">
              {upcomingCount}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">Coming up</p>
          </div>
          <div className="rounded-[1rem] bg-success/10 px-5 py-4 ring-1 ring-foreground/10">
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
              Active
            </p>
            <p className="mt-1 font-heading text-3xl font-semibold tabular-nums text-foreground">
              {activeCount}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">On track</p>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          {fixedItemId
            ? "Recurring upkeep for this item. Logging a completion moves the next due date forward."
            : "Recurring upkeep for the things at this property. Logging a completion moves the next due date forward."}
        </p>
        {canWrite ? (
          <Button type="button" size="sm" className="h-9 gap-1.5 px-3" onClick={openCreate}>
            <Plus className="size-4" aria-hidden />
            New plan
          </Button>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success" role="status">
          {notice}
        </p>
      ) : null}

      {plans.length === 0 ? (
        <div className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Wrench className="size-5" strokeWidth={1.5} aria-hidden />
          </div>
          <h3 className="mt-4 font-heading text-xl font-semibold text-foreground">
            No maintenance plans yet
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Add a plan for anything that needs caring for on a schedule, and we&apos;ll keep an eye
            on when it&apos;s next due.
          </p>
          {canWrite ? (
            <Button type="button" className="mt-5 h-9 gap-1.5 px-4" onClick={openCreate}>
              <Plus className="size-4" aria-hidden />
              Add a plan
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-6">
          {GROUPS.map((group) => {
            const rows = plans.filter((plan) => plan.dueState === group.state);
            if (rows.length === 0) return null;
            return (
              <section key={group.state} className="space-y-3">
                <div>
                  <h2 className="font-heading text-lg font-semibold text-foreground">
                    {group.title}
                  </h2>
                  <p className="text-sm text-muted-foreground">{group.description}</p>
                </div>
                {renderPlanTable(rows)}
              </section>
            );
          })}
        </div>
      )}

      {logs.length > 0 ? (
        <section className="space-y-3">
          <div>
            <h3 className="font-heading text-lg font-semibold text-foreground">Completion log</h3>
            <p className="text-sm text-muted-foreground">
              Recent completions recorded for this {fixedItemId ? "item" : "property"}.
            </p>
          </div>
          <div className="overflow-x-auto rounded-[1rem] ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-11 px-4">Date</TableHead>
                  <TableHead className="h-11 px-4">Plan</TableHead>
                  {!hideItemColumn ? <TableHead className="h-11 px-4">Item</TableHead> : null}
                  <TableHead className="h-11 px-4">Notes</TableHead>
                  <TableHead className="h-11 px-4">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log) => (
                  <TableRow key={log.id} className="[&>td]:py-3">
                    <TableCell className="px-4 text-sm tabular-nums text-foreground">
                      {formatDate(log.performedOn)}
                    </TableCell>
                    <TableCell className="px-4 text-sm text-foreground">
                      {log.planName ?? "—"}
                    </TableCell>
                    {!hideItemColumn ? (
                      <TableCell className="px-4 text-sm text-muted-foreground">
                        {log.itemName}
                      </TableCell>
                    ) : null}
                    <TableCell className="max-w-[24rem] px-4 text-sm text-muted-foreground">
                      {log.notes || "—"}
                    </TableCell>
                    <TableCell className="px-4 text-sm tabular-nums text-muted-foreground">
                      {formatMoney(log.costCents, currency)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      ) : null}

      {formOpen ? (
        <MaintenancePlanForm
          propertyId={propertyId}
          currency={currency}
          items={items}
          plan={toFormExisting(editing)}
          fixedItemId={fixedItemId}
          open
          onOpenChange={(open) => {
            setFormOpen(open);
            if (!open) setEditing(null);
          }}
          onSaved={(message) => {
            setNotice(message);
            router.refresh();
          }}
        />
      ) : null}

      {completionTarget ? (
        <CompletionDialog
          propertyId={propertyId}
          currency={currency}
          plan={completionTarget}
          open
          onOpenChange={(open) => {
            if (!open) setCompletionTarget(null);
          }}
          onSaved={(message) => {
            setNotice(message);
            router.refresh();
          }}
        />
      ) : null}

      <Dialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive {archiveTarget?.name}?</DialogTitle>
            <DialogDescription>
              It leaves your maintenance list and stops sending alerts. Past completions stay in
              the log.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setArchiveTarget(null)}
            >
              Keep plan
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={pending}
              onClick={confirmArchive}
            >
              {pending ? "Archiving..." : "Archive plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
