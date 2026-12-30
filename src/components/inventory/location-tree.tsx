"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Pencil, Plus } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { LOCATION_KIND_OPTIONS, locationKindLabel } from "@/lib/inventory";

export interface LocationRow {
  id: string;
  parentId: string | null;
  name: string;
  kind: string;
  notes: string | null;
  sortOrder: number;
  itemCount: number;
}

interface LocationTreeProps {
  propertyId: string;
  locations: LocationRow[];
  canManage: boolean;
}

interface ApiErrorBody {
  error?: { message?: string; issues?: Record<string, string[]> };
}

interface FormState {
  name: string;
  kind: string;
  parentId: string;
  notes: string;
}

const EMPTY_FORM: FormState = { name: "", kind: "room", parentId: "none", notes: "" };

function buildFlatTree(rows: LocationRow[]): { row: LocationRow; depth: number }[] {
  const ids = new Set(rows.map((row) => row.id));
  const children = new Map<string | null, LocationRow[]>();
  for (const row of rows) {
    const parentKey = row.parentId && ids.has(row.parentId) ? row.parentId : null;
    const bucket = children.get(parentKey) ?? [];
    bucket.push(row);
    children.set(parentKey, bucket);
  }
  for (const bucket of children.values()) {
    bucket.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  const ordered: { row: LocationRow; depth: number }[] = [];
  const visited = new Set<string>();
  function walk(parentId: string | null, depth: number) {
    for (const row of children.get(parentId) ?? []) {
      if (visited.has(row.id)) continue;
      visited.add(row.id);
      ordered.push({ row, depth });
      walk(row.id, depth + 1);
    }
  }
  walk(null, 0);
  return ordered;
}

export function LocationTree({ propertyId, locations, canManage }: LocationTreeProps) {
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<LocationRow | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<LocationRow | null>(null);

  const ordered = useMemo(() => buildFlatTree(locations), [locations]);

  const parentItems = useMemo(
    () => [
      { value: "none", label: "No parent (top level)" },
      ...locations
        .filter((location) => location.id !== editing?.id)
        .map((location) => ({ value: location.id, label: location.name })),
    ],
    [locations, editing],
  );

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function openEdit(row: LocationRow) {
    setEditing(row);
    setForm({
      name: row.name,
      kind: row.kind,
      parentId: row.parentId ?? "none",
      notes: row.notes ?? "",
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
      const payload = {
        name: form.name.trim(),
        kind: form.kind,
        parentId: form.parentId === "none" ? null : form.parentId,
        notes: form.notes.trim() ? form.notes.trim() : null,
      };
      const response = await fetch(
        editing
          ? `/api/v1/properties/${propertyId}/locations/${editing.id}`
          : `/api/v1/properties/${propertyId}/locations`,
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
      setNotice(editing ? "Location updated" : "Location added");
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
        `/api/v1/properties/${propertyId}/locations/${archiveTarget.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That didn't remove it. Try again.");
        return;
      }
      setArchiveTarget(null);
      setNotice("Location removed");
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
          Buildings, rooms, and containers where things live. Nest a location inside
          another to keep the map easy to read.
        </p>
        {canManage ? (
          <Button type="button" size="sm" className="h-9 gap-1.5 px-3" onClick={openCreate}>
            <Plus className="size-4" aria-hidden />
            Add location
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

      {ordered.length === 0 ? (
        <div className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <h3 className="font-heading text-lg font-semibold text-foreground">
            No locations yet
          </h3>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
            Start with the place itself — like a house or a garage — then tuck rooms
            and shelves inside it.
          </p>
          {canManage ? (
            <Button type="button" className="mt-5 h-9 gap-1.5 px-4" onClick={openCreate}>
              <Plus className="size-4" aria-hidden />
              Add first location
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
          <ul className="divide-y divide-border/70">
            {ordered.map(({ row, depth }) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-3 bg-card px-4 py-3 transition-colors hover:bg-muted/40"
                style={{ paddingLeft: `${1 + depth * 1.5}rem` }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {depth > 0 ? (
                    <span
                      aria-hidden
                      className="inline-block h-4 w-2 shrink-0 rounded-bl border-b border-l border-border"
                    />
                  ) : null}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium text-foreground">{row.name}</span>
                      <Badge variant="secondary">{locationKindLabel(row.kind)}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {row.itemCount === 1 ? "1 item" : `${row.itemCount} items`}
                      </span>
                    </div>
                    {row.notes ? (
                      <p className="mt-1 truncate text-xs text-muted-foreground">{row.notes}</p>
                    ) : null}
                  </div>
                </div>
                {canManage ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1.5 px-2.5 text-muted-foreground hover:text-foreground"
                      onClick={() => openEdit(row)}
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
                        setArchiveTarget(row);
                      }}
                    >
                      <Archive className="size-3.5" aria-hidden />
                      Remove
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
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
            <DialogTitle>{editing ? "Edit location" : "Add a location"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Rename this place, change what kind of space it is, or move it under another location."
                : "Name the space the way your household would say it out loud."}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submitForm}>
            <div className="space-y-1.5">
              <Label htmlFor="location-name">Name</Label>
              <Input
                id="location-name"
                value={form.name}
                maxLength={120}
                placeholder="Garage"
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                required
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="location-kind">Type</Label>
                <Select
                  items={LOCATION_KIND_OPTIONS.map((option) => ({
                    value: option.value,
                    label: option.label,
                  }))}
                  value={form.kind}
                  onValueChange={(value) => {
                    if (typeof value === "string") setForm({ ...form, kind: value });
                  }}
                >
                  <SelectTrigger id="location-kind" className="h-9 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LOCATION_KIND_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="location-parent">Inside</Label>
                <Select
                  items={parentItems}
                  value={form.parentId}
                  onValueChange={(value) => {
                    if (typeof value === "string") setForm({ ...form, parentId: value });
                  }}
                >
                  <SelectTrigger id="location-parent" className="h-9 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {parentItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="location-notes">Notes</Label>
              <Textarea
                id="location-notes"
                value={form.notes}
                rows={3}
                placeholder="Optional — anything worth remembering about this spot."
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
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
                {pending ? "Saving..." : editing ? "Save changes" : "Add location"}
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
            <DialogTitle>Remove {archiveTarget?.name}?</DialogTitle>
            <DialogDescription>
              Items in this location stay in your inventory — they just won&apos;t have
              a location until you set one again. Any nested locations move up a level.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setArchiveTarget(null)}
            >
              Keep location
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={pending}
              onClick={confirmArchive}
            >
              {pending ? "Removing..." : "Remove location"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
