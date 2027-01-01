"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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
import {
  createPet,
  describePetsError,
  PetsApiError,
  updatePet,
} from "@/lib/pets-ui/api";
import { PET_SEX_OPTIONS, SPECIES_SUGGESTIONS } from "@/lib/pets-ui/format";
import type { Pet, PetSex, PetWriteInput } from "@/lib/pets-ui/types";
import {
  emptyToNull,
  parseIssues,
  petSchema,
  todayDateOnly,
  type IssueMap,
} from "@/lib/pets-ui/validation";
import { FieldError, FormAlert, PetFormDialog } from "./ui";

interface PetFormProps {
  mode: "create" | "edit";
  pet?: Pet;
  onSaved?: (pet: Pet) => void;
  onCancel?: () => void;
}

interface PetFormState {
  name: string;
  species: string;
  breed: string;
  sex: PetSex;
  birthDate: string;
  birthDateIsEstimated: boolean;
  microchipNumber: string;
  colorMarkings: string;
}

function initialState(pet: Pet | undefined): PetFormState {
  return {
    name: pet?.name ?? "",
    species: pet?.species ?? "",
    breed: pet?.breed ?? "",
    sex: pet?.sex ?? "unknown",
    birthDate: pet?.birthDate ?? "",
    birthDateIsEstimated: pet?.birthDateIsEstimated ?? false,
    microchipNumber: pet?.microchipNumber ?? "",
    colorMarkings: pet?.colorMarkings ?? "",
  };
}

function buildPayload(form: PetFormState): PetWriteInput {
  return {
    name: form.name.trim(),
    species: form.species.trim(),
    breed: emptyToNull(form.breed),
    sex: form.sex,
    birthDate: form.birthDate ? form.birthDate : null,
    birthDateIsEstimated: form.birthDateIsEstimated,
    microchipNumber: emptyToNull(form.microchipNumber),
    colorMarkings: emptyToNull(form.colorMarkings),
  };
}

export function PetForm({ mode, pet, onSaved, onCancel }: PetFormProps) {
  const router = useRouter();
  const [form, setForm] = useState<PetFormState>(() => initialState(pet));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<IssueMap>({});
  const isEditing = mode === "edit";

  function update<K extends keyof PetFormState>(key: K, value: PetFormState[K]) {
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
    setError("");
    setIssues({});
    const payload = buildPayload(form);
    const parsed = parseIssues(petSchema, payload);
    if (!parsed.data) {
      setIssues(parsed.issues);
      setError("Please check the highlighted fields.");
      return;
    }
    setPending(true);
    try {
      const saved = isEditing && pet
        ? await updatePet(pet.id, parsed.data)
        : await createPet(parsed.data);
      if (isEditing) {
        onSaved?.(saved);
        router.refresh();
      } else {
        router.push(`/pets/${saved.id}`);
        router.refresh();
      }
    } catch (caught) {
      setError(describePetsError(caught));
      if (caught instanceof PetsApiError) setIssues(caught.issues);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-5" onSubmit={submit} noValidate>
      <FormAlert message={error} />

      <section className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="pet-name">Name</Label>
            <Input
              id="pet-name"
              value={form.name}
              maxLength={80}
              placeholder="Biscuit"
              className="mt-1.5 h-9"
              aria-invalid={Boolean(issues.name?.[0])}
              onChange={(event) => update("name", event.target.value)}
              required
            />
            <FieldError message={issues.name?.[0]} />
          </div>
          <div>
            <Label htmlFor="pet-species">Species</Label>
            <Input
              id="pet-species"
              value={form.species}
              list="pet-species-suggestions"
              maxLength={60}
              placeholder="dog"
              className="mt-1.5 h-9"
              aria-invalid={Boolean(issues.species?.[0])}
              onChange={(event) => update("species", event.target.value)}
              required
            />
            <datalist id="pet-species-suggestions">
              {SPECIES_SUGGESTIONS.map((species) => (
                <option key={species} value={species} />
              ))}
            </datalist>
            <FieldError message={issues.species?.[0]} />
          </div>
          <div>
            <Label htmlFor="pet-breed">Breed</Label>
            <Input
              id="pet-breed"
              value={form.breed}
              maxLength={120}
              placeholder="Labrador Retriever"
              className="mt-1.5 h-9"
              aria-invalid={Boolean(issues.breed?.[0])}
              onChange={(event) => update("breed", event.target.value)}
            />
            <FieldError message={issues.breed?.[0]} />
          </div>
          <div>
            <Label htmlFor="pet-sex">Sex</Label>
            <Select
              items={[...PET_SEX_OPTIONS]}
              value={form.sex}
              onValueChange={(value) => {
                if (typeof value === "string") update("sex", value as PetSex);
              }}
            >
              <SelectTrigger id="pet-sex" className="mt-1.5 h-9 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PET_SEX_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError message={issues.sex?.[0]} />
          </div>
          <div>
            <Label htmlFor="pet-birth-date">Birth date</Label>
            <Input
              id="pet-birth-date"
              type="date"
              max={todayDateOnly()}
              value={form.birthDate}
              className="mt-1.5 h-9"
              aria-invalid={Boolean(issues.birthDate?.[0])}
              onChange={(event) => update("birthDate", event.target.value)}
            />
            <FieldError message={issues.birthDate?.[0]} />
          </div>
          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <Checkbox
                checked={form.birthDateIsEstimated}
                onCheckedChange={(checked) => update("birthDateIsEstimated", Boolean(checked))}
              />
              Birth date is estimated
            </label>
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="pet-microchip">Microchip number</Label>
            <Input
              id="pet-microchip"
              value={form.microchipNumber}
              maxLength={64}
              placeholder="Optional — letters, numbers, and dashes"
              className="mt-1.5 h-9"
              aria-invalid={Boolean(issues.microchipNumber?.[0])}
              onChange={(event) => update("microchipNumber", event.target.value)}
            />
            <FieldError message={issues.microchipNumber?.[0]} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="pet-color-markings">Color and markings</Label>
            <Textarea
              id="pet-color-markings"
              value={form.colorMarkings}
              rows={2}
              maxLength={200}
              placeholder="Golden coat, white chest"
              className="mt-1.5"
              aria-invalid={Boolean(issues.colorMarkings?.[0])}
              onChange={(event) => update("colorMarkings", event.target.value)}
            />
            <FieldError message={issues.colorMarkings?.[0]} />
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-4">
        {onCancel ? (
          <Button type="button" variant="outline" className="h-9 px-3" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : isEditing ? "Save changes" : "Add pet"}
        </Button>
      </div>
    </form>
  );
}

export function PetEditDialog({
  pet,
  open,
  onOpenChange,
  onSaved,
}: {
  pet: Pet;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (pet: Pet) => void;
}) {
  return (
    <PetFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Edit ${pet.name}`}
      description="Update the core details for this pet."
    >
      <PetForm
        mode="edit"
        pet={pet}
        onCancel={() => onOpenChange(false)}
        onSaved={(saved) => {
          onSaved(saved);
          onOpenChange(false);
        }}
      />
    </PetFormDialog>
  );
}
