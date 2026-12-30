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
}

const EMPTY_FORM: FormState = {
  label: "",
  key: "",
  type: "text",
  options: "",
  required: false,
};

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
      const payload = {
        label: form.label.trim(),
        key: form.key.trim().toLowerCase(),
        type: form.type,
        options: isSelect ? parsedOptions : null,
        required: form.required,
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
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit field" : "Add a custom field"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Change how this field is labelled or validated."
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
            <div className="flex items-center justify-between gap-4 rounded-[0.625rem] bg-muted/50 px-3 py-2.5">
              <div>
                <Label htmlFor="field-required" className="text-sm">
                  Required on every item
                </Label>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Items can&apos;t be saved without a value for this field.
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
