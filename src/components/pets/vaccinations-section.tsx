"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, ShieldCheck, Syringe, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  archiveVaccination,
  createVaccination,
  describePetsError,
  listVaccinations,
  PetsApiError,
  updateVaccination,
} from "@/lib/pets-ui/api";
import {
  formatPetDate,
  vaccinationDueText,
  vaccinationStatusLabel,
  vaccinationStatusVariant,
} from "@/lib/pets-ui/format";
import type { Vaccination, VaccinationWriteInput } from "@/lib/pets-ui/types";
import {
  emptyToNull,
  parseIssues,
  todayDateOnly,
  vaccinationSchema,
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

interface VaccinationsSectionProps {
  petId: string;
  canWrite: boolean;
  onPetChanged: () => void;
}

interface VaccinationFormState {
  vaccineName: string;
  administeredOn: string;
  dueOn: string;
  administeredBy: string;
  notes: string;
}

function initialState(vaccination?: Vaccination): VaccinationFormState {
  return {
    vaccineName: vaccination?.vaccineName ?? "",
    administeredOn: vaccination?.administeredOn ?? "",
    dueOn: vaccination?.dueOn ?? "",
    administeredBy: vaccination?.administeredBy ?? "",
    notes: vaccination?.notes ?? "",
  };
}

export function VaccinationsSection({ petId, canWrite, onPetChanged }: VaccinationsSectionProps) {
  const [vaccinations, setVaccinations] = useState<Vaccination[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const requestId = useRef(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Vaccination | undefined>(undefined);
  const [form, setForm] = useState<VaccinationFormState>(() => initialState());
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});

  const [deleteTarget, setDeleteTarget] = useState<Vaccination | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await listVaccinations(petId);
        if (requestId.current !== current) return;
        setVaccinations(response.vaccinations);
      } catch (caught) {
        if (requestId.current !== current) return;
        setError(describePetsError(caught));
      } finally {
        if (requestId.current === current) setLoading(false);
      }
    }
    void load();
  }, [petId, reloadToken]);

  function openCreate() {
    setEditing(undefined);
    setForm(initialState());
    setIssues({});
    setFormError("");
    setDialogOpen(true);
  }

  function openEdit(vaccination: Vaccination) {
    setEditing(vaccination);
    setForm(initialState(vaccination));
    setIssues({});
    setFormError("");
    setDialogOpen(true);
  }

  function updateField<K extends keyof VaccinationFormState>(key: K, value: VaccinationFormState[K]) {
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
    const payload: VaccinationWriteInput = {
      vaccineName: form.vaccineName.trim(),
      administeredOn: emptyToNull(form.administeredOn),
      dueOn: emptyToNull(form.dueOn),
      administeredBy: emptyToNull(form.administeredBy),
      notes: emptyToNull(form.notes),
    };
    const parsed = parseIssues(vaccinationSchema, payload);
    if (!parsed.data) {
      setIssues(parsed.issues);
      setFormError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      if (editing) {
        await updateVaccination(petId, editing.id, parsed.data);
      } else {
        await createVaccination(petId, parsed.data);
      }
      setDialogOpen(false);
      setReloadToken((token) => token + 1);
      onPetChanged();
    } catch (caught) {
      setFormError(describePetsError(caught));
      if (caught instanceof PetsApiError) setIssues(caught.issues);
    } finally {
      setPending(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await archiveVaccination(petId, deleteTarget.id);
      setDeleteTarget(null);
      setReloadToken((token) => token + 1);
      onPetChanged();
    } catch (caught) {
      setDeleteError(describePetsError(caught));
    } finally {
      setDeleting(false);
    }
  }

  const overdue = vaccinations.filter((item) => item.status === "overdue").length;
  const dueSoon = vaccinations.filter((item) => item.status === "due_soon").length;

  return (
    <PetSectionCard
      title="Vaccinations"
      description="What was given, when the next dose is due, and which ones need attention first."
      action={
        canWrite ? (
          <Button type="button" className="h-8 gap-1.5 px-3" onClick={openCreate}>
            <Plus className="size-4" strokeWidth={1.5} aria-hidden />
            Add vaccination
          </Button>
        ) : null
      }
    >
      {loading ? (
        <SectionLoading rows={3} />
      ) : error ? (
        <SectionError message={error} onRetry={() => setReloadToken((token) => token + 1)} />
      ) : vaccinations.length === 0 ? (
        <SectionEmpty
          icon={<Syringe className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No vaccinations recorded"
          description="Add a vaccine and its due date so reminders and badges reflect what's coming up."
          action={
            canWrite ? (
              <Button type="button" className="h-9 gap-1.5 px-4" onClick={openCreate}>
                <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                Add vaccination
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {overdue + dueSoon > 0 ? (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[0.75rem] bg-muted/30 px-4 py-3 ring-1 ring-foreground/10">
              <ShieldCheck className="size-4 text-muted-foreground" strokeWidth={1.5} aria-hidden />
              <p className="text-sm text-foreground">Upcoming and overdue vaccines</p>
              {overdue > 0 ? <Badge variant="destructive">{overdue} overdue</Badge> : null}
              {dueSoon > 0 ? <Badge variant="warning">{dueSoon} due soon</Badge> : null}
            </div>
          ) : null}

          <ul className="space-y-3">
            {vaccinations.map((vaccination) => {
              const dueTone =
                vaccination.status === "overdue"
                  ? "bg-destructive/5 ring-destructive/35"
                  : vaccination.status === "due_soon"
                    ? "bg-warning/5 ring-warning/35"
                    : "bg-card ring-foreground/10";
              return (
                <li
                  key={vaccination.id}
                  className={`rounded-[0.75rem] p-4 ring-1 ${dueTone}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-heading text-base font-semibold text-foreground">
                          {vaccination.vaccineName}
                        </h3>
                        <Badge variant={vaccinationStatusVariant(vaccination.status)}>
                          {vaccinationStatusLabel(vaccination.status)}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {vaccinationDueText(vaccination.status, vaccination.daysUntilDue)}
                      </p>
                    </div>
                    {canWrite ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEdit(vaccination)}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          aria-label={`Archive ${vaccination.vaccineName}`}
                          onClick={() => {
                            setDeleteError("");
                            setDeleteTarget(vaccination);
                          }}
                        >
                          <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                    <div className="flex gap-2">
                      <dt className="text-muted-foreground">Given</dt>
                      <dd>{formatPetDate(vaccination.administeredOn, "Not recorded")}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="text-muted-foreground">Next due</dt>
                      <dd>{formatPetDate(vaccination.dueOn, "None")}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="text-muted-foreground">Given by</dt>
                      <dd>{vaccination.administeredBy ?? "Not provided"}</dd>
                    </div>
                    {vaccination.notes ? (
                      <div className="flex gap-2 sm:col-span-2">
                        <dt className="shrink-0 text-muted-foreground">Notes</dt>
                        <dd className="whitespace-pre-wrap">{vaccination.notes}</dd>
                      </div>
                    ) : null}
                  </dl>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <PetFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={editing ? "Edit vaccination" : "Add a vaccination"}
        description="Give at least one date: the date it was given, or the next due date."
      >
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="vaccine-name">Vaccine name</Label>
              <Input
                id="vaccine-name"
                value={form.vaccineName}
                maxLength={120}
                placeholder="Rabies"
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.vaccineName?.[0])}
                onChange={(event) => updateField("vaccineName", event.target.value)}
                required
              />
              <FieldError message={issues.vaccineName?.[0]} />
            </div>
            <div>
              <Label htmlFor="vaccine-administered-on">Administered on</Label>
              <Input
                id="vaccine-administered-on"
                type="date"
                max={todayDateOnly()}
                value={form.administeredOn}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.administeredOn?.[0])}
                onChange={(event) => updateField("administeredOn", event.target.value)}
              />
              <FieldError message={issues.administeredOn?.[0]} />
            </div>
            <div>
              <Label htmlFor="vaccine-due-on">Next due</Label>
              <Input
                id="vaccine-due-on"
                type="date"
                value={form.dueOn}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.dueOn?.[0])}
                onChange={(event) => updateField("dueOn", event.target.value)}
              />
              <FieldError message={issues.dueOn?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="vaccine-administered-by">Administered by</Label>
              <Input
                id="vaccine-administered-by"
                value={form.administeredBy}
                maxLength={120}
                placeholder="Vet or clinic"
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.administeredBy?.[0])}
                onChange={(event) => updateField("administeredBy", event.target.value)}
              />
              <FieldError message={issues.administeredBy?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="vaccine-notes">Notes</Label>
              <Textarea
                id="vaccine-notes"
                value={form.notes}
                rows={3}
                maxLength={2000}
                className="mt-1.5"
                aria-invalid={Boolean(issues.notes?.[0])}
                onChange={(event) => updateField("notes", event.target.value)}
              />
              <FieldError message={issues.notes?.[0]} />
            </div>
          </div>
          <DialogActions
            pending={pending}
            submitLabel={editing ? "Save changes" : "Add vaccination"}
            onCancel={() => setDialogOpen(false)}
          />
        </form>
      </PetFormDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Archive this vaccination?"
        description="It will stop appearing in reminders and due-date badges."
        confirmLabel="Archive vaccination"
        pending={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
      />
    </PetSectionCard>
  );
}
