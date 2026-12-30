"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  METRIC_AGGREGATION_OPTIONS,
  METRIC_KIND_OPTIONS,
  metricKindLabel,
} from "@/lib/metrics";

interface MetricFormProps {
  propertyId: string;
  propertySlug: string;
  currency: string;
  onSaved?: (metric: { id: string }) => void;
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

export function MetricForm({ propertyId, propertySlug, currency, onSaved, onCancel }: MetricFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState("measurement");
  const [unit, setUnit] = useState("");
  const [category, setCategory] = useState("");
  const [aggregation, setAggregation] = useState("sum");
  const [targetValue, setTargetValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const kindItems = METRIC_KIND_OPTIONS.map((option) => ({ ...option }));
  const aggregationItems = METRIC_AGGREGATION_OPTIONS.map((option) => ({ ...option }));

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!name.trim()) {
      setError("Give this metric a name.");
      return;
    }
    if (!unit.trim()) {
      setError("Add the unit readings will be recorded in.");
      return;
    }
    let parsedTarget: number | null = null;
    if (targetValue.trim() !== "") {
      const numeric = Number(targetValue);
      if (!Number.isFinite(numeric)) {
        setError("Enter a target as a number, or leave it blank.");
        return;
      }
      parsedTarget = numeric;
    }

    setPending(true);
    try {
      const response = await fetch(`/api/v1/properties/${propertyId}/metrics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() ? description.trim() : null,
          kind,
          unit: unit.trim(),
          category: category.trim() ? category.trim() : null,
          aggregation,
          targetValue: parsedTarget,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(formatApiError(body));
        return;
      }
      const body = (await response.json()) as { metric?: { id: string } };
      if (body.metric) {
        onSaved?.(body.metric);
        router.push(`/p/${propertySlug}/metrics/${body.metric.id}`);
        router.refresh();
      }
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-6" onSubmit={submit}>
      {error ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <div className="mb-4">
          <h2 className="font-heading text-lg font-semibold text-foreground">What would you like to follow?</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Readings you add later build the story over time.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="metric-name">Metric name</Label>
            <Input
              id="metric-name"
              value={name}
              maxLength={200}
              placeholder="Electric bill"
              className="mt-1.5 h-9"
              onChange={(event) => setName(event.target.value)}
              required
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="metric-description">Description</Label>
            <Textarea
              id="metric-description"
              value={description}
              rows={3}
              placeholder="Optional — what this measures and why you keep an eye on it."
              className="mt-1.5"
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="metric-kind">Kind</Label>
            <Select
              items={kindItems}
              value={kind}
              onValueChange={(value) => {
                if (typeof value === "string") setKind(value);
              }}
            >
              <SelectTrigger id="metric-kind" className="mt-1.5 h-9 w-full">
                <SelectValue>{metricKindLabel(kind)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {kindItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="metric-unit">Unit</Label>
            <Input
              id="metric-unit"
              value={unit}
              maxLength={50}
              placeholder={kind === "currency" ? currency : "kWh"}
              className="mt-1.5 h-9"
              onChange={(event) => setUnit(event.target.value)}
              required
            />
            {kind === "currency" ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Use the 3-letter currency code, like {currency}.
              </p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="metric-category">Category</Label>
            <Input
              id="metric-category"
              value={category}
              maxLength={120}
              placeholder="Utilities"
              className="mt-1.5 h-9"
              onChange={(event) => setCategory(event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="metric-aggregation">How readings combine</Label>
            <Select
              items={aggregationItems}
              value={aggregation}
              onValueChange={(value) => {
                if (typeof value === "string") setAggregation(value);
              }}
            >
              <SelectTrigger id="metric-aggregation" className="mt-1.5 h-9 w-full">
                <SelectValue>{aggregationItems.find((o) => o.value === aggregation)?.label}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {aggregationItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="metric-target">Target (optional)</Label>
            <Input
              id="metric-target"
              inputMode="decimal"
              value={targetValue}
              placeholder="180"
              className="mt-1.5 h-9"
              onChange={(event) => setTargetValue(event.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              We&apos;ll gently flag when a reading goes over this.
            </p>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" className="h-9 px-3" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : "Create metric"}
        </Button>
      </div>
    </form>
  );
}
