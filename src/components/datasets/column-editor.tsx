"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  DATASET_COLUMN_TYPE_OPTIONS,
  columnIssuesFromApi,
  datasetColumnTypeLabel,
  type DatasetColumnType,
} from "@/lib/datasets";
import type { DatasetColumn } from "@/server/db/schema/datasets";

export interface ColumnDraft {
  key: string;
  label: string;
  type: DatasetColumnType;
  required: boolean;
  options: string;
}

export const EMPTY_COLUMN_DRAFT: ColumnDraft = {
  key: "",
  label: "",
  type: "text",
  required: false,
  options: "",
};

const COLUMN_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

export function toColumnDrafts(columns: DatasetColumn[]): ColumnDraft[] {
  return columns.map((column) => ({
    key: column.key,
    label: column.label,
    type: column.type,
    required: column.required === true,
    options: (column.options ?? []).join(", "),
  }));
}

export function fromColumnDrafts(drafts: ColumnDraft[]): DatasetColumn[] {
  return drafts.map((draft) => {
    const column: DatasetColumn = {
      key: draft.key.trim(),
      label: draft.label.trim(),
      type: draft.type,
    };
    if (draft.required) column.required = true;
    if (draft.type === "select") {
      const seen = new Set<string>();
      const options: string[] = [];
      for (const raw of draft.options.split(",")) {
        const option = raw.trim();
        if (option && !seen.has(option)) {
          seen.add(option);
          options.push(option);
        }
      }
      column.options = options;
    }
    return column;
  });
}

export interface DraftValidation {
  byIndex: Record<number, Record<string, string>>;
  general: string[];
}

export function validateColumnDrafts(drafts: ColumnDraft[]): DraftValidation {
  const byIndex: Record<number, Record<string, string>> = {};
  const general: string[] = [];
  if (drafts.length === 0) {
    general.push("Add at least one column.");
    return { byIndex, general };
  }

  const seen = new Set<string>();
  drafts.forEach((draft, index) => {
    const issues: Record<string, string> = {};
    const key = draft.key.trim();
    const label = draft.label.trim();

    if (!key) {
      issues.key = "Every column needs a key.";
    } else if (!COLUMN_KEY_PATTERN.test(key)) {
      issues.key = "Use letters, numbers, and underscores, starting with a letter.";
    } else if (seen.has(key)) {
      issues.key = "Column keys need to be unique.";
    }
    if (key) seen.add(key);

    if (!label) issues.label = "Every column needs a label.";

    if (draft.type === "select") {
      const options = draft.options
        .split(",")
        .map((option) => option.trim())
        .filter(Boolean);
      if (options.length === 0) issues.options = "Add at least one option.";
    }

    if (Object.keys(issues).length > 0) byIndex[index] = issues;
  });

  return { byIndex, general };
}

function firstValidationMessage(validation: DraftValidation): string {
  if (validation.general[0]) return validation.general[0];
  for (const issues of Object.values(validation.byIndex)) {
    const message = Object.values(issues)[0];
    if (message) return message;
  }
  return "";
}

interface ColumnListEditorProps {
  columns: ColumnDraft[];
  onChange: (columns: ColumnDraft[]) => void;
  /** Keys that already exist in a dataset with rows; their key and type stay fixed. */
  lockedKeys?: string[];
  errors?: Record<number, Record<string, string>>;
}

/** Controlled column rows editor, shared by dataset creation and the column sheet. */
export function ColumnListEditor({
  columns,
  onChange,
  lockedKeys = [],
  errors = {},
}: ColumnListEditorProps) {
  const lockedSet = new Set(lockedKeys);

  function update(index: number, patch: Partial<ColumnDraft>) {
    onChange(columns.map((column, i) => (i === index ? { ...column, ...patch } : column)));
  }

  function addColumn() {
    onChange([...columns, { ...EMPTY_COLUMN_DRAFT }]);
  }

  function removeColumn(index: number) {
    onChange(columns.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-3">
      {columns.map((draft, index) => {
        const locked = lockedSet.has(draft.key);
        const rowErrors = errors[index] ?? {};
        return (
          <div
            key={`column-${index}`}
            className="rounded-[0.75rem] bg-muted/35 p-3 ring-1 ring-foreground/5"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Column {index + 1}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove column ${index + 1}`}
                title={locked ? "Columns can't be removed once rows exist." : "Remove column"}
                disabled={locked}
                onClick={() => removeColumn(index)}
              >
                <Trash2 className="size-3.5" aria-hidden />
              </Button>
            </div>

            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor={`column-label-${index}`}>Label</Label>
                <Input
                  id={`column-label-${index}`}
                  value={draft.label}
                  placeholder="Due date"
                  className="mt-1.5 h-9"
                  aria-invalid={Boolean(rowErrors.label)}
                  onChange={(event) => update(index, { label: event.target.value })}
                />
                {rowErrors.label ? (
                  <p className="mt-1 text-xs text-destructive">{rowErrors.label}</p>
                ) : null}
              </div>

              <div>
                <Label htmlFor={`column-key-${index}`}>Key</Label>
                <Input
                  id={`column-key-${index}`}
                  value={draft.key}
                  placeholder="due_date"
                  className="mt-1.5 h-9 font-mono text-sm"
                  disabled={locked}
                  aria-invalid={Boolean(rowErrors.key)}
                  onChange={(event) => update(index, { key: event.target.value })}
                />
                {rowErrors.key ? (
                  <p className="mt-1 text-xs text-destructive">{rowErrors.key}</p>
                ) : locked ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Keys stay fixed once rows exist.
                  </p>
                ) : null}
              </div>

              <div>
                <Label htmlFor={`column-type-${index}`}>Type</Label>
                <Select
                  items={DATASET_COLUMN_TYPE_OPTIONS.map((option) => ({ ...option }))}
                  value={draft.type}
                  disabled={locked}
                  onValueChange={(value) => {
                    if (typeof value === "string") {
                      update(index, { type: value as DatasetColumnType });
                    }
                  }}
                >
                  <SelectTrigger id={`column-type-${index}`} className="mt-1.5 h-9 w-full">
                    <SelectValue>{datasetColumnTypeLabel(draft.type)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {DATASET_COLUMN_TYPE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {locked ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Types stay fixed once rows exist.
                  </p>
                ) : null}
              </div>

              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <Checkbox
                    checked={draft.required}
                    onCheckedChange={(checked) => update(index, { required: checked === true })}
                  />
                  Required
                </label>
              </div>

              {draft.type === "select" ? (
                <div className="sm:col-span-2">
                  <Label htmlFor={`column-options-${index}`}>Options</Label>
                  <Input
                    id={`column-options-${index}`}
                    value={draft.options}
                    placeholder="home, away"
                    className="mt-1.5 h-9"
                    aria-invalid={Boolean(rowErrors.options)}
                    onChange={(event) => update(index, { options: event.target.value })}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Separate options with commas.
                  </p>
                  {rowErrors.options ? (
                    <p className="mt-1 text-xs text-destructive">{rowErrors.options}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        );
      })}

      <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={addColumn}>
        <Plus className="size-3.5" aria-hidden />
        Add column
      </Button>
    </div>
  );
}

interface ColumnEditorSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  datasetId: string;
  columns: DatasetColumn[];
  rowCount: number;
  onSaved?: () => void;
}

/** Slide-over editor for a dataset's columns, enforcing immutable keys/types. */
export function ColumnEditorSheet({
  open,
  onOpenChange,
  datasetId,
  columns,
  rowCount,
  onSaved,
}: ColumnEditorSheetProps) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<ColumnDraft[]>(() => toColumnDrafts(columns));
  const [errors, setErrors] = useState<Record<number, Record<string, string>>>({});
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const lockedKeys = rowCount > 0 ? columns.map((column) => column.key) : [];

  async function submit() {
    setError("");
    const validation = validateColumnDrafts(drafts);
    if (Object.keys(validation.byIndex).length > 0 || validation.general.length > 0) {
      setErrors(validation.byIndex);
      setError(firstValidationMessage(validation));
      return;
    }

    setPending(true);
    try {
      const response = await fetch(`/api/v1/datasets/${datasetId}/columns`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ columns: fromColumnDrafts(drafts) }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string; issues?: Record<string, string[]> };
        };
        const parsed = columnIssuesFromApi(body.error?.issues, drafts.length);
        setErrors(parsed.byIndex);
        setError(
          parsed.general[0] ??
            body.error?.message ??
            "Those column changes didn't save. Check the highlighted fields and try again.",
        );
        return;
      }
      onOpenChange(false);
      onSaved?.();
      router.refresh();
    } catch {
      setError("Those column changes didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Dataset columns</SheetTitle>
          <SheetDescription>
            Shape the fields your rows hold. You can add columns any time;
            {rowCount > 0
              ? " existing keys and types stay fixed so your rows stay consistent."
              : " once rows exist, keys and types stay fixed."}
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

          <ColumnListEditor
            columns={drafts}
            onChange={setDrafts}
            lockedKeys={lockedKeys}
            errors={errors}
          />
        </div>

        <SheetFooter>
          <Button
            type="button"
            variant="outline"
            className="h-9 px-3"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" className="h-9 px-4" disabled={pending} onClick={() => void submit()}>
            {pending ? "Saving..." : "Save columns"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
