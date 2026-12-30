"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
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
import { formatDate } from "@/lib/items";
import { formatMetricNumber } from "@/lib/metrics";
import { ReadingForm } from "./reading-form";

export interface ReadingRow {
  id: string;
  value: number;
  recordedOn: string;
  notes: string | null;
}

interface ReadingTableProps {
  metricId: string;
  kind: string;
  unit: string;
  readings: ReadingRow[];
  canWrite: boolean;
}

export function ReadingTable({ metricId, kind, unit, readings, canWrite }: ReadingTableProps) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReadingRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const editing = editingId ? readings.find((reading) => reading.id === editingId) : undefined;

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/metrics/${metricId}/readings/${deleteTarget.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't remove. Try again.");
        return;
      }
      setDeleteTarget(null);
      if (editingId === deleteTarget.id) setEditingId(null);
      setNotice("Reading removed.");
      router.refresh();
    } catch {
      setError("That didn't remove. Try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="space-y-4 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
      <div>
        <h2 className="font-heading text-lg font-semibold text-foreground">Readings</h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Each reading is a single point in time — add one whenever something changes.
        </p>
      </div>

      {canWrite ? (
        <div className="rounded-[0.75rem] bg-muted/35 p-4 ring-1 ring-foreground/5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-foreground">
              {editing ? "Edit reading" : "Add a reading"}
            </h3>
            {editing ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => {
                  setEditingId(null);
                  setError("");
                  setNotice("");
                }}
              >
                <Plus className="size-3.5" aria-hidden />
                New reading instead
              </Button>
            ) : null}
          </div>
          <ReadingForm
            key={editing?.id ?? "new"}
            metricId={metricId}
            kind={kind}
            unit={unit}
            reading={editing}
            onSaved={(message) => {
              setNotice(message);
              setError("");
              setEditingId(null);
              router.refresh();
            }}
            onCancel={editing ? () => setEditingId(null) : undefined}
          />
        </div>
      ) : null}

      {notice ? (
        <p role="status" className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {readings.length === 0 ? (
        <p className="rounded-[0.75rem] bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground">
          No readings in this range yet.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead>Notes</TableHead>
                {canWrite ? <TableHead className="text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {readings.map((reading) => (
                <TableRow key={reading.id}>
                  <TableCell>{formatDate(reading.recordedOn)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMetricNumber(reading.value, kind, unit)}
                  </TableCell>
                  <TableCell className="max-w-[320px] text-muted-foreground">
                    {reading.notes || "—"}
                  </TableCell>
                  {canWrite ? (
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1 px-2 text-xs"
                          onClick={() => {
                            setEditingId(reading.id);
                            setNotice("");
                            setError("");
                          }}
                        >
                          <Pencil className="size-3.5" aria-hidden />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                          onClick={() => setDeleteTarget(reading)}
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                          Remove
                        </Button>
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove this reading?</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? `${formatMetricNumber(deleteTarget.value, kind, unit)} on ${formatDate(deleteTarget.recordedOn)} will be removed from the history.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Keep it
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDelete}
              disabled={deleting}
            >
              {deleting ? "Removing..." : "Remove reading"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
