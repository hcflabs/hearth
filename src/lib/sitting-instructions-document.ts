import { prettyToken } from "@/lib/pets-ui/format";
import type { SittingInstructionKind, SittingInstructionScope } from "@/lib/pets-ui/types";

/**
 * Pure, print-oriented model of the household sitting instructions.
 *
 * Shared by the server-side PDF renderer, the static demo bundle, and tests.
 * It never carries internal identifiers, actor ids, or edit metadata — only
 * the human-readable content that belongs on a printed handoff sheet.
 */

export const SITTING_INSTRUCTIONS_DOCUMENT_TITLE = "House and pet sitting instructions";

export interface SittingInstructionsInstructionInput {
  kind: SittingInstructionKind;
  title: string;
  content: string;
  scope: SittingInstructionScope;
  petIds: string[];
}

export interface SittingInstructionsPetInput {
  id: string;
  name: string;
  species: string;
  breed: string | null;
  archivedAt: Date | string | null;
}

export interface SittingInstructionsHandlingInput {
  petId: string;
  ownerContactName: string | null;
  ownerContactPhone: string | null;
  ownerContactEmail: string | null;
  backupContactName: string | null;
  backupContactPhone: string | null;
}

export interface SittingInstructionsVetInput {
  petId: string;
  clinicName: string;
  phone: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  hours: string | null;
}

export interface SittingInstructionsPrintableEntry {
  title: string;
  content: string;
}

export interface SittingInstructionsPrintablePet {
  name: string;
  species: string;
  breed: string | null;
}

export interface SittingInstructionsContact {
  label: string;
  value: string;
}

export interface SittingInstructionsEmergencyVet {
  clinicName: string;
  phone: string;
  address: string | null;
  hours: string | null;
}

export interface SittingInstructionsPrintableDocument {
  title: string;
  generatedAt: string;
  pets: SittingInstructionsPrintablePet[];
  houseSitting: SittingInstructionsPrintableEntry[];
  petSitting: SittingInstructionsPrintableEntry[];
  contacts: SittingInstructionsContact[];
  emergencyVets: SittingInstructionsEmergencyVet[];
}

export interface SittingInstructionsDocumentInput {
  instructions: SittingInstructionsInstructionInput[];
  pets: SittingInstructionsPetInput[];
  handling: SittingInstructionsHandlingInput[];
  emergencyVets: SittingInstructionsVetInput[];
  generatedAt: Date | string;
}

function clean(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function uniqueParts(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = clean(raw);
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

/**
 * Pets the exported instructions apply to: every active household pet when any
 * document covers all pets, otherwise the active pets selected by scope.
 */
export function resolveApplicablePets<T extends SittingInstructionsPetInput>(
  instructions: Array<Pick<SittingInstructionsInstructionInput, "scope" | "petIds">>,
  pets: T[],
): T[] {
  const active = pets
    .filter((pet) => !pet.archivedAt)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  if (instructions.some((instruction) => instruction.scope === "all_pets")) {
    return active;
  }
  const selected = new Set(
    instructions.flatMap((instruction) =>
      instruction.scope === "selected_pets" ? instruction.petIds : [],
    ),
  );
  return active.filter((pet) => selected.has(pet.id));
}

function vetAddress(vet: SittingInstructionsVetInput): string | null {
  const parts = uniqueParts([
    vet.addressLine1,
    vet.addressLine2,
    vet.city,
    vet.region,
    vet.postalCode,
    vet.country,
  ]);
  return parts.length > 0 ? parts.join(", ") : null;
}

/**
 * Builds the printable document from active instruction rows. Returns null when
 * there are no instructions at all, so callers can surface the empty state.
 */
export function buildSittingInstructionsDocument(
  input: SittingInstructionsDocumentInput,
): SittingInstructionsPrintableDocument | null {
  if (input.instructions.length === 0) return null;

  const applicablePets = resolveApplicablePets(input.instructions, input.pets);
  const applicableIds = new Set(applicablePets.map((pet) => pet.id));

  const handlingRows = input.handling.filter((row) => applicableIds.has(row.petId));
  const vetRows = input.emergencyVets.filter((row) => applicableIds.has(row.petId));

  const contacts: SittingInstructionsContact[] = [];
  const ownerParts = uniqueParts(
    handlingRows.flatMap((row) => [
      row.ownerContactName,
      row.ownerContactPhone,
      row.ownerContactEmail,
    ]),
  );
  if (ownerParts.length > 0) {
    contacts.push({ label: "Owner contact", value: ownerParts.join(" · ") });
  }
  const backupParts = uniqueParts(
    handlingRows.flatMap((row) => [row.backupContactName, row.backupContactPhone]),
  );
  if (backupParts.length > 0) {
    contacts.push({ label: "Backup contact", value: backupParts.join(" · ") });
  }

  const emergencyVets: SittingInstructionsEmergencyVet[] = [];
  const seenVets = new Set<string>();
  for (const vet of vetRows) {
    const key = `${clean(vet.clinicName)}|${clean(vet.phone)}`;
    if (!seenVets.has(key)) {
      seenVets.add(key);
      emergencyVets.push({
        clinicName: clean(vet.clinicName),
        phone: clean(vet.phone),
        address: vetAddress(vet),
        hours: clean(vet.hours) || null,
      });
    }
  }

  const houseSitting = input.instructions
    .filter((instruction) => instruction.kind === "house_sitting")
    .map((instruction) => ({ title: instruction.title, content: instruction.content }));
  const petSitting = input.instructions
    .filter((instruction) => instruction.kind === "pet_sitting")
    .map((instruction) => ({ title: instruction.title, content: instruction.content }));

  return {
    title: SITTING_INSTRUCTIONS_DOCUMENT_TITLE,
    generatedAt:
      typeof input.generatedAt === "string" ? input.generatedAt : input.generatedAt.toISOString(),
    pets: applicablePets.map((pet) => ({
      name: pet.name,
      species: prettyToken(pet.species, "Pet"),
      breed: pet.breed?.trim() || null,
    })),
    houseSitting,
    petSitting,
    contacts,
    emergencyVets,
  };
}

export function sittingInstructionsDate(generatedAt: string): string {
  return generatedAt.slice(0, 10);
}

export function sittingInstructionsPdfFileName(generatedAt: string): string {
  return `sitting-instructions-${sittingInstructionsDate(generatedAt)}.pdf`;
}

/** Human-readable pet list entry shared by the PDF renderer and demo export. */
export function sittingInstructionsPetLine(pet: SittingInstructionsPrintablePet): string {
  const details = [pet.species, pet.breed].filter(Boolean).join(" · ");
  return details ? `${pet.name} — ${details}` : pet.name;
}

/**
 * Plain-text projection of the printable document, used by the static demo's
 * browser-safe PDF writer and by tests as a content oracle.
 */
export function sittingInstructionsDocumentLines(
  document: SittingInstructionsPrintableDocument,
): string[] {
  const lines: string[] = [
    document.title,
    `Generated on ${sittingInstructionsDate(document.generatedAt)}`,
    "",
    "Pets these instructions cover",
  ];
  if (document.pets.length === 0) {
    lines.push("No pets are covered by these instructions.");
  } else {
    for (const pet of document.pets) lines.push(sittingInstructionsPetLine(pet));
  }

  if (document.contacts.length > 0 || document.emergencyVets.length > 0) {
    lines.push("", "Emergency contacts");
    for (const contact of document.contacts) {
      lines.push(`${contact.label}: ${contact.value}`);
    }
    for (const vet of document.emergencyVets) {
      const vetParts = [vet.clinicName, vet.phone, vet.address, vet.hours].filter(Boolean);
      lines.push(`Emergency vet: ${vetParts.join(" · ")}`);
    }
  }

  const sections: Array<[string, SittingInstructionsPrintableEntry[]]> = [
    ["House-sitting instructions", document.houseSitting],
    ["Pet-sitting instructions", document.petSitting],
  ];
  for (const [heading, entries] of sections) {
    if (entries.length === 0) continue;
    lines.push("", heading);
    for (const entry of entries) {
      lines.push("", entry.title);
      lines.push(entry.content);
    }
  }
  return lines;
}
