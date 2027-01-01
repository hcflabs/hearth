"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  archiveInsurance,
  createInsurance,
  describePetsError,
  listInsurance,
  PetsApiError,
  updateInsurance,
} from "@/lib/pets-ui/api";
import type { InsurancePolicy, InsuranceWriteInput } from "@/lib/pets-ui/types";
import {
  emptyToNull,
  insuranceSchema,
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

interface InsuranceSectionProps {
  petId: string;
  canWrite: boolean;
  onPetChanged: () => void;
}

interface InsuranceFormState {
  provider: string;
  policyNumber: string;
  coverageNotes: string;
  claimContact: string;
  isPrimary: boolean;
}

function initialState(policy?: InsurancePolicy): InsuranceFormState {
  return {
    provider: policy?.provider ?? "",
    policyNumber: policy?.policyNumber ?? "",
    coverageNotes: policy?.coverageNotes ?? "",
    claimContact: policy?.claimContact ?? "",
    isPrimary: policy?.isPrimary ?? true,
  };
}

export function InsuranceSection({ petId, canWrite, onPetChanged }: InsuranceSectionProps) {
  const [policies, setPolicies] = useState<InsurancePolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const requestId = useRef(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<InsurancePolicy | undefined>(undefined);
  const [form, setForm] = useState<InsuranceFormState>(() => initialState());
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});

  const [deleteTarget, setDeleteTarget] = useState<InsurancePolicy | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await listInsurance(petId);
        if (requestId.current !== current) return;
        setPolicies(response.insurancePolicies);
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

  function openEdit(policy: InsurancePolicy) {
    setEditing(policy);
    setForm(initialState(policy));
    setIssues({});
    setFormError("");
    setDialogOpen(true);
  }

  function updateField<K extends keyof InsuranceFormState>(key: K, value: InsuranceFormState[K]) {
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
    const payload: InsuranceWriteInput = {
      provider: form.provider.trim(),
      policyNumber: form.policyNumber.trim(),
      coverageNotes: emptyToNull(form.coverageNotes),
      claimContact: emptyToNull(form.claimContact),
      isPrimary: form.isPrimary,
    };
    const parsed = parseIssues(insuranceSchema, payload);
    if (!parsed.data) {
      setIssues(parsed.issues);
      setFormError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      if (editing) {
        await updateInsurance(petId, editing.id, parsed.data);
      } else {
        await createInsurance(petId, parsed.data);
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
      await archiveInsurance(petId, deleteTarget.id);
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
      title="Insurance"
      description="Active policies, claim contact details, and which policy is the main one."
      action={
        canWrite ? (
          <Button type="button" className="h-8 gap-1.5 px-3" onClick={openCreate}>
            <Plus className="size-4" strokeWidth={1.5} aria-hidden />
            Add policy
          </Button>
        ) : null
      }
    >
      {loading ? (
        <SectionLoading rows={2} />
      ) : error ? (
        <SectionError message={error} onRetry={() => setReloadToken((token) => token + 1)} />
      ) : policies.length === 0 ? (
        <SectionEmpty
          icon={<ShieldCheck className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No insurance policies"
          description="Add a policy if this pet is covered so the details are easy to find when it matters."
          action={
            canWrite ? (
              <Button type="button" className="h-9 gap-1.5 px-4" onClick={openCreate}>
                <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                Add policy
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {policies.map((policy) => (
            <li key={policy.id} className="rounded-[0.75rem] bg-card p-4 ring-1 ring-foreground/10">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-heading text-base font-semibold text-foreground">
                      {policy.provider}
                    </h3>
                    {policy.isPrimary ? <Badge variant="secondary">Primary</Badge> : null}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Policy {policy.policyNumber}
                  </p>
                </div>
                {canWrite ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button type="button" variant="outline" size="sm" onClick={() => openEdit(policy)}>
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={`Archive ${policy.provider} policy`}
                      onClick={() => {
                        setDeleteError("");
                        setDeleteTarget(policy);
                      }}
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden />
                    </Button>
                  </div>
                ) : null}
              </div>
              <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                <div className="flex gap-2">
                  <dt className="text-muted-foreground">Claim contact</dt>
                  <dd>{policy.claimContact ?? "Not provided"}</dd>
                </div>
                {policy.coverageNotes ? (
                  <div className="flex gap-2 sm:col-span-2">
                    <dt className="shrink-0 text-muted-foreground">Coverage notes</dt>
                    <dd className="whitespace-pre-wrap">{policy.coverageNotes}</dd>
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
        title={editing ? "Edit insurance policy" : "Add an insurance policy"}
        description="At most one active policy is marked primary."
      >
        <form className="space-y-4" onSubmit={submit} noValidate>
          <FormAlert message={formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="insurance-provider">Provider</Label>
              <Input
                id="insurance-provider"
                value={form.provider}
                maxLength={120}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.provider?.[0])}
                onChange={(event) => updateField("provider", event.target.value)}
                required
              />
              <FieldError message={issues.provider?.[0]} />
            </div>
            <div>
              <Label htmlFor="insurance-policy-number">Policy number</Label>
              <Input
                id="insurance-policy-number"
                value={form.policyNumber}
                maxLength={100}
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.policyNumber?.[0])}
                onChange={(event) => updateField("policyNumber", event.target.value)}
                required
              />
              <FieldError message={issues.policyNumber?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="insurance-claim-contact">Claim contact</Label>
              <Input
                id="insurance-claim-contact"
                value={form.claimContact}
                maxLength={200}
                placeholder="Phone, email, or portal"
                className="mt-1.5 h-9"
                aria-invalid={Boolean(issues.claimContact?.[0])}
                onChange={(event) => updateField("claimContact", event.target.value)}
              />
              <FieldError message={issues.claimContact?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="insurance-coverage-notes">Coverage notes</Label>
              <Textarea
                id="insurance-coverage-notes"
                value={form.coverageNotes}
                rows={3}
                maxLength={5000}
                className="mt-1.5"
                aria-invalid={Boolean(issues.coverageNotes?.[0])}
                onChange={(event) => updateField("coverageNotes", event.target.value)}
              />
              <FieldError message={issues.coverageNotes?.[0]} />
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-sm text-foreground">
                <Checkbox
                  checked={form.isPrimary}
                  onCheckedChange={(checked) => updateField("isPrimary", Boolean(checked))}
                />
                Primary policy
              </label>
            </div>
          </div>
          <DialogActions
            pending={pending}
            submitLabel={editing ? "Save changes" : "Add policy"}
            onCancel={() => setDialogOpen(false)}
          />
        </form>
      </PetFormDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Archive this insurance policy?"
        description="A remaining active policy will become primary if one exists."
        confirmLabel="Archive policy"
        pending={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
      />
    </PetSectionCard>
  );
}
