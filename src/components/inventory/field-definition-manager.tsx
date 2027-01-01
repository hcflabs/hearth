"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { FIELD_TYPE_OPTIONS, fieldTypeLabel } from "@/lib/inventory";

export interface FieldDefinitionRow {
  id: string;
  key: string;
  label: string;
  type: string;
  options: string[] | null;
  required: boolean;
  sortOrder: number;
  scope: string | null;
  defaultValue?: unknown;
  validationRules?: {
    min?: number;
    max?: number;
    integer?: boolean;
    minLength?: number;
    maxLength?: number;
    pattern?: string;
    patternMessage?: string;
  } | null;
}

interface FieldDefinitionManagerProps {
  propertyId: string;
  definitions: FieldDefinitionRow[];
  canManage: boolean;
}

interface ApiErrorBody {
  error?: { message?: string };
}

interface FormState {
  label: string;
  key: string;
  type: string;
  options: string;
  required: boolean;
  scope: string;
  defaultValue: string;
  min: string;
  max: string;
  integer: boolean;
  minLength: string;
  maxLength: string;
  pattern: string;
  patternMessage: string;
}

const EMPTY_FORM: FormState = {
  label: "",
  key: "",
  type: "text",
  options: "",
  required: false,
  scope: "",
  defaultValue: "",
  min: "",
  max: "",
  integer: false,
  minLength: "",
  maxLength: "",
  pattern: "",
  patternMessage: "",
};

function ruleNumber(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function FieldDefinitionManager({
  propertyId,
  definitions,
  canManage,
}: FieldDefinitionManagerProps) {
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<FieldDefinitionRow | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<FieldDefinitionRow | null>(null);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function openEdit(row: FieldDefinitionRow) {
    setEditing(row);
    setForm({
      label: row.label,
      key: row.key,
      type: row.type,
      options: (row.options ?? []).join(", "),
      required: row.required,
      scope: row.scope ?? "",
      defaultValue:
        row.defaultValue === null || row.defaultValue === undefined ? "" : String(row.defaultValue),
      min: row.validationRules?.min !== undefined ? String(row.validationRules.min) : "",
      max: row.validationRules?.max !== undefined ? String(row.validationRules.max) : "",
      integer: Boolean(row.validationRules?.integer),
      minLength:
        row.validationRules?.minLength !== undefined ? String(row.validationRules.minLength) : "",
      maxLength:
        row.validationRules?.maxLength !== undefined ? String(row.validationRules.maxLength) : "",
      pattern: row.validationRules?.pattern ?? "",
      patternMessage: row.validationRules?.patternMessage ?? "",
    });
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  async function submitForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    try {
      const isSelect = form.type === "select";
      const parsedOptions = form.options
        .split(",")
        .map((option) => option.trim())
        .filter((option) => option.length > 0);

      let defaultValue: unknown = null;
      const rawDefault = form.defaultValue.trim();
      if (rawDefault !== "") {
        if (form.type === "number") {
          const numeric = Number(rawDefault);
          if (!Number.isFinite(numeric)) {
            setError("The default value should be a number.");
            return;
          }
          defaultValue = numeric;
        } else if (form.type === "boolean") {
          if (rawDefault !== "true" && rawDefault !== "false") {
            setError("Choose yes or no for the default value.");
            return;
          }
          defaultValue = rawDefault === "true";
        } else {
          defaultValue = rawDefault;
        }
      }

      const validationRules: Record<string, unknown> = {};
      if (form.type === "number") {
        const min = ruleNumber(form.min);
        const max = ruleNumber(form.max);
        if (form.min.trim() !== "" && min === undefined) {
          setError("The minimum should be a number.");
          return;
        }
        if (form.max.trim() !== "" && max === undefined) {
          setError("The maximum should be a number.");
          return;
        }
        if (min !== undefined) validationRules.min = min;
        if (max !== undefined) validationRules.max = max;
        if (form.integer) validationRules.integer = true;
      }
      if (form.type === "text") {
        const minLength = ruleNumber(form.minLength);
        const maxLength = ruleNumber(form.maxLength);
        if (form.minLength.trim() !== "" && (!Number.isInteger(minLength) || (minLength ?? 0) < 0)) {
          setError("The minimum length should be a whole number.");
          return;
        }
        if (form.maxLength.trim() !== "" && (!Number.isInteger(maxLength) || (maxLength ?? 0) < 1)) {
          setError("The maximum length should be a whole number of at least 1.");
          return;
        }
        if (minLength !== undefined) validationRules.minLength = minLength;
        if (maxLength !== undefined) validationRules.maxLength = maxLength;
        if (form.pattern.trim() !== "") validationRules.pattern = form.pattern.trim();
        if (form.patternMessage.trim() !== "") {
          validationRules.patternMessage = form.patternMessage.trim();
        }
      }

      const payload = {
        label: form.label.trim(),
        key: form.key.trim().toLowerCase(),
        type: form.type,
        options: isSelect ? parsedOptions : null,
        required: form.required,
        scope: form.scope.trim() ? form.scope.trim().toLowerCase() : null,
        defaultValue,
        validationRules: Object.keys(validationRules).length > 0 ? validationRules : null,
      };
      const response = await fetch(
        editing
          ? `/api/v1/properties/${propertyId}/field-definitions/${editing.id}`
          : `/api/v1/properties/${propertyId}/field-definitions`,
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      setFormOpen(false);
      setNotice(editing ? "Field updated" : "Field added");
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function confirmArchive() {
    if (!archiveTarget) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/v1/properties/${propertyId}/field-definitions/${archiveTarget.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That didn't remove it. Try again.");
        return;
      }
      setArchiveTarget(null);
      setNotice("Field removed");
      router.refresh();
    } catch {
      setError("That didn't remove it. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          Extra details that matter for this property — like voltage for tools or
          calibration dates for instruments. Every item can store a value for each
          field you add here.
        </p>
        {canManage ? (
          <Button type="button" size="sm" className="h-9 gap-1.5 px-3" onClick={openCreate}>
            <Plus className="size-4" aria-hidden />
            Add field
          </Button>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success"
        >
          {notice}
        </p>
      ) : null}

      {definitions.length === 0 ? (
        <div className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <h3 className="font-heading text-lg font-semibold text-foreground">
            No custom fields yet
          </h3>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
            Add a field when there&apos;s something specific you want to remember
            about certain items at this property.
          </p>
          {canManage ? (
            <Button type="button" className="mt-5 h-9 gap-1.5 px-4" onClick={openCreate}>
              <Plus className="size-4" aria-hidden />
              Add first field
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-11 px-4">Field</TableHead>
                <TableHead className="h-11 px-4">Type</TableHead>
                <TableHead className="h-11 px-4">Applies to</TableHead>
                <TableHead className="h-11 px-4">Needed</TableHead>
                {canManage ? <TableHead className="h-11 px-4 text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {definitions.map((definition) => (
                <TableRow key={definition.id} className="[&>td]:py-3">
                  <TableCell className="px-4">
                    <div className="font-medium text-foreground">{definition.label}</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {definition.key}
                    </div>
                  </TableCell>
                  <TableCell className="px-4">
                    <Badge variant="secondary">{fieldTypeLabel(definition.type)}</Badge>
                    {definition.type === "select" && definition.options?.length ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        {definition.options.join(" · ")}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="px-4 text-sm text-muted-foreground">
                    {definition.scope ? definition.scope : "All item types"}
                  </TableCell>
                  <TableCell className="px-4 text-sm text-muted-foreground">
                    {definition.required ? "Required" : "Optional"}
                  </TableCell>
                  {canManage ? (
                    <TableCell className="px-4 text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 gap-1.5 px-2.5 text-muted-foreground hover:text-foreground"
                          onClick={() => openEdit(definition)}
                        >
                          <Pencil className="size-3.5" aria-hidden />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 gap-1.5 px-2.5 text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setError("");
                            setNotice("");
                            setArchiveTarget(definition);
                          }}
                        >
                          <Archive className="size-3.5" aria-hidden />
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

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!open) setFormOpen(false);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit field" : "Add a custom field"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Change how this field is labelled, scoped, or validated."
                : "Give the field a plain label and a short key for exports and API use."}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submitForm}>
            <div className="space-y-1.5">
              <Label htmlFor="field-label">Label</Label>
              <Input
                id="field-label"
                value={form.label}
                maxLength={120}
                placeholder="Voltage"
                onChange={(event) => setForm({ ...form, label: event.target.value })}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="field-key">Key</Label>
              <Input
                id="field-key"
                value={form.key}
                maxLength={64}
                placeholder="voltage"
                onChange={(event) => setForm({ ...form, key: event.target.value })}
                required
              />
              <p className="text-xs text-muted-foreground">
                Lowercase letters, numbers, and underscores, starting with a letter.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="field-type">Type</Label>
              <Select
                items={FIELD_TYPE_OPTIONS.map((option) => ({
                  value: option.value,
                  label: option.label,
                }))}
                value={form.type}
                onValueChange={(value) => {
                  if (typeof value === "string") setForm({ ...form, type: value });
                }}
              >
                <SelectTrigger id="field-type" className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FIELD_TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {form.type === "select" ? (
              <div className="space-y-1.5">
                <Label htmlFor="field-options">Choices</Label>
                <Textarea
                  id="field-options"
                  value={form.options}
                  rows={2}
                  placeholder="mains, battery, cordless"
                  onChange={(event) => setForm({ ...form, options: event.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  Separate choices with commas.
                </p>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="field-scope">Applies to</Label>
              <Input
                id="field-scope"
                value={form.scope}
                maxLength={64}
                placeholder="All item types (or a template key like car)"
                onChange={(event) => setForm({ ...form, scope: event.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Leave blank to apply to every item type, or enter a template key to scope it.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="field-default">Default value</Label>
              {form.type === "boolean" ? (
                <Select
                  items={[
                    { value: "none", label: "No default" },
                    { value: "true", label: "Yes" },
                    { value: "false", label: "No" },
                  ]}
                  value={form.defaultValue === "" ? "none" : form.defaultValue}
                  onValueChange={(value) => {
                    if (typeof value === "string") {
                      setForm({ ...form, defaultValue: value === "none" ? "" : value });
                    }
                  }}
                >
                  <SelectTrigger id="field-default" className="h-9 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No default</SelectItem>
                    <SelectItem value="true">Yes</SelectItem>
                    <SelectItem value="false">No</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id="field-default"
                  value={form.defaultValue}
                  placeholder="Optional — used when an item leaves this blank"
                  onChange={(event) => setForm({ ...form, defaultValue: event.target.value })}
                />
              )}
            </div>
            {form.type === "number" ? (
              <div className="space-y-3 rounded-[0.625rem] bg-muted/50 px-3 py-2.5">
                <p className="text-sm font-medium text-foreground">Number rules</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="field-min" className="text-xs">
                      Minimum
                    </Label>
                    <Input
                      id="field-min"
                      inputMode="decimal"
                      value={form.min}
                      placeholder="Any"
                      onChange={(event) => setForm({ ...form, min: event.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="field-max" className="text-xs">
                      Maximum
                    </Label>
                    <Input
                      id="field-max"
                      inputMode="decimal"
                      value={form.max}
                      placeholder="Any"
                      onChange={(event) => setForm({ ...form, max: event.target.value })}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <Label htmlFor="field-integer" className="text-sm">
                    Whole numbers only
                  </Label>
                  <Switch
                    id="field-integer"
                    checked={form.integer}
                    onCheckedChange={(checked) => setForm({ ...form, integer: checked })}
                  />
                </div>
              </div>
            ) : null}
            {form.type === "text" ? (
              <div className="space-y-3 rounded-[0.625rem] bg-muted/50 px-3 py-2.5">
                <p className="text-sm font-medium text-foreground">Text rules</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="field-min-length" className="text-xs">
                      Minimum length
                    </Label>
                    <Input
                      id="field-min-length"
                      inputMode="numeric"
                      value={form.minLength}
                      placeholder="Any"
                      onChange={(event) => setForm({ ...form, minLength: event.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="field-max-length" className="text-xs">
                      Maximum length
                    </Label>
                    <Input
                      id="field-max-length"
                      inputMode="numeric"
                      value={form.maxLength}
                      placeholder="Any"
                      onChange={(event) => setForm({ ...form, maxLength: event.target.value })}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="field-pattern" className="text-xs">
                    Pattern (regular expression)
                  </Label>
                  <Input
                    id="field-pattern"
                    value={form.pattern}
                    placeholder="^[A-Z0-9-]+$"
                    onChange={(event) => setForm({ ...form, pattern: event.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="field-pattern-message" className="text-xs">
                    Pattern message
                  </Label>
                  <Input
                    id="field-pattern-message"
                    value={form.patternMessage}
                    placeholder="Use uppercase letters, digits, or dashes."
                    onChange={(event) =>
                      setForm({ ...form, patternMessage: event.target.value })
                    }
                  />
                </div>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-4 rounded-[0.625rem] bg-muted/50 px-3 py-2.5">
              <div>
                <Label htmlFor="field-required" className="text-sm">
                  Required on matching items
                </Label>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Matching items can&apos;t be saved without a value for this field.
                </p>
              </div>
              <Switch
                id="field-required"
                checked={form.required}
                onCheckedChange={(checked) => setForm({ ...form, required: checked })}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-9 px-3"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="h-9 px-4" disabled={pending}>
                {pending ? "Saving..." : editing ? "Save changes" : "Add field"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {archiveTarget?.label}?</DialogTitle>
            <DialogDescription>
              New items will no longer ask for this field. Existing values already
              saved on items are left alone until those items are next edited.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setArchiveTarget(null)}
            >
              Keep field
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={pending}
              onClick={confirmArchive}
            >
              {pending ? "Removing..." : "Remove field"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
