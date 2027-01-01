"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpenCheck, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/empty-state";
import {
  archiveSittingInstruction,
  createSittingInstruction,
  describePetsError,
  fetchSittingInstructionsPdf,
  listPets,
  listSittingInstructions,
  updateSittingInstruction,
} from "@/lib/pets-ui/api";
import type {
  PetSummary,
  SittingInstruction,
  SittingInstructionKind,
  SittingInstructionScope,
} from "@/lib/pets-ui/types";
import {
  parseIssues,
  sittingInstructionFormSchema,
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
import {
  ExportSittingInstructionsButton,
  exportSittingInstructionsState,
} from "./sitting-instructions-export-button";

const KIND_OPTIONS: Array<{ value: SittingInstructionKind; label: string }> = [
  { value: "house_sitting", label: "House-sitting" },
  { value: "pet_sitting", label: "Pet-sitting" },
];

const SCOPE_OPTIONS: Array<{ value: SittingInstructionScope; label: string }> = [
  { value: "all_pets", label: "All pets" },
  { value: "selected_pets", label: "Selected pets" },
];

interface FormState {
  kind: SittingInstructionKind;
  title: string;
  content: string;
  scope: SittingInstructionScope;
  petIds: string[];
}

function initialForm(instruction?: SittingInstruction | null): FormState {
  return {
    kind: instruction?.kind ?? "house_sitting",
    title: instruction?.title ?? "",
    content: instruction?.content ?? "",
    scope: instruction?.scope ?? "all_pets",
    petIds: instruction?.petIds ?? [],
  };
}

export function SittingInstructionsManager() {
  const [instructions, setInstructions] = useState<SittingInstruction[]>([]);
  const [pets, setPets] = useState<PetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const requestId = useRef(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<SittingInstruction | null>(null);
  const [form, setForm] = useState<FormState>(() => initialForm());
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});

  const [deleteTarget, setDeleteTarget] = useState<SittingInstruction | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const [instructionResult, petResult] = await Promise.all([
          listSittingInstructions({ limit: 100 }),
          listPets({ limit: 200, sort: "name" }),
        ]);
        if (requestId.current !== current) return;
        setInstructions(instructionResult.sittingInstructions);
        setPets(petResult.pets);
      } catch (caught) {
        if (requestId.current !== current) return;
        setError(describePetsError(caught));
      } finally {
        if (requestId.current === current) setLoading(false);
      }
    }
    void load();
  }, [reloadToken]);

  function openCreate(kind: SittingInstructionKind = "house_sitting") {
    setEditing(null);
    setForm({ ...initialForm(), kind });
    setIssues({});
    setFormError("");
    setDialogOpen(true);
  }

  function openEdit(instruction: SittingInstruction) {
    setEditing(instruction);
    setForm(initialForm(instruction));
    setIssues({});
    setFormError("");
    setDialogOpen(true);
  }

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setIssues((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function togglePet(petId: string, selected: boolean) {
    setForm((current) => {
      const next = new Set(current.petIds);
      if (selected) next.add(petId);
      else next.delete(petId);
      return { ...current, petIds: [...next] };
    });
    setIssues((current) => {
      if (!("petIds" in current)) return current;
      const next = { ...current };
      delete next.petIds;
      return next;
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setIssues({});
    const payload = {
      kind: form.kind,
      title: form.title.trim(),
      content: form.content.trim(),
      scope: form.scope,
      petIds: form.scope === "selected_pets" ? form.petIds : [],
    };
    const parsed = parseIssues(sittingInstructionFormSchema, payload);
    if (!parsed.data) {
      setIssues(parsed.issues);
      setFormError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      if (editing) {
        await updateSittingInstruction(editing.id, parsed.data);
      } else {
        await createSittingInstruction(parsed.data);
      }
      setDialogOpen(false);
      setReloadToken((token) => token + 1);
    } catch (caught) {
      setFormError(describePetsError(caught));
    } finally {
      setPending(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await archiveSittingInstruction(deleteTarget.id);
      setDeleteTarget(null);
      setReloadToken((token) => token + 1);
    } catch (caught) {
      setDeleteError(describePetsError(caught));
    } finally {
      setDeleting(false);
    }
  }

  const exportState = exportSittingInstructionsState({
    loading,
    error: Boolean(error),
    count: instructions.length,
  });

  async function handleExport() {
    if (exportState.disabled || exporting) return;
    setExporting(true);
    setExportError("");
    try {
      const { blob, filename } = await fetchSittingInstructionsPdf();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setExportError(describePetsError(caught));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Pets"
        title="Sitting instructions"
        description="Write house-sitting and pet-sitting instructions once for everyone in the household, or scope them to a chosen subset of pets."
        action={
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <ExportSittingInstructionsButton
                disabled={exportState.disabled}
                disabledReason={exportState.reason}
                exporting={exporting}
                onExport={() => void handleExport()}
              />
              <Button type="button" size="lg" className="gap-1.5" onClick={() => openCreate()}>
                <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                New instructions
              </Button>
            </div>
            {exportError ? (
              <p role="alert" className="text-xs text-destructive">
                {exportError}
              </p>
            ) : null}
          </div>
        }
      />

      <div className="mt-8 space-y-5">
        {loading ? (
          <SectionLoading rows={3} />
        ) : error ? (
          <SectionError message={error} onRetry={() => setReloadToken((token) => token + 1)} />
        ) : instructions.length === 0 ? (
          <SectionEmpty
            icon={<BookOpenCheck className="size-5" strokeWidth={1.5} aria-hidden />}
            title="No sitting instructions yet"
            description="Create general house-sitting and pet-sitting instructions once. They apply to all pets by default, or to whichever pets you choose."
            action={
              <Button type="button" className="h-9 gap-1.5 px-4" onClick={() => openCreate()}>
                <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                Create instructions
              </Button>
            }
          />
        ) : (
          KIND_OPTIONS.map((kind) => {
            const items = instructions.filter((instruction) => instruction.kind === kind.value);
            return (
              <PetSectionCard
                key={kind.value}
                title={`${kind.label} instructions`}
                description={
                  kind.value === "house_sitting"
                    ? "What a sitter needs to know about your home while you're away."
                    : "How a sitter should care for your pets while you're away."
                }
                action={
                  <Button
                    type="button"
                    variant="outline"
                    className="h-8 gap-1.5 px-3"
                    onClick={() => openCreate(kind.value)}
                  >
                    <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                    Add {kind.label.toLowerCase()}
                  </Button>
                }
              >
                {items.length === 0 ? (
                  <p className="text-sm leading-6 text-muted-foreground">
                    No {kind.label.toLowerCase()} instructions yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {items.map((instruction) => (
                      <article
                        key={instruction.id}
                        className="rounded-[0.75rem] bg-muted/20 px-4 py-3 ring-1 ring-foreground/10"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-heading text-base font-semibold text-foreground">
                                {instruction.title}
                              </h3>
                              <Badge variant="outline">
                                {instruction.scope === "all_pets" ? "All pets" : "Selected pets"}
                              </Badge>
                            </div>
                            {instruction.scope === "selected_pets" && instruction.petIds.length > 0 ? (
                              <p className="mt-1 text-xs text-muted-foreground">
                                Applies to:{" "}
                                {instruction.petIds
                                  .map((petId) => pets.find((pet) => pet.id === petId)?.name ?? "Unknown pet")
                                  .join(", ")}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              className="h-8 gap-1.5 px-3"
                              onClick={() => openEdit(instruction)}
                            >
                              <Pencil className="size-3.5" strokeWidth={1.5} aria-hidden />
                              Edit
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              aria-label={`Archive ${instruction.title}`}
                              onClick={() => {
                                setDeleteError("");
                                setDeleteTarget(instruction);
                              }}
                            >
                              <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden />
                            </Button>
                          </div>
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-foreground">
                          {instruction.content}
                        </p>
                      </article>
                    ))}
                  </div>
                )}
              </PetSectionCard>
            );
          })
        )}
      </div>

      <PetFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={editing ? "Edit sitting instructions" : "New sitting instructions"}
        description="Choose whether these instructions cover the house, the pets, or both as separate documents. No pet needs to be selected unless you scope the document to specific pets."
      >
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="sitting-kind">Instruction type</Label>
              <Select
                items={KIND_OPTIONS}
                value={form.kind}
                onValueChange={(value) => {
                  if (typeof value === "string") {
                    updateField("kind", value as SittingInstructionKind);
                  }
                }}
              >
                <SelectTrigger id="sitting-kind" className="mt-1.5 h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KIND_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="sitting-scope">Applies to</Label>
              <Select
                items={SCOPE_OPTIONS}
                value={form.scope}
                onValueChange={(value) => {
                  if (typeof value === "string") {
                    updateField("scope", value as SittingInstructionScope);
                  }
                }}
              >
                <SelectTrigger id="sitting-scope" className="mt-1.5 h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SCOPE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="sitting-title">Title</Label>
              <Input
                id="sitting-title"
                value={form.title}
                maxLength={120}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.title?.[0])}
                onChange={(event) => updateField("title", event.target.value)}
              />
              <FieldError message={issues.title?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="sitting-content">Instructions</Label>
              <Textarea
                id="sitting-content"
                value={form.content}
                rows={10}
                maxLength={20000}
                className="mt-1.5"
                aria-invalid={Boolean(issues.content?.[0])}
                onChange={(event) => updateField("content", event.target.value)}
              />
              <FieldError message={issues.content?.[0]} />
            </div>
          </div>

          {form.scope === "selected_pets" ? (
            <fieldset className="rounded-[0.75rem] bg-muted/20 p-3 ring-1 ring-foreground/10">
              <legend className="px-1 text-sm font-medium text-foreground">Choose pets</legend>
              {pets.length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">No pets available yet.</p>
              ) : (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {pets.map((pet) => (
                    <label
                      key={pet.id}
                      className="flex items-center gap-2 rounded-[0.5rem] px-2 py-1.5 text-sm text-foreground"
                    >
                      <Checkbox
                        checked={form.petIds.includes(pet.id)}
                        onCheckedChange={(checked) => togglePet(pet.id, Boolean(checked))}
                      />
                      {pet.name}
                    </label>
                  ))}
                </div>
              )}
              <FieldError message={issues.petIds?.[0]} />
            </fieldset>
          ) : null}

          <DialogActions
            pending={pending}
            submitLabel={editing ? "Save instructions" : "Create instructions"}
            onCancel={() => setDialogOpen(false)}
          />
        </form>
      </PetFormDialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={deleteTarget ? `Archive “${deleteTarget.title}”?` : "Archive instructions?"}
        description="Archived instructions are removed from the sitter handoff and pet views. You can create new instructions at any time."
        confirmLabel="Archive instructions"
        pending={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
