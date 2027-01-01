"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BookOpenCheck, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  archivePetSittingInstructionOverride,
  describePetsError,
  getPetSittingInstructions,
  putPetSittingInstructionOverride,
} from "@/lib/pets-ui/api";
import type { PetSittingInstructionsResponse } from "@/lib/pets-ui/types";
import {
  ConfirmDialog,
  DialogActions,
  FormAlert,
  PetFormDialog,
  PetSectionCard,
  SectionEmpty,
  SectionError,
  SectionLoading,
} from "./ui";

const KIND_LABELS: Record<string, string> = {
  house_sitting: "House-sitting",
  pet_sitting: "Pet-sitting",
};

interface PetSittingInstructionsProps {
  petId: string;
  canWrite: boolean;
}

export function PetSittingInstructions({ petId, canWrite }: PetSittingInstructionsProps) {
  const [data, setData] = useState<PetSittingInstructionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const requestId = useRef(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [content, setContent] = useState("");
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const result = await getPetSittingInstructions(petId);
        if (requestId.current !== current) return;
        setData(result);
      } catch (caught) {
        if (requestId.current !== current) return;
        setError(describePetsError(caught));
      } finally {
        if (requestId.current === current) setLoading(false);
      }
    }
    void load();
  }, [petId, reloadToken]);

  function openEditor() {
    setContent(data?.override?.content ?? "");
    setFormError("");
    setDialogOpen(true);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const trimmed = content.trim();
    if (!trimmed) {
      setFormError("Add a note for this pet first.");
      return;
    }
    setPending(true);
    try {
      const saved = await putPetSittingInstructionOverride(petId, trimmed);
      setData((current) =>
        current ? { ...current, override: saved } : current,
      );
      setDialogOpen(false);
    } catch (caught) {
      setFormError(describePetsError(caught));
    } finally {
      setPending(false);
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    setDeleteError("");
    try {
      await archivePetSittingInstructionOverride(petId);
      setData((current) =>
        current ? { ...current, override: null } : current,
      );
      setDeleteOpen(false);
    } catch (caught) {
      setDeleteError(describePetsError(caught));
    } finally {
      setDeleting(false);
    }
  }

  const globalInstructions = data?.sittingInstructions ?? [];
  const override = data?.override ?? null;

  return (
    <>
      <PetSectionCard
        title="Pet-specific sitting notes"
        description="Supplementary notes that apply only to this pet. Household-wide house-sitting and pet-sitting instructions live in Sitting instructions."
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              href="/sitting-instructions"
              className={buttonVariants({ variant: "outline", className: "h-8 gap-1.5 px-3" })}
            >
              <BookOpenCheck className="size-3.5" strokeWidth={1.5} aria-hidden />
              Edit household instructions
            </Link>
            {canWrite ? (
              <Button type="button" variant="outline" className="h-8 gap-1.5 px-3" onClick={openEditor}>
                {override ? (
                  <>
                    <Pencil className="size-3.5" strokeWidth={1.5} aria-hidden />
                    Edit pet note
                  </>
                ) : (
                  <>
                    <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                    Add pet note
                  </>
                )}
              </Button>
            ) : null}
          </div>
        }
      >
        {loading ? (
          <SectionLoading rows={2} />
        ) : error ? (
          <SectionError message={error} onRetry={() => setReloadToken((token) => token + 1)} />
        ) : globalInstructions.length === 0 && !override ? (
          <SectionEmpty
            icon={<BookOpenCheck className="size-5" strokeWidth={1.5} aria-hidden />}
            title="No sitting notes for this pet yet"
            description="Create household house-sitting and pet-sitting instructions once in Sitting instructions, then add a short pet-specific note here only when this pet needs something extra."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Link href="/sitting-instructions" className={buttonVariants({ className: "h-9 gap-1.5 px-4" })}>
                  <BookOpenCheck className="size-4" strokeWidth={1.5} aria-hidden />
                  Create sitting instructions
                </Link>
                {canWrite ? (
                  <Button type="button" variant="outline" className="h-9 gap-1.5 px-4" onClick={openEditor}>
                    <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                    Add pet note
                  </Button>
                ) : null}
              </div>
            }
          />
        ) : (
          <div className="space-y-4">
            {globalInstructions.length > 0 ? (
              <div className="space-y-3">
                <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
                  Household instructions that apply to this pet
                </p>
                {globalInstructions.map((instruction) => (
                  <article
                    key={instruction.id}
                    className="rounded-[0.75rem] bg-muted/20 px-4 py-3 ring-1 ring-foreground/10"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{KIND_LABELS[instruction.kind] ?? instruction.kind}</Badge>
                      <h3 className="font-heading text-base font-semibold text-foreground">
                        {instruction.title}
                      </h3>
                      <Badge variant="outline">
                        {instruction.scope === "all_pets" ? "All pets" : "Selected pets"}
                      </Badge>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-foreground">
                      {instruction.content}
                    </p>
                  </article>
                ))}
              </div>
            ) : null}

            {override ? (
              <div className="rounded-[0.75rem] border border-border bg-card px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-heading text-base font-semibold text-foreground">
                      Pet-specific note
                    </h3>
                    {override.needsReview ? (
                      <Badge variant="secondary">Needs review</Badge>
                    ) : null}
                  </div>
                  {canWrite ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="Archive pet-specific sitting note"
                      onClick={() => {
                        setDeleteError("");
                        setDeleteOpen(true);
                      }}
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden />
                    </Button>
                  ) : null}
                </div>
                {override.needsReview ? (
                  <p
                    role="status"
                    className="mt-2 rounded-[0.625rem] bg-accent/50 px-3 py-2 text-sm text-foreground"
                  >
                    This note was moved here from the pet&apos;s older handling notes so nothing was
                    lost. Review it and save to clear this flag.
                  </p>
                ) : null}
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-foreground">
                  {override.content}
                </p>
              </div>
            ) : null}
          </div>
        )}
      </PetSectionCard>

      <PetFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={override ? "Edit pet-specific sitting note" : "Add pet-specific sitting note"}
        description="This note appears alongside the general sitting instructions for this pet only."
      >
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={formError} />
          <div>
            <Label htmlFor="pet-sitting-override">Note for this pet</Label>
            <Textarea
              id="pet-sitting-override"
              value={content}
              rows={6}
              maxLength={20000}
              className="mt-1.5"
              onChange={(event) => setContent(event.target.value)}
            />
          </div>
          <DialogActions
            pending={pending}
            submitLabel="Save pet note"
            onCancel={() => setDialogOpen(false)}
          />
        </form>
      </PetFormDialog>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Archive this pet-specific sitting note?"
        description="The general sitting instructions will still apply to this pet. You can add a new pet-specific note later."
        confirmLabel="Archive note"
        pending={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
}
