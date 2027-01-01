"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpenCheck, FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  archiveHandlingInstructions,
  describePetsError,
  getHandlingInstructions,
  PetsApiError,
  putHandlingInstructions,
} from "@/lib/pets-ui/api";
import type {
  HandlingInstructions,
  HandlingInstructionsWriteInput,
} from "@/lib/pets-ui/types";
import {
  emptyToNull,
  handlingInstructionsSchema,
  parseIssues,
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
import { SitterHandoffDialog } from "./sitter-handoff-dialog";
import { PetSittingInstructions } from "./pet-sitting-instructions";

interface HandlingInstructionsSectionProps {
  petId: string;
  canWrite: boolean;
  onPetChanged: () => void;
}

interface HandlingFormState {
  careNotes: string;
  feedingInstructions: string;
  medicationInstructions: string;
  behaviorWarnings: string;
  sitterContactRules: string;
  ownerContactName: string;
  ownerContactPhone: string;
  ownerContactEmail: string;
  backupContactName: string;
  backupContactPhone: string;
}

function initialState(instructions?: HandlingInstructions | null): HandlingFormState {
  return {
    careNotes: instructions?.careNotes ?? "",
    feedingInstructions: instructions?.feedingInstructions ?? "",
    medicationInstructions: instructions?.medicationInstructions ?? "",
    behaviorWarnings: instructions?.behaviorWarnings ?? "",
    sitterContactRules: instructions?.sitterContactRules ?? "",
    ownerContactName: instructions?.ownerContactName ?? "",
    ownerContactPhone: instructions?.ownerContactPhone ?? "",
    ownerContactEmail: instructions?.ownerContactEmail ?? "",
    backupContactName: instructions?.backupContactName ?? "",
    backupContactPhone: instructions?.backupContactPhone ?? "",
  };
}

function buildPayload(form: HandlingFormState): HandlingInstructionsWriteInput {
  return {
    careNotes: emptyToNull(form.careNotes),
    feedingInstructions: emptyToNull(form.feedingInstructions),
    medicationInstructions: emptyToNull(form.medicationInstructions),
    behaviorWarnings: emptyToNull(form.behaviorWarnings),
    sitterContactRules: emptyToNull(form.sitterContactRules),
    ownerContactName: emptyToNull(form.ownerContactName),
    ownerContactPhone: emptyToNull(form.ownerContactPhone),
    ownerContactEmail: emptyToNull(form.ownerContactEmail)?.toLowerCase() ?? null,
    backupContactName: emptyToNull(form.backupContactName),
    backupContactPhone: emptyToNull(form.backupContactPhone),
  };
}

function DetailRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="rounded-[0.75rem] bg-muted/20 px-4 py-3 ring-1 ring-foreground/10">
      <dt className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">{label}</dt>
      <dd className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-foreground">
        {value ?? <span className="text-muted-foreground">Not provided</span>}
      </dd>
    </div>
  );
}

export function HandlingInstructionsSection({
  petId,
  canWrite,
  onPetChanged,
}: HandlingInstructionsSectionProps) {
  const [instructions, setInstructions] = useState<HandlingInstructions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const requestId = useRef(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<HandlingFormState>(() => initialState());
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const result = await getHandlingInstructions(petId);
        if (requestId.current !== current) return;
        setInstructions(result);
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
    setForm(initialState(instructions));
    setIssues({});
    setFormError("");
    setDialogOpen(true);
  }

  function updateField<K extends keyof HandlingFormState>(key: K, value: HandlingFormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setIssues((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setIssues({});
    const payload = buildPayload(form);
    const parsed = parseIssues(handlingInstructionsSchema, payload);
    if (!parsed.data) {
      setIssues(parsed.issues);
      setFormError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      const saved = await putHandlingInstructions(petId, parsed.data);
      setInstructions(saved);
      setDialogOpen(false);
      onPetChanged();
    } catch (caught) {
      setFormError(describePetsError(caught));
      if (caught instanceof PetsApiError) setIssues(caught.issues);
    } finally {
      setPending(false);
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    setDeleteError("");
    try {
      await archiveHandlingInstructions(petId);
      setInstructions(null);
      setDeleteOpen(false);
      onPetChanged();
    } catch (caught) {
      setDeleteError(describePetsError(caught));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <PetSittingInstructions petId={petId} canWrite={canWrite} />
      <PetSectionCard
        title="Handling instructions"
        description="Feeding, medication, behavior, and contact notes for whoever is caring for this pet."
        action={
        canWrite && instructions ? (
          <div className="flex items-center gap-1.5">
            <Button type="button" variant="outline" className="h-8 gap-1.5 px-3" onClick={openEditor}>
              <Pencil className="size-3.5" strokeWidth={1.5} aria-hidden />
              Edit
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Archive handling instructions"
              onClick={() => {
                setDeleteError("");
                setDeleteOpen(true);
              }}
            >
              <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden />
            </Button>
          </div>
        ) : canWrite ? (
          <Button type="button" className="h-8 gap-1.5 px-3" onClick={openEditor}>
            <Plus className="size-4" strokeWidth={1.5} aria-hidden />
            Add instructions
          </Button>
        ) : null
      }
    >
      {loading ? (
        <SectionLoading rows={2} />
      ) : error ? (
        <SectionError message={error} onRetry={() => setReloadToken((token) => token + 1)} />
      ) : !instructions ? (
        <SectionEmpty
          icon={<BookOpenCheck className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No handling instructions yet"
          description="Write down feeding, medication, behavior, and contact details so a sitter can care for this pet with confidence."
          action={
            canWrite ? (
              <Button type="button" className="h-9 gap-1.5 px-4" onClick={openEditor}>
                <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                Add handling instructions
              </Button>
            ) : undefined
          }
        />
      ) : (
        <dl className="grid gap-3 sm:grid-cols-2">
          <DetailRow label="Care notes" value={instructions.careNotes} />
          <DetailRow label="Feeding instructions" value={instructions.feedingInstructions} />
          <DetailRow label="Medication instructions" value={instructions.medicationInstructions} />
          <DetailRow label="Behavior warnings" value={instructions.behaviorWarnings} />
          <DetailRow label="Sitter contact rules" value={instructions.sitterContactRules} />
          <DetailRow
            label="Owner contact"
            value={[instructions.ownerContactName, instructions.ownerContactPhone, instructions.ownerContactEmail]
              .filter(Boolean)
              .join(" · ") || null}
          />
          <DetailRow
            label="Backup contact"
            value={[instructions.backupContactName, instructions.backupContactPhone]
              .filter(Boolean)
              .join(" · ") || null}
          />
        </dl>
      )}

      <PetFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={instructions ? "Edit handling instructions" : "Add handling instructions"}
        description="Saving replaces all of these fields. Leave a field blank to clear it."
      >
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="handling-care-notes">Care notes</Label>
              <Textarea
                id="handling-care-notes"
                value={form.careNotes}
                rows={3}
                maxLength={5000}
                className="mt-1.5"
                aria-invalid={Boolean(issues.careNotes?.[0])}
                onChange={(event) => updateField("careNotes", event.target.value)}
              />
              <FieldError message={issues.careNotes?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="handling-feeding">Feeding instructions</Label>
              <Textarea
                id="handling-feeding"
                value={form.feedingInstructions}
                rows={3}
                maxLength={5000}
                className="mt-1.5"
                aria-invalid={Boolean(issues.feedingInstructions?.[0])}
                onChange={(event) => updateField("feedingInstructions", event.target.value)}
              />
              <FieldError message={issues.feedingInstructions?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="handling-medication">Medication instructions</Label>
              <Textarea
                id="handling-medication"
                value={form.medicationInstructions}
                rows={3}
                maxLength={5000}
                className="mt-1.5"
                aria-invalid={Boolean(issues.medicationInstructions?.[0])}
                onChange={(event) => updateField("medicationInstructions", event.target.value)}
              />
              <FieldError message={issues.medicationInstructions?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="handling-behavior">Behavior warnings</Label>
              <Textarea
                id="handling-behavior"
                value={form.behaviorWarnings}
                rows={3}
                maxLength={5000}
                className="mt-1.5"
                aria-invalid={Boolean(issues.behaviorWarnings?.[0])}
                onChange={(event) => updateField("behaviorWarnings", event.target.value)}
              />
              <FieldError message={issues.behaviorWarnings?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="handling-contact-rules">Sitter contact rules</Label>
              <Textarea
                id="handling-contact-rules"
                value={form.sitterContactRules}
                rows={3}
                maxLength={5000}
                className="mt-1.5"
                aria-invalid={Boolean(issues.sitterContactRules?.[0])}
                onChange={(event) => updateField("sitterContactRules", event.target.value)}
              />
              <FieldError message={issues.sitterContactRules?.[0]} />
            </div>
            <div>
              <Label htmlFor="handling-owner-name">Owner contact name</Label>
              <Input
                id="handling-owner-name"
                value={form.ownerContactName}
                maxLength={120}
                className="mt-1.5 h-9"
                onChange={(event) => updateField("ownerContactName", event.target.value)}
              />
              <FieldError message={issues.ownerContactName?.[0]} />
            </div>
            <div>
              <Label htmlFor="handling-owner-phone">Owner contact phone</Label>
              <Input
                id="handling-owner-phone"
                value={form.ownerContactPhone}
                maxLength={40}
                className="mt-1.5 h-9"
                onChange={(event) => updateField("ownerContactPhone", event.target.value)}
              />
              <FieldError message={issues.ownerContactPhone?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="handling-owner-email">Owner contact email</Label>
              <Input
                id="handling-owner-email"
                type="email"
                value={form.ownerContactEmail}
                maxLength={254}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.ownerContactEmail?.[0])}
                onChange={(event) => updateField("ownerContactEmail", event.target.value)}
              />
              <FieldError message={issues.ownerContactEmail?.[0]} />
            </div>
            <div>
              <Label htmlFor="handling-backup-name">Backup contact name</Label>
              <Input
                id="handling-backup-name"
                value={form.backupContactName}
                maxLength={120}
                className="mt-1.5 h-9"
                onChange={(event) => updateField("backupContactName", event.target.value)}
              />
              <FieldError message={issues.backupContactName?.[0]} />
            </div>
            <div>
              <Label htmlFor="handling-backup-phone">Backup contact phone</Label>
              <Input
                id="handling-backup-phone"
                value={form.backupContactPhone}
                maxLength={40}
                className="mt-1.5 h-9"
                onChange={(event) => updateField("backupContactPhone", event.target.value)}
              />
              <FieldError message={issues.backupContactPhone?.[0]} />
            </div>
          </div>
          <DialogActions
            pending={pending}
            submitLabel="Save instructions"
            onCancel={() => setDialogOpen(false)}
          />
        </form>
      </PetFormDialog>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Archive handling instructions?"
        description="These instructions will no longer be available for the sitter handoff until you add them again."
        confirmLabel="Archive instructions"
        pending={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
      />
      </PetSectionCard>

      {canWrite ? (
        <PetSectionCard
          title="Sitter handoff"
          description="Share only the essentials with a sitter: pet identity, feeding and medication notes, behavior warnings, emergency vet, and your contact info. Everything else stays private."
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[0.75rem] bg-muted/20 px-4 py-3 ring-1 ring-foreground/10">
            <p className="max-w-xl text-sm leading-6 text-muted-foreground">
              Preview the redacted document first, then print, download, or email the exact same
              content.
            </p>
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-1.5 px-3.5"
              onClick={() => setHandoffOpen(true)}
            >
              <FileText className="size-4" strokeWidth={1.5} aria-hidden />
              Preview sitter handoff
            </Button>
          </div>
        </PetSectionCard>
      ) : null}

      <SitterHandoffDialog petId={petId} open={handoffOpen} onOpenChange={setHandoffOpen} />
    </div>
  );
}
