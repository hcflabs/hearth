import { config } from "@/server/config";
import { computeAge, utcTodayDateOnly } from "@/lib/pets/age";
import { normalizeWeightToGrams } from "@/lib/pets/weight";
import { computeVaccinationStatus, daysUntilDue } from "@/lib/pets/vaccinations";
import type {
  HealthProcedureType,
  PetFileKind,
  PetSex,
  SittingInstructionKind,
  SittingInstructionScope,
  VaccinationStatus,
  WeightUnit,
} from "@/server/db/schema/pets";
import type {
  petEmergencyVets,
  petFiles,
  petHandlingInstructions,
  petHealthRecords,
  petInsurancePolicies,
  petSittingInstructionOverrides,
  pets,
  petVaccinations,
  petWeightEntries,
  sittingInstructions,
} from "@/server/db/schema/pets";
import { isoString, isoStringOrNull } from "./common";

export interface PetSummaryDto {
  id: string;
  name: string;
  species: string;
  breed: string | null;
  sex: PetSex;
  birthDate: string | null;
  birthDateIsEstimated: boolean;
  age: { years: number; months: number; days: number } | null;
  primaryPhoto: { fileId: string; contentUrl: string; thumbnailUrl: string | null } | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface WeightEntryDto {
  id: string;
  petId: string;
  measuredOn: string;
  value: number;
  unit: WeightUnit;
  notes: string | null;
  normalizedGrams: number;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface HealthRecordDto {
  id: string;
  petId: string;
  procedureType: HealthProcedureType;
  procedureName: string | null;
  performedOn: string;
  vetName: string | null;
  clinicName: string | null;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  fileCount: number;
}

export interface VaccinationDto {
  id: string;
  petId: string;
  vaccineName: string;
  administeredOn: string | null;
  dueOn: string | null;
  administeredBy: string | null;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  status: VaccinationStatus;
  daysUntilDue: number | null;
}

export interface InsurancePolicyDto {
  id: string;
  petId: string;
  provider: string;
  policyNumber: string;
  coverageNotes: string | null;
  claimContact: string | null;
  isPrimary: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface EmergencyVetDto {
  id: string;
  petId: string;
  clinicName: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  phone: string;
  hours: string | null;
  directions: string | null;
  isPrimary: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface HandlingInstructionsDto {
  id: string;
  petId: string;
  careNotes: string | null;
  feedingInstructions: string | null;
  medicationInstructions: string | null;
  behaviorWarnings: string | null;
  sitterContactRules: string | null;
  ownerContactName: string | null;
  ownerContactPhone: string | null;
  ownerContactEmail: string | null;
  backupContactName: string | null;
  backupContactPhone: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface SittingInstructionDto {
  id: string;
  kind: SittingInstructionKind;
  title: string;
  content: string;
  scope: SittingInstructionScope;
  petIds: string[];
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface PetSittingInstructionOverrideDto {
  id: string;
  petId: string;
  content: string;
  needsReview: boolean;
  reviewedAt: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface PetFileDto {
  id: string;
  petId: string;
  healthRecordId: string | null;
  kind: PetFileKind;
  filename: string;
  caption: string | null;
  mimeType: string;
  sizeBytes: number;
  isPrimary: boolean;
  uploadedBy: string | null;
  createdAt: string;
  updatedAt: string;
  contentUrl: string;
  thumbnailUrl: string | null;
}

export interface PetDto {
  id: string;
  name: string;
  species: string;
  breed: string | null;
  sex: PetSex;
  birthDate: string | null;
  birthDateIsEstimated: boolean;
  microchipNumber: string | null;
  colorMarkings: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  age: { years: number; months: number; days: number } | null;
  currentWeight: WeightEntryDto | null;
  primaryPhoto: { fileId: string; contentUrl: string; thumbnailUrl: string | null } | null;
  counts: {
    weightEntries: number;
    healthRecords: number;
    vaccinations: number;
    insurancePolicies: number;
    emergencyVets: number;
    files: number;
  };
}

export interface VaccinationReminderDto {
  petId: string;
  petName: string;
  vaccinationId: string;
  vaccineName: string;
  dueOn: string;
  daysUntilDue: number;
  status: "overdue" | "due_soon";
}

export function serializeWeight(row: typeof petWeightEntries.$inferSelect): WeightEntryDto {
  const value = Number(row.value);
  return {
    id: row.id,
    petId: row.petId,
    measuredOn: row.measuredOn,
    value,
    unit: row.unit,
    notes: row.notes,
    normalizedGrams: normalizeWeightToGrams(value, row.unit),
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    archivedAt: isoStringOrNull(row.archivedAt),
  };
}

export function serializeHealthRecord(
  row: typeof petHealthRecords.$inferSelect,
  fileCount: number,
): HealthRecordDto {
  return {
    id: row.id,
    petId: row.petId,
    procedureType: row.procedureType,
    procedureName: row.procedureName,
    performedOn: row.performedOn,
    vetName: row.vetName,
    clinicName: row.clinicName,
    notes: row.notes,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    archivedAt: isoStringOrNull(row.archivedAt),
    fileCount,
  };
}

export function serializeVaccination(
  row: typeof petVaccinations.$inferSelect,
  alertDays: number = config.VACCINATION_ALERT_DAYS,
): VaccinationDto {
  const today = utcTodayDateOnly();
  return {
    id: row.id,
    petId: row.petId,
    vaccineName: row.vaccineName,
    administeredOn: row.administeredOn,
    dueOn: row.dueOn,
    administeredBy: row.administeredBy,
    notes: row.notes,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    archivedAt: isoStringOrNull(row.archivedAt),
    status: computeVaccinationStatus({ dueOn: row.dueOn, today, alertDays }),
    daysUntilDue: daysUntilDue(row.dueOn, today),
  };
}

export function serializeInsurancePolicy(
  row: typeof petInsurancePolicies.$inferSelect,
): InsurancePolicyDto {
  return {
    id: row.id,
    petId: row.petId,
    provider: row.provider,
    policyNumber: row.policyNumber,
    coverageNotes: row.coverageNotes,
    claimContact: row.claimContact,
    isPrimary: row.isPrimary,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    archivedAt: isoStringOrNull(row.archivedAt),
  };
}

export function serializeEmergencyVet(
  row: typeof petEmergencyVets.$inferSelect,
): EmergencyVetDto {
  return {
    id: row.id,
    petId: row.petId,
    clinicName: row.clinicName,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    city: row.city,
    region: row.region,
    postalCode: row.postalCode,
    country: row.country,
    phone: row.phone,
    hours: row.hours,
    directions: row.directions,
    isPrimary: row.isPrimary,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    archivedAt: isoStringOrNull(row.archivedAt),
  };
}

export function serializeHandlingInstructions(
  row: typeof petHandlingInstructions.$inferSelect,
): HandlingInstructionsDto {
  return {
    id: row.id,
    petId: row.petId,
    careNotes: row.careNotes,
    feedingInstructions: row.feedingInstructions,
    medicationInstructions: row.medicationInstructions,
    behaviorWarnings: row.behaviorWarnings,
    sitterContactRules: row.sitterContactRules,
    ownerContactName: row.ownerContactName,
    ownerContactPhone: row.ownerContactPhone,
    ownerContactEmail: row.ownerContactEmail,
    backupContactName: row.backupContactName,
    backupContactPhone: row.backupContactPhone,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    archivedAt: isoStringOrNull(row.archivedAt),
  };
}

export function serializeSittingInstruction(
  row: typeof sittingInstructions.$inferSelect,
  petIds: string[],
): SittingInstructionDto {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    content: row.content,
    scope: row.scope,
    petIds: row.scope === "selected_pets" ? petIds : [],
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    archivedAt: isoStringOrNull(row.archivedAt),
  };
}

export function serializePetSittingInstructionOverride(
  row: typeof petSittingInstructionOverrides.$inferSelect,
): PetSittingInstructionOverrideDto {
  return {
    id: row.id,
    petId: row.petId,
    content: row.content,
    needsReview: row.needsReview,
    reviewedAt: isoStringOrNull(row.reviewedAt),
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    archivedAt: isoStringOrNull(row.archivedAt),
  };
}

export function petFileUrls(petId: string, fileId: string) {
  return {
    contentUrl: `/api/v1/pets/${petId}/files/${fileId}/content`,
    thumbnailUrl: null as string | null,
  };
}

export function serializePetFile(row: typeof petFiles.$inferSelect): PetFileDto {
  return {
    id: row.id,
    petId: row.petId,
    healthRecordId: row.healthRecordId,
    kind: row.kind,
    filename: row.filename,
    caption: row.caption,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    isPrimary: row.isPrimary,
    uploadedBy: row.uploadedBy,
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    contentUrl: `/api/v1/pets/${row.petId}/files/${row.id}/content`,
    thumbnailUrl: row.thumbnailStorageKey
      ? `/api/v1/pets/${row.petId}/files/${row.id}/thumbnail`
      : null,
  };
}

export function serializePrimaryPhoto(
  row: typeof petFiles.$inferSelect | null,
): { fileId: string; contentUrl: string; thumbnailUrl: string | null } | null {
  if (!row) return null;
  return {
    fileId: row.id,
    contentUrl: `/api/v1/pets/${row.petId}/files/${row.id}/content`,
    thumbnailUrl: row.thumbnailStorageKey
      ? `/api/v1/pets/${row.petId}/files/${row.id}/thumbnail`
      : null,
  };
}

export function serializePetSummary(
  row: typeof pets.$inferSelect,
  primaryPhoto: typeof petFiles.$inferSelect | null,
): PetSummaryDto {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    breed: row.breed,
    sex: row.sex,
    birthDate: row.birthDate,
    birthDateIsEstimated: row.birthDateIsEstimated,
    age: computeAge(row.birthDate),
    primaryPhoto: serializePrimaryPhoto(primaryPhoto),
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    archivedAt: isoStringOrNull(row.archivedAt),
  };
}

export function serializePet(
  row: typeof pets.$inferSelect,
  input: {
    currentWeight: WeightEntryDto | null;
    primaryPhoto: typeof petFiles.$inferSelect | null;
    counts: PetDto["counts"];
  },
): PetDto {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    breed: row.breed,
    sex: row.sex,
    birthDate: row.birthDate,
    birthDateIsEstimated: row.birthDateIsEstimated,
    microchipNumber: row.microchipNumber,
    colorMarkings: row.colorMarkings,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: isoString(row.createdAt),
    updatedAt: isoString(row.updatedAt),
    archivedAt: isoStringOrNull(row.archivedAt),
    age: computeAge(row.birthDate),
    currentWeight: input.currentWeight,
    primaryPhoto: serializePrimaryPhoto(input.primaryPhoto),
    counts: input.counts,
  };
}
