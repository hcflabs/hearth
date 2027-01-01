export type Sensitivity = "public" | "sitter-safe" | "sensitive";

export const PET_FIELD_MANIFEST = [
  // pets
  { key: "pet.id", sensitivity: "public" },
  { key: "pet.name", sensitivity: "sitter-safe" },
  { key: "pet.species", sensitivity: "sitter-safe" },
  { key: "pet.breed", sensitivity: "sitter-safe" },
  { key: "pet.sex", sensitivity: "public" },
  { key: "pet.birthDate", sensitivity: "public" },
  { key: "pet.birthDateIsEstimated", sensitivity: "public" },
  { key: "pet.microchipNumber", sensitivity: "sensitive" },
  { key: "pet.colorMarkings", sensitivity: "public" },
  { key: "pet.createdBy", sensitivity: "public" },
  { key: "pet.updatedBy", sensitivity: "public" },
  { key: "pet.createdAt", sensitivity: "public" },
  { key: "pet.updatedAt", sensitivity: "public" },
  { key: "pet.archivedAt", sensitivity: "public" },
  { key: "pet.age", sensitivity: "public" },
  { key: "pet.currentWeight", sensitivity: "sensitive" },
  { key: "pet.primaryPhoto", sensitivity: "public" },
  { key: "pet.counts", sensitivity: "public" },
  // pet_weight_entries
  { key: "weight.id", sensitivity: "public" },
  { key: "weight.petId", sensitivity: "public" },
  { key: "weight.measuredOn", sensitivity: "sensitive" },
  { key: "weight.value", sensitivity: "sensitive" },
  { key: "weight.unit", sensitivity: "sensitive" },
  { key: "weight.notes", sensitivity: "sensitive" },
  { key: "weight.createdBy", sensitivity: "public" },
  { key: "weight.updatedBy", sensitivity: "public" },
  { key: "weight.createdAt", sensitivity: "public" },
  { key: "weight.updatedAt", sensitivity: "public" },
  { key: "weight.archivedAt", sensitivity: "public" },
  { key: "weight.normalizedGrams", sensitivity: "sensitive" },
  // pet_health_records
  { key: "healthRecord.id", sensitivity: "public" },
  { key: "healthRecord.petId", sensitivity: "public" },
  { key: "healthRecord.procedureType", sensitivity: "sensitive" },
  { key: "healthRecord.procedureName", sensitivity: "sensitive" },
  { key: "healthRecord.performedOn", sensitivity: "sensitive" },
  { key: "healthRecord.vetName", sensitivity: "sensitive" },
  { key: "healthRecord.clinicName", sensitivity: "sensitive" },
  { key: "healthRecord.notes", sensitivity: "sensitive" },
  { key: "healthRecord.createdBy", sensitivity: "public" },
  { key: "healthRecord.updatedBy", sensitivity: "public" },
  { key: "healthRecord.createdAt", sensitivity: "public" },
  { key: "healthRecord.updatedAt", sensitivity: "public" },
  { key: "healthRecord.archivedAt", sensitivity: "public" },
  { key: "healthRecord.fileCount", sensitivity: "public" },
  // pet_vaccinations
  { key: "vaccination.id", sensitivity: "public" },
  { key: "vaccination.petId", sensitivity: "public" },
  { key: "vaccination.vaccineName", sensitivity: "sensitive" },
  { key: "vaccination.administeredOn", sensitivity: "sensitive" },
  { key: "vaccination.dueOn", sensitivity: "sensitive" },
  { key: "vaccination.administeredBy", sensitivity: "sensitive" },
  { key: "vaccination.notes", sensitivity: "sensitive" },
  { key: "vaccination.createdBy", sensitivity: "public" },
  { key: "vaccination.updatedBy", sensitivity: "public" },
  { key: "vaccination.createdAt", sensitivity: "public" },
  { key: "vaccination.updatedAt", sensitivity: "public" },
  { key: "vaccination.archivedAt", sensitivity: "public" },
  { key: "vaccination.status", sensitivity: "sensitive" },
  { key: "vaccination.daysUntilDue", sensitivity: "sensitive" },
  // pet_insurance_policies
  { key: "insurancePolicy.id", sensitivity: "public" },
  { key: "insurancePolicy.petId", sensitivity: "public" },
  { key: "insurancePolicy.provider", sensitivity: "sensitive" },
  { key: "insurancePolicy.policyNumber", sensitivity: "sensitive" },
  { key: "insurancePolicy.coverageNotes", sensitivity: "sensitive" },
  { key: "insurancePolicy.claimContact", sensitivity: "sensitive" },
  { key: "insurancePolicy.isPrimary", sensitivity: "sensitive" },
  { key: "insurancePolicy.createdBy", sensitivity: "public" },
  { key: "insurancePolicy.updatedBy", sensitivity: "public" },
  { key: "insurancePolicy.createdAt", sensitivity: "public" },
  { key: "insurancePolicy.updatedAt", sensitivity: "public" },
  { key: "insurancePolicy.archivedAt", sensitivity: "public" },
  // pet_emergency_vets
  { key: "emergencyVet.id", sensitivity: "public" },
  { key: "emergencyVet.petId", sensitivity: "public" },
  { key: "emergencyVet.clinicName", sensitivity: "sitter-safe" },
  { key: "emergencyVet.addressLine1", sensitivity: "sitter-safe" },
  { key: "emergencyVet.addressLine2", sensitivity: "sitter-safe" },
  { key: "emergencyVet.city", sensitivity: "sitter-safe" },
  { key: "emergencyVet.region", sensitivity: "sitter-safe" },
  { key: "emergencyVet.postalCode", sensitivity: "sitter-safe" },
  { key: "emergencyVet.country", sensitivity: "sitter-safe" },
  { key: "emergencyVet.phone", sensitivity: "sitter-safe" },
  { key: "emergencyVet.hours", sensitivity: "sitter-safe" },
  { key: "emergencyVet.directions", sensitivity: "sitter-safe" },
  { key: "emergencyVet.isPrimary", sensitivity: "public" },
  { key: "emergencyVet.createdBy", sensitivity: "public" },
  { key: "emergencyVet.updatedBy", sensitivity: "public" },
  { key: "emergencyVet.createdAt", sensitivity: "public" },
  { key: "emergencyVet.updatedAt", sensitivity: "public" },
  { key: "emergencyVet.archivedAt", sensitivity: "public" },
  // pet_handling_instructions
  { key: "handlingInstructions.id", sensitivity: "public" },
  { key: "handlingInstructions.petId", sensitivity: "public" },
  { key: "handlingInstructions.careNotes", sensitivity: "sitter-safe" },
  { key: "handlingInstructions.feedingInstructions", sensitivity: "sitter-safe" },
  { key: "handlingInstructions.medicationInstructions", sensitivity: "sitter-safe" },
  { key: "handlingInstructions.behaviorWarnings", sensitivity: "sitter-safe" },
  { key: "handlingInstructions.sitterContactRules", sensitivity: "sitter-safe" },
  { key: "handlingInstructions.ownerContactName", sensitivity: "sitter-safe" },
  { key: "handlingInstructions.ownerContactPhone", sensitivity: "sitter-safe" },
  { key: "handlingInstructions.ownerContactEmail", sensitivity: "sitter-safe" },
  { key: "handlingInstructions.backupContactName", sensitivity: "sitter-safe" },
  { key: "handlingInstructions.backupContactPhone", sensitivity: "sitter-safe" },
  { key: "handlingInstructions.createdBy", sensitivity: "public" },
  { key: "handlingInstructions.updatedBy", sensitivity: "public" },
  { key: "handlingInstructions.createdAt", sensitivity: "public" },
  { key: "handlingInstructions.updatedAt", sensitivity: "public" },
  { key: "handlingInstructions.archivedAt", sensitivity: "public" },
  // pet_files
  { key: "petFile.id", sensitivity: "public" },
  { key: "petFile.petId", sensitivity: "public" },
  { key: "petFile.healthRecordId", sensitivity: "public" },
  { key: "petFile.kind", sensitivity: "public" },
  { key: "petFile.filename", sensitivity: "sensitive" },
  { key: "petFile.caption", sensitivity: "sensitive" },
  { key: "petFile.mimeType", sensitivity: "sensitive" },
  { key: "petFile.sizeBytes", sensitivity: "public" },
  { key: "petFile.storageKey", sensitivity: "sensitive" },
  { key: "petFile.thumbnailStorageKey", sensitivity: "sensitive" },
  { key: "petFile.isPrimary", sensitivity: "public" },
  { key: "petFile.uploadedBy", sensitivity: "public" },
  { key: "petFile.createdAt", sensitivity: "public" },
  { key: "petFile.updatedAt", sensitivity: "public" },
  { key: "petFile.contentUrl", sensitivity: "public" },
  { key: "petFile.thumbnailUrl", sensitivity: "public" },
  // server metadata used only by the redacted handoff builder
  { key: "handoff.generatedAt", sensitivity: "sitter-safe" },
] as const satisfies ReadonlyArray<{ key: string; sensitivity: Sensitivity }>;

export type PetFieldKey = (typeof PET_FIELD_MANIFEST)[number]["key"];

export const PET_FIELD_SENSITIVITY: Readonly<Record<string, Sensitivity>> = Object.freeze(
  Object.fromEntries(PET_FIELD_MANIFEST.map(({ key, sensitivity }) => [key, sensitivity])),
);

export const SITTER_SAFE_FIELDS: readonly string[] = Object.freeze(
  PET_FIELD_MANIFEST.filter(({ sensitivity }) => sensitivity === "sitter-safe").map(
    ({ key }) => key,
  ),
);

export const SITTER_SAFE_FIELD_SET: ReadonlySet<string> = new Set(SITTER_SAFE_FIELDS);

export function getPetFieldSensitivity(key: string): Sensitivity | undefined {
  return PET_FIELD_SENSITIVITY[key];
}

/** Exact-match allowlist check for redacted sitter handoff output. */
export function isSitterSafeField(key: string): boolean {
  return SITTER_SAFE_FIELD_SET.has(key);
}
