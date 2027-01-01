"use client";

import { useEffect, useRef, useState } from "react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Plus, Scale, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  archiveWeight,
  createWeight,
  describePetsError,
  listWeights,
  PetsApiError,
  updateWeight,
} from "@/lib/pets-ui/api";
import {
  formatGrams,
  formatPetDate,
  formatWeight,
  formatWeightNumber,
  WEIGHT_UNIT_OPTIONS,
} from "@/lib/pets-ui/format";
import type { WeightEntry, WeightUnit, WeightWriteInput } from "@/lib/pets-ui/types";
import {
  emptyToNull,
  parseIssues,
  todayDateOnly,
  weightSchema,
  type IssueMap,
} from "@/lib/pets-ui/validation";
import {
  ConfirmDialog,
  DialogActions,
  FieldError,
  FormAlert,
  PetFormDialog,
  PetSectionCard,
  SectionEmpty,
  SectionError,
  SectionLoading,
} from "./ui";

interface WeightSectionProps {
  petId: string;
  canWrite: boolean;
  onPetChanged: () => void;
}

interface WeightFormState {
  measuredOn: string;
  value: string;
  unit: WeightUnit;
  notes: string;
}

function initialWeightForm(weight?: WeightEntry): WeightFormState {
  return {
    measuredOn: weight?.measuredOn ?? todayDateOnly(),
    value: weight ? String(weight.value) : "",
    unit: weight?.unit ?? "kg",
    notes: weight?.notes ?? "",
  };
}

export function WeightChart({ weights }: { weights: WeightEntry[] }) {
  const points = [...weights]
    .sort((a, b) => {
      const byDate = a.measuredOn.localeCompare(b.measuredOn);
      if (byDate !== 0) return byDate;
      return a.createdAt.localeCompare(b.createdAt);
    })
    .map((entry) => ({
      label: formatPetDate(entry.measuredOn),
      grams: entry.normalizedGrams,
      display: formatWeight(entry.value, entry.unit),
    }));

  const config: ChartConfig = {
    grams: {
      label: "Weight (grams)",
      color: "var(--chart-1)",
    },
  };

  return (
    <ChartContainer config={config} className="h-[260px] w-full">
      <LineChart data={points} margin={{ top: 8, right: 12, bottom: 8, left: 4 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          interval={Math.max(0, Math.ceil(points.length / 6) - 1)}
          tickMargin={8}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={64}
          tickFormatter={(value: number) => formatWeightNumber(value)}
        />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              labelKey="label"
              formatter={(value) => (
                <span className="font-mono tabular-nums">
                  {formatGrams(typeof value === "number" ? value : Number(value))}
                </span>
              )}
            />
          }
        />
        <Line
          dataKey="grams"
          type="linear"
          stroke="var(--color-grams)"
          strokeWidth={2}
          dot={{ r: 3, strokeWidth: 0, fill: "var(--color-grams)" }}
          activeDot={{ r: 4 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ChartContainer>
  );
}

export function WeightSection({ petId, canWrite, onPetChanged }: WeightSectionProps) {
  const [weights, setWeights] = useState<WeightEntry[]>([]);
  const [currentWeight, setCurrentWeight] = useState<WeightEntry | null>(null);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(100);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const requestId = useRef(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<WeightEntry | undefined>(undefined);
  const [form, setForm] = useState<WeightFormState>(() => initialWeightForm());
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});

  const [deleteTarget, setDeleteTarget] = useState<WeightEntry | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await listWeights(petId, { order: "desc", page, limit: 100 });
        if (requestId.current !== current) return;
        setWeights(response.weights);
        setCurrentWeight(response.currentWeight);
        setTotal(response.total);
        setLimit(response.limit);
      } catch (caught) {
        if (requestId.current !== current) return;
        setError(describePetsError(caught));
      } finally {
        if (requestId.current === current) setLoading(false);
      }
    }
    void load();
  }, [petId, page, reloadToken]);

  function openCreate() {
    setEditing(undefined);
    setForm(initialWeightForm());
    setIssues({});
    setFormError("");
    setDialogOpen(true);
  }

  function openEdit(entry: WeightEntry) {
    setEditing(entry);
    setForm(initialWeightForm(entry));
    setIssues({});
    setFormError("");
    setDialogOpen(true);
  }

  function updateField<K extends keyof WeightFormState>(key: K, value: WeightFormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setIssues((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setIssues({});
    const payload: WeightWriteInput = {
      measuredOn: form.measuredOn,
      value: form.value.trim() === "" ? Number.NaN : Number(form.value),
      unit: form.unit,
      notes: emptyToNull(form.notes),
    };
    const parsed = parseIssues(weightSchema, payload);
    if (!parsed.data) {
      setIssues(parsed.issues);
      setFormError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      if (editing) {
        await updateWeight(petId, editing.id, parsed.data);
      } else {
        await createWeight(petId, parsed.data);
      }
      setDialogOpen(false);
      setPage(1);
      setReloadToken((token) => token + 1);
      onPetChanged();
    } catch (caught) {
      setFormError(describePetsError(caught));
      if (caught instanceof PetsApiError) setIssues(caught.issues);
    } finally {
      setPending(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await archiveWeight(petId, deleteTarget.id);
      setDeleteTarget(null);
      setReloadToken((token) => token + 1);
      onPetChanged();
    } catch (caught) {
      setDeleteError(describePetsError(caught));
    } finally {
      setDeleting(false);
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / Math.max(limit, 1)));

  return (
    <PetSectionCard
      title="Weight history"
      description="A time series of weigh-ins in one comparable chart, with the original units kept alongside."
      action={
        canWrite ? (
          <Button type="button" className="h-8 gap-1.5 px-3" onClick={openCreate}>
            <Plus className="size-4" strokeWidth={1.5} aria-hidden />
            Add weight
          </Button>
        ) : null
      }
    >
      {loading ? (
        <SectionLoading rows={3} />
      ) : error ? (
        <SectionError message={error} onRetry={() => setReloadToken((token) => token + 1)} />
      ) : weights.length === 0 ? (
        <SectionEmpty
          icon={<Scale className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No weight entries yet"
          description="Add the first weigh-in and Hearth will chart the trend over time."
          action={
            canWrite ? (
              <Button type="button" className="h-9 gap-1.5 px-4" onClick={openCreate}>
                <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                Add weight
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-[0.75rem] bg-muted/30 px-4 py-3 ring-1 ring-foreground/10">
            <p className="text-sm text-muted-foreground">Current weight</p>
            <p className="font-heading text-xl font-semibold text-foreground">
              {currentWeight ? formatWeight(currentWeight.value, currentWeight.unit) : "—"}
            </p>
            {currentWeight ? (
              <Badge variant="secondary">{formatGrams(currentWeight.normalizedGrams)}</Badge>
            ) : null}
            <p className="ml-auto text-xs text-muted-foreground">
              {total} {total === 1 ? "entry" : "entries"}
            </p>
          </div>

          <div className="mb-2">
            <h3 className="font-heading text-base font-semibold text-foreground">Weight over time</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Every entry is compared in grams so mixed units stay easy to read.
            </p>
          </div>
          <WeightChart weights={weights} />

          <div className="mt-5 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Weight</TableHead>
                  <TableHead className="text-right">In grams</TableHead>
                  <TableHead>Notes</TableHead>
                  {canWrite ? <TableHead className="text-right">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {weights.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell>{formatPetDate(entry.measuredOn)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatWeight(entry.value, entry.unit)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {formatGrams(entry.normalizedGrams)}
                    </TableCell>
                    <TableCell className="max-w-[280px] truncate text-muted-foreground">
                      {entry.notes ?? "—"}
                    </TableCell>
                    {canWrite ? (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button type="button" variant="outline" size="sm" onClick={() => openEdit(entry)}>
                            Edit
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            aria-label={`Archive weight from ${formatPetDate(entry.measuredOn)}`}
                            onClick={() => {
                              setDeleteError("");
                              setDeleteTarget(entry);
                            }}
                          >
                            <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden />
                          </Button>
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {pageCount > 1 ? (
            <div className="mt-4 flex items-center justify-end gap-2 text-sm text-muted-foreground">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Previous
              </Button>
              <span>
                Page {page} of {pageCount}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= pageCount}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}

      <PetFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={editing ? "Edit weight entry" : "Add a weight entry"}
        description="Dates are calendar days; weights use the unit you choose."
      >
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="weight-measured-on">Measured on</Label>
              <Input
                id="weight-measured-on"
                type="date"
                max={todayDateOnly()}
                value={form.measuredOn}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.measuredOn?.[0])}
                onChange={(event) => updateField("measuredOn", event.target.value)}
                required
              />
              <FieldError message={issues.measuredOn?.[0]} />
            </div>
            <div>
              <Label htmlFor="weight-value">Weight</Label>
              <div className="mt-1.5 flex gap-2">
                <Input
                  id="weight-value"
                  type="number"
                  min="0.001"
                  max="999999.999"
                  step="0.001"
                  value={form.value}
                  placeholder="12.4"
                  className="h-9"
                  aria-invalid={Boolean(issues.value?.[0])}
                  onChange={(event) => updateField("value", event.target.value)}
                  required
                />
                <Select
                  items={[...WEIGHT_UNIT_OPTIONS]}
                  value={form.unit}
                  onValueChange={(value) => {
                    if (typeof value === "string") updateField("unit", value as WeightUnit);
                  }}
                >
                  <SelectTrigger aria-label="Weight unit" className="h-9 w-24">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WEIGHT_UNIT_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <FieldError message={issues.value?.[0]} />
              <FieldError message={issues.unit?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="weight-notes">Notes</Label>
              <Textarea
                id="weight-notes"
                value={form.notes}
                rows={2}
                maxLength={1000}
                placeholder="Optional — after a vet visit, at home, and so on."
                className="mt-1.5"
                aria-invalid={Boolean(issues.notes?.[0])}
                onChange={(event) => updateField("notes", event.target.value)}
              />
              <FieldError message={issues.notes?.[0]} />
            </div>
          </div>
          <DialogActions
            pending={pending}
            submitLabel={editing ? "Save changes" : "Add weight"}
            onCancel={() => setDialogOpen(false)}
          />
        </form>
      </PetFormDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Archive this weight entry?"
        description="It will disappear from the chart and current weight. You can add it again later if needed."
        confirmLabel="Archive entry"
        pending={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
      />
    </PetSectionCard>
  );
}
