"use client";

import { useState } from "react";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

export interface CategoryRow {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  sortOrder: number;
  itemCount: number;
}

interface CategoryManagerProps {
  propertyId: string;
  categories: CategoryRow[];
  canManage: boolean;
}

interface ApiErrorBody {
  error?: { message?: string };
}

interface FormState {
  name: string;
  description: string;
  color: string;
}

const EMPTY_FORM: FormState = { name: "", description: "", color: "" };

export function CategoryManager({ propertyId, categories, canManage }: CategoryManagerProps) {
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<CategoryRow | null>(null);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function openEdit(row: CategoryRow) {
    setEditing(row);
    setForm({
      name: row.name,
      description: row.description ?? "",
      color: row.color ?? "",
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
        description: form.description.trim() ? form.description.trim() : null,
        color: form.color.trim() ? form.color.trim() : null,
      };
      const response = await fetch(
        editing
          ? `/api/v1/properties/${propertyId}/categories/${editing.id}`
          : `/api/v1/properties/${propertyId}/categories`,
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
      setNotice(editing ? "Category updated" : "Category added");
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
        `/api/v1/properties/${propertyId}/categories/${archiveTarget.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That didn't remove it. Try again.");
        return;
      }
      setArchiveTarget(null);
      setNotice("Category removed");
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
          A simple set of buckets for everything at this property. The starting
          categories are already here — rename, recolour, or add your own.
        </p>
        {canManage ? (
          <Button type="button" size="sm" className="h-9 gap-1.5 px-3" onClick={openCreate}>
            <Plus className="size-4" aria-hidden />
            Add category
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

      {categories.length === 0 ? (
        <div className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <h3 className="font-heading text-lg font-semibold text-foreground">
            No categories yet
          </h3>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
            Add a bucket like &ldquo;Tools&rdquo; or &ldquo;Keepsakes&rdquo; to group
            similar things together.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[1rem] ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-11 px-4">Category</TableHead>
                <TableHead className="h-11 px-4">Details</TableHead>
                <TableHead className="h-11 px-4">Items</TableHead>
                {canManage ? <TableHead className="h-11 px-4 text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.map((category) => (
                <TableRow key={category.id} className="[&>td]:py-3">
                  <TableCell className="px-4">
                    <div className="flex items-center gap-2">
                      <span
                        className="size-3 shrink-0 rounded-full ring-1 ring-foreground/10"
                        style={{ backgroundColor: category.color ?? "var(--muted)" }}
                        aria-hidden
                      />
                      <span className="font-medium capitalize text-foreground">
                        {category.name}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="max-w-[26rem] px-4 text-sm text-muted-foreground">
                    {category.description || "—"}
                  </TableCell>
                  <TableCell className="px-4 text-sm tabular-nums text-muted-foreground">
                    {category.itemCount}
                  </TableCell>
                  {canManage ? (
                    <TableCell className="px-4 text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 gap-1.5 px-2.5 text-muted-foreground hover:text-foreground"
                          onClick={() => openEdit(category)}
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
                            setArchiveTarget(category);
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
            <DialogTitle>{editing ? "Edit category" : "Add a category"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Update how this category is named or described."
                : "Give the category a short, clear name your household recognises."}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submitForm}>
            <div className="space-y-1.5">
              <Label htmlFor="category-name">Name</Label>
              <Input
                id="category-name"
                value={form.name}
                maxLength={80}
                placeholder="Outdoor gear"
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="category-description">Description</Label>
              <Textarea
                id="category-description"
                value={form.description}
                rows={3}
                placeholder="Optional — what belongs here?"
                onChange={(event) => setForm({ ...form, description: event.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="category-color">Colour</Label>
              <Input
                id="category-color"
                value={form.color}
                maxLength={7}
                placeholder="#B45F3B"
                onChange={(event) => setForm({ ...form, color: event.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Optional six-digit hex colour, like #B45F3B.
              </p>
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
                {pending ? "Saving..." : editing ? "Save changes" : "Add category"}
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
              Items in this category stay in your inventory — they just become
              uncategorised. You can add the category back later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setArchiveTarget(null)}
            >
              Keep category
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={pending}
              onClick={confirmArchive}
            >
              {pending ? "Removing..." : "Remove category"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
