"use client";

import { useEffect, useRef, useState } from "react";
import { Phone, Plus, Siren, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  archiveEmergencyVet,
  createEmergencyVet,
  describePetsError,
  listEmergencyVets,
  PetsApiError,
  updateEmergencyVet,
} from "@/lib/pets-ui/api";
import { emergencyVetAddress } from "@/lib/pets-ui/format";
import type { EmergencyVet, EmergencyVetWriteInput } from "@/lib/pets-ui/types";
import {
  emergencyVetSchema,
  emptyToNull,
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

interface EmergencyVetsSectionProps {
  petId: string;
  canWrite: boolean;
  onPetChanged: () => void;
}

interface EmergencyVetFormState {
  clinicName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  hours: string;
  directions: string;
  isPrimary: boolean;
}

function initialState(vet?: EmergencyVet): EmergencyVetFormState {
  return {
    clinicName: vet?.clinicName ?? "",
    phone: vet?.phone ?? "",
    addressLine1: vet?.addressLine1 ?? "",
    addressLine2: vet?.addressLine2 ?? "",
    city: vet?.city ?? "",
    region: vet?.region ?? "",
    postalCode: vet?.postalCode ?? "",
    country: vet?.country ?? "",
    hours: vet?.hours ?? "",
    directions: vet?.directions ?? "",
    isPrimary: vet?.isPrimary ?? false,
  };
}

export function EmergencyVetsSection({
  petId,
  canWrite,
  onPetChanged,
}: EmergencyVetsSectionProps) {
  const [vets, setVets] = useState<EmergencyVet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const requestId = useRef(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<EmergencyVet | undefined>(undefined);
  const [form, setForm] = useState<EmergencyVetFormState>(() => initialState());
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});

  const [deleteTarget, setDeleteTarget] = useState<EmergencyVet | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await listEmergencyVets(petId);
        if (requestId.current !== current) return;
        setVets(response.emergencyVets);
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

  function openEdit(vet: EmergencyVet) {
    setEditing(vet);
    setForm(initialState(vet));
    setIssues({});
    setFormError("");
    setDialogOpen(true);
  }

  function updateField<K extends keyof EmergencyVetFormState>(
    key: K,
    value: EmergencyVetFormState[K],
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
    const payload: EmergencyVetWriteInput = {
      clinicName: form.clinicName.trim(),
      phone: form.phone.trim(),
      addressLine1: emptyToNull(form.addressLine1),
      addressLine2: emptyToNull(form.addressLine2),
      city: emptyToNull(form.city),
      region: emptyToNull(form.region),
      postalCode: emptyToNull(form.postalCode),
      country: emptyToNull(form.country),
      hours: emptyToNull(form.hours),
      directions: emptyToNull(form.directions),
      isPrimary: form.isPrimary,
    };
    const parsed = parseIssues(emergencyVetSchema, payload);
    if (!parsed.data) {
      setIssues(parsed.issues);
      setFormError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      if (editing) {
        await updateEmergencyVet(petId, editing.id, parsed.data);
      } else {
        await createEmergencyVet(petId, parsed.data);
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
      await archiveEmergencyVet(petId, deleteTarget.id);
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
      title="Emergency vet contacts"
      description="Where to go when something goes wrong, including hours and directions for a sitter."
      action={
        canWrite ? (
          <Button type="button" className="h-8 gap-1.5 px-3" onClick={openCreate}>
            <Plus className="size-4" strokeWidth={1.5} aria-hidden />
            Add emergency vet
          </Button>
        ) : null
      }
    >
      {loading ? (
        <SectionLoading rows={2} />
      ) : error ? (
        <SectionError message={error} onRetry={() => setReloadToken((token) => token + 1)} />
      ) : vets.length === 0 ? (
        <SectionEmpty
          icon={<Siren className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No emergency vet saved"
          description="Add the closest emergency clinic so it's ready when you or a sitter need it fast."
          action={
            canWrite ? (
              <Button type="button" className="h-9 gap-1.5 px-4" onClick={openCreate}>
                <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                Add emergency vet
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {vets.map((vet) => {
            const address = emergencyVetAddress(vet);
            return (
              <li key={vet.id} className="rounded-[0.75rem] bg-card p-4 ring-1 ring-foreground/10">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-heading text-base font-semibold text-foreground">
                        {vet.clinicName}
                      </h3>
                      {vet.isPrimary ? <Badge variant="secondary">Primary</Badge> : null}
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-foreground">
                      <Phone className="size-3.5 text-muted-foreground" strokeWidth={1.5} aria-hidden />
                      {vet.phone}
                    </p>
                  </div>
                  {canWrite ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button type="button" variant="outline" size="sm" onClick={() => openEdit(vet)}>
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label={`Archive ${vet.clinicName}`}
                        onClick={() => {
                          setDeleteError("");
                          setDeleteTarget(vet);
                        }}
                      >
                        <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden />
                      </Button>
                    </div>
                  ) : null}
                </div>
                <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                  <div className="flex gap-2">
                    <dt className="text-muted-foreground">Address</dt>
                    <dd>{address || "Not provided"}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="text-muted-foreground">Hours</dt>
                    <dd>{vet.hours ?? "Not provided"}</dd>
                  </div>
                  {vet.directions ? (
                    <div className="flex gap-2 sm:col-span-2">
                      <dt className="shrink-0 text-muted-foreground">Directions</dt>
                      <dd className="whitespace-pre-wrap">{vet.directions}</dd>
                    </div>
                  ) : null}
                </dl>
              </li>
            );
          })}
        </ul>
      )}

      <PetFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={editing ? "Edit emergency vet" : "Add an emergency vet"}
        description="These details are part of the sitter-safe handoff later."
      >
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="evet-clinic-name">Clinic name</Label>
              <Input
                id="evet-clinic-name"
                value={form.clinicName}
                maxLength={120}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.clinicName?.[0])}
                onChange={(event) => updateField("clinicName", event.target.value)}
                required
              />
              <FieldError message={issues.clinicName?.[0]} />
            </div>
            <div>
              <Label htmlFor="evet-phone">Phone</Label>
              <Input
                id="evet-phone"
                value={form.phone}
                maxLength={40}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.phone?.[0])}
                onChange={(event) => updateField("phone", event.target.value)}
                required
              />
              <FieldError message={issues.phone?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="evet-address1">Address line 1</Label>
              <Input
                id="evet-address1"
                value={form.addressLine1}
                maxLength={160}
                className="mt-1.5 h-9"
                onChange={(event) => updateField("addressLine1", event.target.value)}
              />
              <FieldError message={issues.addressLine1?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="evet-address2">Address line 2</Label>
              <Input
                id="evet-address2"
                value={form.addressLine2}
                maxLength={160}
                className="mt-1.5 h-9"
                onChange={(event) => updateField("addressLine2", event.target.value)}
              />
              <FieldError message={issues.addressLine2?.[0]} />
            </div>
            <div>
              <Label htmlFor="evet-city">City</Label>
              <Input
                id="evet-city"
                value={form.city}
                maxLength={100}
                className="mt-1.5 h-9"
                onChange={(event) => updateField("city", event.target.value)}
              />
              <FieldError message={issues.city?.[0]} />
            </div>
            <div>
              <Label htmlFor="evet-region">State / region</Label>
              <Input
                id="evet-region"
                value={form.region}
                maxLength={100}
                className="mt-1.5 h-9"
                onChange={(event) => updateField("region", event.target.value)}
              />
              <FieldError message={issues.region?.[0]} />
            </div>
            <div>
              <Label htmlFor="evet-postal">Postal code</Label>
              <Input
                id="evet-postal"
                value={form.postalCode}
                maxLength={32}
                className="mt-1.5 h-9"
                onChange={(event) => updateField("postalCode", event.target.value)}
              />
              <FieldError message={issues.postalCode?.[0]} />
            </div>
            <div>
              <Label htmlFor="evet-country">Country</Label>
              <Input
                id="evet-country"
                value={form.country}
                maxLength={80}
                className="mt-1.5 h-9"
                onChange={(event) => updateField("country", event.target.value)}
              />
              <FieldError message={issues.country?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="evet-hours">Hours</Label>
              <Input
                id="evet-hours"
                value={form.hours}
                maxLength={200}
                placeholder="Open 24 hours"
                className="mt-1.5 h-9"
                onChange={(event) => updateField("hours", event.target.value)}
              />
              <FieldError message={issues.hours?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="evet-directions">Directions</Label>
              <Textarea
                id="evet-directions"
                value={form.directions}
                rows={3}
                maxLength={2000}
                className="mt-1.5"
                onChange={(event) => updateField("directions", event.target.value)}
              />
              <FieldError message={issues.directions?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-sm text-foreground">
                <Checkbox
                  checked={form.isPrimary}
                  onCheckedChange={(checked) => updateField("isPrimary", Boolean(checked))}
                />
                Primary emergency vet
              </label>
            </div>
          </div>
          <DialogActions
            pending={pending}
            submitLabel={editing ? "Save changes" : "Add emergency vet"}
            onCancel={() => setDialogOpen(false)}
          />
        </form>
      </PetFormDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Archive this emergency vet?"
        description="A remaining active emergency vet will become primary if one exists."
        confirmLabel="Archive vet"
        pending={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
      />
    </PetSectionCard>
  );
}
