"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  INTERVAL_UNIT_OPTIONS,
  MILEAGE_UNIT_OPTIONS,
  TRIGGER_TYPE_OPTIONS,
  type MaintenanceIntervalUnit,
  type MaintenanceTriggerType,
} from "@/lib/maintenance";

export interface MaintenancePlanFormItem {
  id: string;
  name: string;
}

export interface MaintenancePlanFormExisting {
  id: string;
  itemId: string;
  itemName?: string;
  name: string;
  triggerType: MaintenanceTriggerType;
  instructions: string | null;
  partsNeeded: string[] | null;
  provider: string | null;
  contact: string | null;
  intervalValue: number | null;
  intervalUnit: MaintenanceIntervalUnit | null;
  estimatedCostCents: number | null;
  isActive: boolean;
}

interface MaintenancePlanFormProps {
  propertyId: string;
  currency: string;
  items: MaintenancePlanFormItem[];
  plan?: MaintenancePlanFormExisting | null;
  fixedItemId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (message: string) => void;
}

interface FormState {
  itemId: string;
  name: string;
  triggerType: MaintenanceTriggerType;
  instructions: string;
  partsNeeded: string;
  provider: string;
  contact: string;
  intervalValue: string;
  intervalUnit: MaintenanceIntervalUnit;
  estimatedCost: string;
}

function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return String(cents / 100);
}

function inputToCents(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return Math.round(numeric * 100);
}

function initialState(
  plan: MaintenancePlanFormExisting | null | undefined,
  fixedItemId: string | undefined,
  items: MaintenancePlanFormItem[],
): FormState {
  return {
    itemId: plan?.itemId ?? fixedItemId ?? items[0]?.id ?? "",
    name: plan?.name ?? "",
    triggerType: plan?.triggerType ?? "time",
    instructions: plan?.instructions ?? "",
    partsNeeded: plan?.partsNeeded?.join(", ") ?? "",
    provider: plan?.provider ?? "",
    contact: plan?.contact ?? "",
    intervalValue: plan?.intervalValue ? String(plan.intervalValue) : "1",
    intervalUnit: plan?.intervalUnit ?? "months",
    estimatedCost: centsToInput(plan?.estimatedCostCents),
  };
}

export function MaintenancePlanForm({
  propertyId,
  currency,
  items,
  plan,
  fixedItemId,
  open,
  onOpenChange,
  onSaved,
}: MaintenancePlanFormProps) {
  const [form, setForm] = useState<FormState>(() => initialState(plan, fixedItemId, items));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateTrigger(triggerType: MaintenanceTriggerType) {
    setForm((current) => {
      const wasMileage =
        current.intervalUnit === "miles" || current.intervalUnit === "kilometers";
      const intervalUnit: MaintenanceIntervalUnit =
        triggerType === "mileage"
          ? wasMileage
            ? current.intervalUnit
            : "miles"
          : triggerType === "time"
            ? wasMileage
              ? "months"
              : current.intervalUnit
            : current.intervalUnit;
      return { ...current, triggerType, intervalUnit };
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const itemId = fixedItemId ?? form.itemId;
    if (!itemId) {
      setError("Choose which item this plan belongs to.");
      return;
    }
    let intervalValue: number | undefined;
    if (form.triggerType !== "manual") {
      intervalValue = Number(form.intervalValue);
      if (!Number.isInteger(intervalValue) || intervalValue < 1) {
        setError("Enter how often this comes around as a whole number of one or more.");
        return;
      }
    }

    setPending(true);
    try {
      const payload = {
        ...(plan ? {} : { itemId }),
        name: form.name.trim(),
        triggerType: form.triggerType,
        instructions: form.instructions.trim() ? form.instructions.trim() : null,
        partsNeeded: form.partsNeeded
          .split(",")
          .map((part) => part.trim())
          .filter((part) => part.length > 0),
        provider: form.provider.trim() ? form.provider.trim() : null,
        contact: form.contact.trim() ? form.contact.trim() : null,
        ...(form.triggerType !== "manual"
          ? { intervalValue, intervalUnit: form.intervalUnit }
          : {}),
        estimatedCostCents: inputToCents(form.estimatedCost),
      };
      const response = await fetch(
        plan
          ? `/api/v1/properties/${propertyId}/maintenance/plans/${plan.id}`
          : `/api/v1/properties/${propertyId}/maintenance/plans`,
        {
          method: plan ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      onOpenChange(false);
      onSaved(plan ? "Plan updated" : "Plan added");
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onOpenChange(false);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{plan ? "Edit plan" : "Add a maintenance plan"}</DialogTitle>
          <DialogDescription>
            {plan
              ? "Update the details for this recurring upkeep."
              : "Recurring upkeep for one of your things. We'll work out the next due date for you."}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          {error ? (
            <p
              role="alert"
              className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          {fixedItemId ? (
            <p className="rounded-[0.625rem] bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              For{" "}
              <span className="font-medium text-foreground">
                {plan?.itemName ??
                  items.find((item) => item.id === fixedItemId)?.name ??
                  "this item"}
              </span>
            </p>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-item">Item</Label>
              <select
                id="maintenance-item"
                value={form.itemId}
                className="h-9 w-full rounded-[0.625rem] border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring dark:bg-input/30"
                onChange={(event) => update("itemId", event.target.value)}
                required
              >
                <option value="">Choose an item</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="maintenance-name">Plan name</Label>
            <Input
              id="maintenance-name"
              value={form.name}
              maxLength={200}
              placeholder="Change HVAC filter"
              onChange={(event) => update("name", event.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="maintenance-trigger">Alert trigger</Label>
            <select
              id="maintenance-trigger"
              value={form.triggerType}
              className="h-9 w-full rounded-[0.625rem] border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring dark:bg-input/30"
              onChange={(event) =>
                updateTrigger(event.target.value as MaintenanceTriggerType)
              }
            >
              {TRIGGER_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          {form.triggerType !== "manual" ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="maintenance-interval-value">
                  {form.triggerType === "mileage" ? "Repeat every distance" : "Repeat every"}
                </Label>
                <Input
                  id="maintenance-interval-value"
                  type="number"
                  min="1"
                  step="1"
                  value={form.intervalValue}
                  onChange={(event) => update("intervalValue", event.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="maintenance-interval-unit">Unit</Label>
                <select
                  id="maintenance-interval-unit"
                  value={form.intervalUnit}
                  className="h-9 w-full rounded-[0.625rem] border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring dark:bg-input/30"
                  onChange={(event) =>
                    update("intervalUnit", event.target.value as MaintenanceIntervalUnit)
                  }
                >
                  {(form.triggerType === "mileage"
                    ? MILEAGE_UNIT_OPTIONS
                    : INTERVAL_UNIT_OPTIONS
                  ).map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <p className="rounded-[0.625rem] bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              Manual alerts stay on the list without a due date until you log them.
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="maintenance-instructions">Instructions</Label>
            <Textarea
              id="maintenance-instructions"
              value={form.instructions}
              rows={3}
              placeholder="Optional — how it should be done, or what to check."
              onChange={(event) => update("instructions", event.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="maintenance-parts">Parts needed</Label>
            <Input
              id="maintenance-parts"
              value={form.partsNeeded}
              placeholder="Optional — separate parts with commas"
              onChange={(event) => update("partsNeeded", event.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-provider">Provider</Label>
              <Input
                id="maintenance-provider"
                value={form.provider}
                placeholder="Who does the work?"
                onChange={(event) => update("provider", event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-contact">Contact</Label>
              <Input
                id="maintenance-contact"
                value={form.contact}
                placeholder="Phone or email"
                onChange={(event) => update("contact", event.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="maintenance-cost">Estimated cost ({currency})</Label>
            <Input
              id="maintenance-cost"
              inputMode="decimal"
              value={form.estimatedCost}
              placeholder="Optional"
              onChange={(event) => update("estimatedCost", event.target.value)}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" className="h-9 px-4" disabled={pending}>
              {pending ? "Saving..." : plan ? "Save changes" : "Add plan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
