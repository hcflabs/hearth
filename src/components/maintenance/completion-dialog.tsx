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

export interface CompletionTarget {
  id: string;
  name: string;
  itemName: string;
  nextDueOn?: string | null;
}

interface CompletionDialogProps {
  propertyId: string;
  currency: string;
  plan: CompletionTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (message: string) => void;
}

function todayInput(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function inputToCents(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return Math.round(numeric * 100);
}

export function CompletionDialog({
  propertyId,
  currency,
  plan,
  open,
  onOpenChange,
  onSaved,
}: CompletionDialogProps) {
  const [performedOn, setPerformedOn] = useState(todayInput());
  const [cost, setCost] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!plan) return;
    setError("");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(performedOn)) {
      setError("Choose the date this was done.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch(
        `/api/v1/properties/${propertyId}/maintenance/plans/${plan.id}/logs`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            performedOn,
            costCents: inputToCents(cost),
            notes: notes.trim() ? notes.trim() : null,
          }),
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
      onSaved("Completion logged");
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open && plan !== null}
      onOpenChange={(next) => {
        if (!next) onOpenChange(false);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log completion</DialogTitle>
          <DialogDescription>
            {plan
              ? `Record that “${plan.name}” was done. The next due date moves forward automatically.`
              : ""}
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

          <div className="space-y-1.5">
            <Label htmlFor="completion-date">Date done</Label>
            <Input
              id="completion-date"
              type="date"
              value={performedOn}
              onChange={(event) => setPerformedOn(event.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="completion-cost">Cost ({currency})</Label>
            <Input
              id="completion-cost"
              inputMode="decimal"
              value={cost}
              placeholder="Optional"
              onChange={(event) => setCost(event.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="completion-notes">Notes</Label>
            <Textarea
              id="completion-notes"
              value={notes}
              rows={3}
              placeholder="Optional — what was done, parts used, anything to remember."
              onChange={(event) => setNotes(event.target.value)}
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
              {pending ? "Saving..." : "Log completion"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
