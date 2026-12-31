"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  buildRowPayload,
  cellInputType,
  fieldIssues,
  rowToDraft,
  type CellInputValue,
} from "@/lib/datasets";
import type { DatasetColumn } from "@/server/db/schema/datasets";

export interface DatasetRowRecord {
  id: string;
  data: Record<string, unknown>;
  externalId: string | null;
}

interface RowSheetProps {
  datasetId: string;
  columns: DatasetColumn[];
  row: DatasetRowRecord;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (row: DatasetRowRecord) => void;
  onDeleted: (rowId: string) => void;
}

const NONE_VALUE = "__none__";

/**
 * Slide-over detail editor for one row, including its external ID.
 * Mount this only while a row is selected so each open starts fresh.
 */
export function RowSheet({
  datasetId,
  columns,
  row,
  open,
  onOpenChange,
  onSaved,
  onDeleted,
}: RowSheetProps) {
  const [draft, setDraft] = useState<Record<string, CellInputValue>>(() =>
    rowToDraft(columns, row.data),
  );
  const [externalId, setExternalId] = useState(row.externalId ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  function update(key: string, value: CellInputValue) {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  async function save() {
    setError("");
    setPending(true);
    try {
      const response = await fetch(`/api/v1/datasets/${datasetId}/rows/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: buildRowPayload(columns, draft),
          externalId: externalId.trim() ? externalId.trim() : null,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string; issues?: Record<string, string[]> };
        };
        setErrors(fieldIssues(body.error?.issues));
        setError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      const body = (await response.json()) as {
        row?: {
          id: string;
          data: Record<string, unknown>;
          externalId: string | null;
        };
      };
      if (body.row) onSaved(body.row);
      onOpenChange(false);
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    setDeleting(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/datasets/${datasetId}/rows/${row.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't remove. Try again.");
        setDeleteOpen(false);
        return;
      }
      setDeleteOpen(false);
      onOpenChange(false);
      onDeleted(row.id);
    } catch {
      setError("That didn't remove. Try again.");
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Row details</SheetTitle>
          <SheetDescription>
            Edit any field, then save when you&apos;re ready. External IDs are handy for keeping
            exports and imports in step.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-2">
          {error ? (
            <p
              role="alert"
              className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          {columns.map((column) => {
            const value = draft[column.key] ?? (column.type === "boolean" ? false : "");
            const message = errors[column.key];
            const inputId = `row-field-${column.key}`;
            return (
              <div key={column.key}>
                <Label htmlFor={inputId}>
                  {column.label}
                  {column.required ? <span className="text-destructive"> *</span> : null}
                </Label>

                {column.type === "boolean" ? (
                  <label className="mt-1.5 flex items-center gap-2 text-sm text-foreground">
                    <Checkbox
                      id={inputId}
                      checked={value === true}
                      onCheckedChange={(checked) => update(column.key, checked === true)}
                    />
                    {value === true ? "Yes" : "No"}
                  </label>
                ) : column.type === "select" ? (
                  <Select
                    items={[
                      ...(column.required
                        ? []
                        : [{ value: NONE_VALUE, label: "Not set" }]),
                      ...(column.options ?? []).map((option) => ({
                        value: option,
                        label: option,
                      })),
                    ]}
                    value={value === "" ? NONE_VALUE : String(value)}
                    onValueChange={(next) => {
                      if (typeof next !== "string") return;
                      update(column.key, next === NONE_VALUE ? "" : next);
                    }}
                  >
                    <SelectTrigger
                      id={inputId}
                      className="mt-1.5 h-9 w-full"
                      aria-invalid={Boolean(message)}
                    >
                      <SelectValue>
                        {value === "" ? "Not set" : String(value)}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {!column.required ? (
                        <SelectItem value={NONE_VALUE}>Not set</SelectItem>
                      ) : null}
                      {(column.options ?? []).map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={inputId}
                    type={cellInputType(column.type)}
                    value={String(value)}
                    className="mt-1.5 h-9"
                    aria-invalid={Boolean(message)}
                    placeholder={
                      column.type === "url"
                        ? "https://"
                        : column.type === "date"
                          ? "2026-01-31"
                          : undefined
                    }
                    onChange={(event) => update(column.key, event.target.value)}
                  />
                )}

                {message ? (
                  <p className="mt-1 text-xs text-destructive">{message}</p>
                ) : null}
              </div>
            );
          })}

          <div>
            <Label htmlFor="row-external-id">External ID</Label>
            <Input
              id="row-external-id"
              value={externalId}
              maxLength={200}
              placeholder="Optional — match another system's number"
              className="mt-1.5 h-9"
              aria-invalid={Boolean(errors.externalId)}
              onChange={(event) => {
                setExternalId(event.target.value);
                setErrors((current) => {
                  if (!current.externalId) return current;
                  const next = { ...current };
                  delete next.externalId;
                  return next;
                });
              }}
            />
            {errors.externalId ? (
              <p className="mt-1 text-xs text-destructive">{errors.externalId}</p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                Unique within this dataset.
              </p>
            )}
          </div>
        </div>

        <SheetFooter className="flex-row items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            className="h-9 gap-1.5 px-3 text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="size-4" aria-hidden />
            Remove row
          </Button>
          <Button type="button" className="h-9 px-4" disabled={pending} onClick={() => void save()}>
            {pending ? "Saving..." : "Save row"}
          </Button>
        </SheetFooter>
      </SheetContent>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove this row?</DialogTitle>
            <DialogDescription>
              It leaves the grid but stays saved, so it can be brought back later if you change
              your mind.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setDeleteOpen(false)}
            >
              Keep row
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={deleting}
              onClick={() => void remove()}
            >
              {deleting ? "Removing..." : "Remove row"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Sheet>
  );
}
