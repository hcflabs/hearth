"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { columnIssuesFromApi } from "@/lib/datasets";
import {
  ColumnListEditor,
  EMPTY_COLUMN_DRAFT,
  fromColumnDrafts,
  toColumnDrafts,
  validateColumnDrafts,
  type ColumnDraft,
} from "./column-editor";

export interface DatasetFormExisting {
  id: string;
  name: string;
  description: string | null;
  columns: ColumnDraft[];
  rowCount: number;
}

interface DatasetFormProps {
  mode: "create" | "edit";
  propertyId: string;
  propertySlug: string;
  dataset?: DatasetFormExisting;
  onSaved?: (dataset: { id: string }) => void;
  onCancel?: () => void;
}

interface ApiErrorBody {
  error?: {
    message?: string;
    issues?: Record<string, string[]>;
  };
}

function firstMessage(issues: Record<string, string[]> | undefined): string {
  if (!issues) return "";
  for (const messages of Object.values(issues)) {
    if (messages?.[0]) return messages[0];
  }
  return "";
}

export function DatasetForm({
  mode,
  propertyId,
  propertySlug,
  dataset,
  onSaved,
  onCancel,
}: DatasetFormProps) {
  const router = useRouter();
  const [name, setName] = useState(dataset?.name ?? "");
  const [description, setDescription] = useState(dataset?.description ?? "");
  const [drafts, setDrafts] = useState<ColumnDraft[]>(() =>
    dataset ? dataset.columns : [{ ...EMPTY_COLUMN_DRAFT }],
  );
  const [columnErrors, setColumnErrors] = useState<Record<number, Record<string, string>>>({});
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!name.trim()) {
      setError("Give this dataset a name.");
      return;
    }

    const validation = validateColumnDrafts(drafts);
    if (Object.keys(validation.byIndex).length > 0 || validation.general.length > 0) {
      setColumnErrors(validation.byIndex);
      const firstIssue = Object.values(validation.byIndex)[0];
      const validationMessage =
        validation.general[0] ?? (firstIssue ? Object.values(firstIssue)[0] : undefined);
      setError(validationMessage ?? "Check the highlighted columns.");
      return;
    }

    setColumnErrors({});
    setPending(true);
    try {
      const response = await fetch(
        mode === "create"
          ? `/api/v1/properties/${propertyId}/datasets`
          : `/api/v1/datasets/${dataset?.id}`,
        {
          method: mode === "create" ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            description: description.trim() ? description.trim() : null,
            ...(mode === "create" ? { columns: fromColumnDrafts(drafts) } : {}),
          }),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        const parsed = columnIssuesFromApi(body.error?.issues, drafts.length);
        setColumnErrors(parsed.byIndex);
        setError(
          parsed.general[0] ??
            firstMessage(body.error?.issues) ??
            body.error?.message ??
            "That didn't save. Try again.",
        );
        return;
      }
      const body = (await response.json()) as { dataset?: { id: string } };
      if (mode === "create" && body.dataset) {
        router.push(`/p/${propertySlug}/datasets/${body.dataset.id}`);
        router.refresh();
        return;
      }
      if (body.dataset) onSaved?.(body.dataset);
      router.refresh();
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
          <h2 className="font-heading text-lg font-semibold text-foreground">The basics</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            What will this table keep track of?
          </p>
        </div>
        <div className="grid gap-4">
          <div>
            <Label htmlFor="dataset-name">Name</Label>
            <Input
              id="dataset-name"
              value={name}
              maxLength={160}
              placeholder="Season passes"
              className="mt-1.5 h-9"
              onChange={(event) => setName(event.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="dataset-description">Description</Label>
            <Textarea
              id="dataset-description"
              value={description}
              rows={3}
              placeholder="Optional — a line about what belongs here."
              className="mt-1.5"
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
        </div>
      </section>

      <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <div className="mb-4">
          <h2 className="font-heading text-lg font-semibold text-foreground">Columns</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Start with the fields you need. You can add more later, but keys and types stay
            fixed once rows exist so your data stays consistent.
          </p>
        </div>
        {mode === "create" ? (
          <ColumnListEditor
            columns={drafts}
            onChange={setDrafts}
            errors={columnErrors}
          />
        ) : (
          <p className="rounded-[0.75rem] bg-muted/35 px-4 py-3 text-sm text-muted-foreground">
            {drafts.length} {drafts.length === 1 ? "column" : "columns"} — edit them from the
            Columns button on the dataset page.
          </p>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" className="h-9 px-3" onClick={onCancel}>
            Cancel
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="h-9 px-3"
            onClick={() => router.push(`/p/${propertySlug}/datasets`)}
          >
            Cancel
          </Button>
        )}
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : mode === "create" ? "Create dataset" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

/** Convenience wrapper for a stored dataset when opening the edit form. */
export function datasetToFormExisting(dataset: {
  id: string;
  name: string;
  description: string | null;
  columns: Parameters<typeof toColumnDrafts>[0];
  rowCount: number;
}): DatasetFormExisting {
  return {
    id: dataset.id,
    name: dataset.name,
    description: dataset.description,
    columns: toColumnDrafts(dataset.columns),
    rowCount: dataset.rowCount,
  };
}
