"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const MODULE_LABELS: Record<string, string> = {
  items: "Items",
  maintenance_plans: "Maintenance plans",
  maintenance_logs: "Maintenance logs",
  item_loans: "Loans",
  item_links: "Related items",
  item_field_definitions: "Custom fields",
  projects: "Projects",
  tasks: "Tasks",
  expenses: "Expenses",
  metrics: "Metrics",
  readings: "Readings",
  dataset_rows: "Dataset rows",
};

interface DryRunResult {
  counts: { total: number; valid: number; invalid: number };
  errors: Array<{ row: number; field?: string; message: string }>;
  preview: unknown[];
  previewToken: string;
}

interface CommitResult {
  inserted: number;
  updated: number;
  skipped: number;
}

interface ImportDialogProps {
  propertyId: string;
  module: string;
  datasetId?: string;
  canWrite?: boolean;
  defaultOpen?: boolean;
  triggerLabel?: string;
}

/**
 * Shared CSV import flow: choose a file, run a dry-run check that writes
 * nothing, review counts/errors, then commit atomically into this property.
 */
export function ImportDialog({
  propertyId,
  module,
  datasetId,
  canWrite = true,
  defaultOpen = false,
  triggerLabel = "Import CSV",
}: ImportDialogProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(defaultOpen);
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [onConflict, setOnConflict] = useState<"skip" | "update">("skip");
  const [dry, setDry] = useState<DryRunResult | null>(null);
  const [result, setResult] = useState<CommitResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function reset() {
    setCsv("");
    setFileName("");
    setDry(null);
    setResult(null);
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  async function readFile(file: File) {
    setError("");
    setDry(null);
    setResult(null);
    try {
      const text = await file.text();
      setCsv(text);
      setFileName(file.name);
    } catch {
      setError("We couldn't read that file. Try choosing it again.");
    }
  }

  async function runCheck() {
    if (!csv.trim()) {
      setError("Choose a CSV file first.");
      return;
    }
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch(`/api/v1/import/${propertyId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ module, csv, datasetId, onConflict }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        data?: DryRunResult;
        error?: { message?: string };
        counts?: DryRunResult["counts"];
        errors?: DryRunResult["errors"];
        previewToken?: string;
      };
      if (!response.ok) {
        setError(body.error?.message ?? "That check didn't finish. Try again.");
        return;
      }
      const data =
        body.data ??
        (body.previewToken
          ? {
              counts: body.counts!,
              errors: body.errors ?? [],
              preview: [],
              previewToken: body.previewToken,
            }
          : null);
      if (data) setDry(data);
    } catch {
      setError("That check didn't finish. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!dry || dry.counts.invalid > 0) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/import/${propertyId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          module,
          csv,
          datasetId,
          onConflict,
          previewToken: dry.previewToken,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        data?: CommitResult;
        error?: { message?: string };
      } & CommitResult;
      if (!response.ok) {
        setError(body.error?.message ?? "Nothing was saved. Check the file and try again.");
        return;
      }
      const committed = body.data ?? body;
      setResult({
        inserted: committed.inserted ?? 0,
        updated: committed.updated ?? 0,
        skipped: committed.skipped ?? 0,
      });
      setDry(null);
      router.refresh();
    } catch {
      setError("Nothing was saved. Check the file and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!canWrite) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-9 gap-1.5 px-3.5"
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        <FileUp className="size-4" aria-hidden />
        {triggerLabel}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) reset();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Bring in a CSV</DialogTitle>
            <DialogDescription>
              We&apos;ll check every row first and show you what will happen. Nothing is saved
              until you confirm.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="hearth-import-file">
                {MODULE_LABELS[module] ?? module} CSV file
              </Label>
              <input
                ref={inputRef}
                id="hearth-import-file"
                type="file"
                accept=".csv,text/csv"
                className="block w-full rounded-[0.625rem] border border-border bg-background px-3 py-2 text-sm file:mr-3 file:rounded-[0.5rem] file:border-0 file:bg-accent file:px-3 file:py-1.5 file:text-sm file:text-accent-foreground"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void readFile(file);
                }}
              />
              {fileName ? (
                <p className="text-xs text-muted-foreground">Chosen file: {fileName}</p>
              ) : null}
            </div>

            <div className="grid gap-1.5">
              <Label>If a row already exists</Label>
              <Select
                value={onConflict}
                onValueChange={(value) => setOnConflict(value as "skip" | "update")}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="skip">Leave it alone</SelectItem>
                  <SelectItem value="update">Update it with this file</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {error ? (
              <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            ) : null}

            {dry ? (
              <div className="space-y-2 rounded-[0.75rem] bg-card p-4 ring-1 ring-foreground/10">
                <p className="text-sm text-foreground">
                  {dry.counts.total} row{dry.counts.total === 1 ? "" : "s"} checked ·{" "}
                  <span className="text-success">{dry.counts.valid} ready</span>
                  {dry.counts.invalid > 0 ? (
                    <>
                      {" "}
                      · <span className="text-destructive">{dry.counts.invalid} to fix</span>
                    </>
                  ) : null}
                </p>
                {dry.errors.length > 0 ? (
                  <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-destructive">
                    {dry.errors.slice(0, 20).map((rowError, index) => (
                      <li key={`${rowError.row}-${index}`}>
                        Row {rowError.row}
                        {rowError.field ? ` (${rowError.field})` : ""}: {rowError.message}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs leading-5 text-muted-foreground">
                    Everything looks ready. Confirm when you&apos;re happy and we&apos;ll save it
                    all together.
                  </p>
                )}
              </div>
            ) : null}

            {result ? (
              <p role="status" className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
                Added {result.inserted}, updated {result.updated}, and skipped {result.skipped}.
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setOpen(false);
                reset();
              }}
            >
              Close
            </Button>
            <Button type="button" variant="outline" disabled={busy || !csv} onClick={runCheck}>
              {busy ? "Checking…" : "Check file"}
            </Button>
            <Button
              type="button"
              disabled={busy || !dry || dry.counts.invalid > 0}
              onClick={commit}
            >
              {busy ? "Saving…" : "Import rows"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
