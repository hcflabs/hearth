export type Sensitivity = "public" | "sitter-safe" | "sensitive";

export type PetSex = "male" | "female" | "unknown";

export type WeightUnit = "g" | "kg" | "oz" | "lb";

export type HealthProcedureType =
  | "checkup"
  | "vaccination"
  | "surgery"
  | "dental"
  | "injury"
  | "illness"
  | "allergy"
  | "parasite_treatment"
  | "lab_test"
  | "imaging"
  | "hospitalization"
  | "other";

export type PetFileKind = "photo" | "document" | "medical_record" | "insurance" | "other";

export type VaccinationStatus = "overdue" | "due_soon" | "ok";

export interface PetAge {
  years: number;
  months: number;
  days: number;
}

export interface PetPhoto {
  fileId: string;
  contentUrl: string;
  thumbnailUrl: string | null;
}

export interface PetCounts {
  weightEntries: number;
  healthRecords: number;
  vaccinations: number;
  insurancePolicies: number;
  emergencyVets: number;
  files: number;
}

export interface WeightEntry {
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

export interface PetSummary {
  id: string;
  name: string;
  species: string;
  breed: string | null;
  sex: PetSex;
  birthDate: string | null;
  birthDateIsEstimated: boolean;
  age: PetAge | null;
  primaryPhoto: PetPhoto | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface Pet extends PetSummary {
  microchipNumber: string | null;
  colorMarkings: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  currentWeight: WeightEntry | null;
  counts: PetCounts;
}

export interface HealthRecord {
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
  files?: PetFile[];
}

export interface Vaccination {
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

export interface InsurancePolicy {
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

export interface EmergencyVet {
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

export interface HandlingInstructions {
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

export interface PetFile {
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

export interface VaccinationReminder {
  petId: string;
  petName: string;
  vaccinationId: string;
  vaccineName: string;
  dueOn: string;
  daysUntilDue: number;
  status: "overdue" | "due_soon";
}

export interface PetListResponse {
  pets: PetSummary[];
  total: number;
  page: number;
  limit: number;
}

export interface PetDetailResponse {
  pet: Pet;
}

export interface WeightListResponse {
  weights: WeightEntry[];
  total: number;
  page: number;
  limit: number;
  currentWeight: WeightEntry | null;
}

export interface HealthRecordListResponse {
  healthRecords: HealthRecord[];
  total: number;
  page: number;
  limit: number;
}

export interface VaccinationListResponse {
  vaccinations: Vaccination[];
  total: number;
  page: number;
  limit: number;
}

export interface InsuranceListResponse {
  insurancePolicies: InsurancePolicy[];
  total: number;
  page: number;
  limit: number;
}

export interface EmergencyVetListResponse {
  emergencyVets: EmergencyVet[];
  total: number;
  page: number;
  limit: number;
}

export interface SitterHandoff {
  pet: {
    name: string;
    species: string;
    breed: string | null;
  };
  care: {
    careNotes: string | null;
    feedingInstructions: string | null;
    medicationInstructions: string | null;
    behaviorWarnings: string | null;
    sitterContactRules: string | null;
  };
  ownerContact: {
    name: string | null;
    phone: string | null;
    email: string | null;
    backupName: string | null;
    backupPhone: string | null;
  };
  emergencyVet: {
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
  } | null;
  generatedAt: string;
}

export interface SitterHandoffResponse {
  handoff: SitterHandoff;
}

export interface SitterHandoffEmailInput {
  to: string;
  subject?: string;
  message?: string;
}

export interface SitterHandoffEmailResponse {
  ok: true;
  to: string;
}

export interface HandlingInstructionsResponse {
  handlingInstructions: HandlingInstructions | null;
}

export type SittingInstructionKind = "house_sitting" | "pet_sitting";

export type SittingInstructionScope = "all_pets" | "selected_pets";

export interface SittingInstruction {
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

export interface SittingInstructionListResponse {
  sittingInstructions: SittingInstruction[];
  total: number;
  page: number;
  limit: number;
}

export interface SittingInstructionResponse {
  sittingInstruction: SittingInstruction;
}

export interface SittingInstructionWriteInput {
  kind: SittingInstructionKind;
  title: string;
  content: string;
  scope?: SittingInstructionScope;
  petIds?: string[];
}

export interface PetSittingInstructionOverride {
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

export interface PetSittingInstructionsResponse {
  sittingInstructions: SittingInstruction[];
  override: PetSittingInstructionOverride | null;
}

export interface PetSittingInstructionOverrideResponse {
  override: PetSittingInstructionOverride | null;
}

export interface PetFileListResponse {
  files: PetFile[];
  total: number;
  page: number;
  limit: number;
}

export interface PetWriteInput {
  name: string;
  species: string;
  breed?: string | null;
  sex?: PetSex;
  birthDate?: string | null;
  birthDateIsEstimated?: boolean;
  microchipNumber?: string | null;
  colorMarkings?: string | null;
}

export interface WeightWriteInput {
  measuredOn: string;
  value: number;
  unit: WeightUnit;
  notes?: string | null;
}

export interface HealthRecordWriteInput {
  procedureType: HealthProcedureType;
  procedureName?: string | null;
  performedOn: string;
  vetName?: string | null;
  clinicName?: string | null;
  notes?: string | null;
}

export interface VaccinationWriteInput {
  vaccineName: string;
  administeredOn?: string | null;
  dueOn?: string | null;
  administeredBy?: string | null;
  notes?: string | null;
}

export interface InsuranceWriteInput {
  provider: string;
  policyNumber: string;
  coverageNotes?: string | null;
  claimContact?: string | null;
  isPrimary?: boolean;
}

export interface EmergencyVetWriteInput {
  clinicName: string;
  phone: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  hours?: string | null;
  directions?: string | null;
  isPrimary?: boolean;
}

export type HandlingInstructionsWriteInput = Partial<
  Pick<
    HandlingInstructions,
    | "careNotes"
    | "feedingInstructions"
    | "medicationInstructions"
    | "behaviorWarnings"
    | "sitterContactRules"
    | "ownerContactName"
    | "ownerContactPhone"
    | "ownerContactEmail"
    | "backupContactName"
    | "backupContactPhone"
  >
>;
