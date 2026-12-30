"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatMetricNumber } from "@/lib/metrics";

export interface ReadingFormExisting {
  id: string;
  value: number;
  recordedOn: string;
  notes: string | null;
}

interface ReadingFormProps {
  metricId: string;
  kind: string;
  unit: string;
  reading?: ReadingFormExisting;
  onSaved: (message: string) => void;
  onCancel?: () => void;
}

interface ApiErrorBody {
  error?: {
    message?: string;
    details?: Record<string, string[] | undefined>;
  };
}

function formatApiError(body: ApiErrorBody): string {
  const details = body.error?.details;
  if (details) {
    for (const messages of Object.values(details)) {
      if (messages && messages.length > 0) return messages[0];
    }
  }
  return body.error?.message ?? "That didn't save. Try again.";
}

function todayInput(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function ReadingForm({ metricId, kind, unit, reading, onSaved, onCancel }: ReadingFormProps) {
  const [value, setValue] = useState(reading ? String(reading.value) : "");
  const [recordedOn, setRecordedOn] = useState(reading?.recordedOn ?? todayInput());
  const [notes, setNotes] = useState(reading?.notes ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      setError("Enter a reading as a number.");
      return;
    }
    if (!recordedOn) {
      setError("Choose the date this reading is for.");
      return;
    }

    setPending(true);
    try {
      const payload = {
        value: numeric,
        recordedOn,
        notes: notes.trim() ? notes.trim() : null,
      };
      const response = await fetch(
        reading
          ? `/api/v1/metrics/${metricId}/readings/${reading.id}`
          : `/api/v1/metrics/${metricId}/readings`,
        {
          method: reading ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(formatApiError(body));
        return;
      }
      if (!reading) {
        setValue("");
        setNotes("");
      }
      onSaved(reading ? "Reading updated." : "Reading added.");
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      {error ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="reading-value">
            Value{kind === "currency" ? ` (${unit})` : unit ? ` (${unit})` : ""}
          </Label>
          <Input
            id="reading-value"
            inputMode="decimal"
            value={value}
            placeholder={formatMetricNumber(0, kind, kind === "currency" ? unit : "")}
            className="mt-1.5 h-9"
            onChange={(event) => setValue(event.target.value)}
            required
          />
        </div>
        <div>
          <Label htmlFor="reading-date">Date</Label>
          <Input
            id="reading-date"
            type="date"
            value={recordedOn}
            className="mt-1.5 h-9"
            onChange={(event) => setRecordedOn(event.target.value)}
            required
          />
        </div>
        <div className="sm:col-span-1">
          <Label htmlFor="reading-notes">Notes</Label>
          <Textarea
            id="reading-notes"
            value={notes}
            rows={1}
            maxLength={2000}
            placeholder="Optional note"
            className="mt-1.5 min-h-9"
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" className="h-9 px-3" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : reading ? "Save reading" : "Add reading"}
        </Button>
      </div>
    </form>
  );
}
