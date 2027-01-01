"use client";

import { useEffect, useRef, useState } from "react";
import { HeartPulse, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import {
  archiveHealthRecord,
  createHealthRecord,
  describePetsError,
  listHealthRecords,
  PetsApiError,
  updateHealthRecord,
} from "@/lib/pets-ui/api";
import {
  formatPetDate,
  healthProcedureLabel,
  HEALTH_PROCEDURE_OPTIONS,
} from "@/lib/pets-ui/format";
import type {
  HealthProcedureType,
  HealthRecord,
  HealthRecordWriteInput,
} from "@/lib/pets-ui/types";
import {
  emptyToNull,
  healthRecordSchema,
  parseIssues,
  todayDateOnly,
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

interface HealthRecordsSectionProps {
  petId: string;
  canWrite: boolean;
  onPetChanged: () => void;
}

interface HealthRecordFormState {
  procedureType: HealthProcedureType;
  procedureName: string;
  performedOn: string;
  vetName: string;
  clinicName: string;
  notes: string;
}

function initialState(record?: HealthRecord): HealthRecordFormState {
  return {
    procedureType: record?.procedureType ?? "checkup",
    procedureName: record?.procedureName ?? "",
    performedOn: record?.performedOn ?? todayDateOnly(),
    vetName: record?.vetName ?? "",
    clinicName: record?.clinicName ?? "",
    notes: record?.notes ?? "",
  };
}

export function HealthRecordsSection({
  petId,
  canWrite,
  onPetChanged,
}: HealthRecordsSectionProps) {
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const requestId = useRef(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<HealthRecord | undefined>(undefined);
  const [form, setForm] = useState<HealthRecordFormState>(() => initialState());
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});

  const [deleteTarget, setDeleteTarget] = useState<HealthRecord | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await listHealthRecords(petId);
        if (requestId.current !== current) return;
        setRecords(response.healthRecords);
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

  function openEdit(record: HealthRecord) {
    setEditing(record);
    setForm(initialState(record));
    setIssues({});
    setFormError("");
    setDialogOpen(true);
  }

  function updateField<K extends keyof HealthRecordFormState>(
    key: K,
    value: HealthRecordFormState[K],
  ) {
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
    const payload: HealthRecordWriteInput = {
      procedureType: form.procedureType,
      procedureName: emptyToNull(form.procedureName),
      performedOn: form.performedOn,
      vetName: emptyToNull(form.vetName),
      clinicName: emptyToNull(form.clinicName),
      notes: emptyToNull(form.notes),
    };
    const parsed = parseIssues(healthRecordSchema, payload);
    if (!parsed.data) {
      setIssues(parsed.issues);
      setFormError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      if (editing) {
        await updateHealthRecord(petId, editing.id, parsed.data);
      } else {
        await createHealthRecord(petId, parsed.data);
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
      await archiveHealthRecord(petId, deleteTarget.id);
      setDeleteTarget(null);
      setReloadToken((token) => token + 1);
      onPetChanged();
    } catch (caught) {
      setDeleteError(describePetsError(caught));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <PetSectionCard
      title="Health records"
      description="Checkups, surgeries, dental work, and other procedures with the vet and clinic who helped."
      action={
        canWrite ? (
          <Button type="button" className="h-8 gap-1.5 px-3" onClick={openCreate}>
            <Plus className="size-4" strokeWidth={1.5} aria-hidden />
            Add health record
          </Button>
        ) : null
      }
    >
      {loading ? (
        <SectionLoading rows={3} />
      ) : error ? (
        <SectionError message={error} onRetry={() => setReloadToken((token) => token + 1)} />
      ) : records.length === 0 ? (
        <SectionEmpty
          icon={<HeartPulse className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No health records yet"
          description="Add a checkup, surgery, or other procedure so the medical history stays in one place."
          action={
            canWrite ? (
              <Button type="button" className="h-9 gap-1.5 px-4" onClick={openCreate}>
                <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                Add health record
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {records.map((record) => (
            <li key={record.id} className="rounded-[0.75rem] bg-card p-4 ring-1 ring-foreground/10">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{healthProcedureLabel(record.procedureType)}</Badge>
                    <h3 className="font-heading text-base font-semibold text-foreground">
                      {record.procedureName ?? healthProcedureLabel(record.procedureType)}
                    </h3>
                    {record.fileCount > 0 ? (
                      <Badge variant="outline">
                        {record.fileCount} {record.fileCount === 1 ? "file" : "files"}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Performed {formatPetDate(record.performedOn)}
                  </p>
                </div>
                {canWrite ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEdit(record)}
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={`Archive ${record.procedureName ?? healthProcedureLabel(record.procedureType)}`}
                      onClick={() => {
                        setDeleteError("");
                        setDeleteTarget(record);
                      }}
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden />
                    </Button>
                  </div>
                ) : null}
              </div>
              <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                <div className="flex gap-2">
                  <dt className="text-muted-foreground">Vet</dt>
                  <dd>{record.vetName ?? "Not provided"}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-muted-foreground">Clinic</dt>
                  <dd>{record.clinicName ?? "Not provided"}</dd>
                </div>
                {record.notes ? (
                  <div className="flex gap-2 sm:col-span-2">
                    <dt className="shrink-0 text-muted-foreground">Notes</dt>
                    <dd className="whitespace-pre-wrap">{record.notes}</dd>
                  </div>
                ) : null}
              </dl>
            </li>
          ))}
        </ul>
      )}

      <PetFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={editing ? "Edit health record" : "Add a health record"}
        description="Keep the procedure details and who provided care."
      >
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="health-procedure-type">Type</Label>
              <Select
                items={[...HEALTH_PROCEDURE_OPTIONS]}
                value={form.procedureType}
                onValueChange={(value) => {
                  if (typeof value === "string") {
                    updateField("procedureType", value as HealthProcedureType);
                  }
                }}
              >
                <SelectTrigger
                  id="health-procedure-type"
                  className="mt-1.5 h-9 w-full"
                  aria-invalid={Boolean(issues.procedureType?.[0])}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HEALTH_PROCEDURE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError message={issues.procedureType?.[0]} />
            </div>
            <div>
              <Label htmlFor="health-procedure-name">Procedure name</Label>
              <Input
                id="health-procedure-name"
                value={form.procedureName}
                maxLength={120}
                placeholder="Annual wellness exam"
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.procedureName?.[0])}
                onChange={(event) => updateField("procedureName", event.target.value)}
              />
              <FieldError message={issues.procedureName?.[0]} />
            </div>
            <div>
              <Label htmlFor="health-performed-on">Performed on</Label>
              <Input
                id="health-performed-on"
                type="date"
                max={todayDateOnly()}
                value={form.performedOn}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.performedOn?.[0])}
                onChange={(event) => updateField("performedOn", event.target.value)}
                required
              />
              <FieldError message={issues.performedOn?.[0]} />
            </div>
            <div>
              <Label htmlFor="health-vet-name">Vet</Label>
              <Input
                id="health-vet-name"
                value={form.vetName}
                maxLength={120}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.vetName?.[0])}
                onChange={(event) => updateField("vetName", event.target.value)}
              />
              <FieldError message={issues.vetName?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="health-clinic-name">Clinic</Label>
              <Input
                id="health-clinic-name"
                value={form.clinicName}
                maxLength={120}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.clinicName?.[0])}
                onChange={(event) => updateField("clinicName", event.target.value)}
              />
              <FieldError message={issues.clinicName?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="health-notes">Notes</Label>
              <Textarea
                id="health-notes"
                value={form.notes}
                rows={4}
                maxLength={5000}
                className="mt-1.5"
                aria-invalid={Boolean(issues.notes?.[0])}
                onChange={(event) => updateField("notes", event.target.value)}
              />
              <FieldError message={issues.notes?.[0]} />
            </div>
          </div>
          <DialogActions
            pending={pending}
            submitLabel={editing ? "Save changes" : "Add health record"}
            onCancel={() => setDialogOpen(false)}
          />
        </form>
      </PetFormDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Archive this health record?"
        description="The record will stay in the database but disappear from this list."
        confirmLabel="Archive record"
        pending={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
      />
    </PetSectionCard>
  );
}
