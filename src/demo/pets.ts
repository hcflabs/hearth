import { DEMO_ADMIN, DEMO_PET_IDS } from "@/demo/constants";
import {
  buildSitterHandoff,
  renderSitterHandoffHtml,
  renderSitterHandoffText,
  sitterHandoffFileName,
  type SitterHandoff,
} from "@/lib/pets/sitterHandoff";
import { renderSimplePdf } from "@/lib/simple-pdf";
import {
  buildSittingInstructionsDocument,
  sittingInstructionsDocumentLines,
  sittingInstructionsPdfFileName,
} from "@/lib/sitting-instructions-document";
import type {
  EmergencyVet,
  HandlingInstructions,
  HealthProcedureType,
  HealthRecord,
  HealthRecordListResponse,
  InsuranceListResponse,
  InsurancePolicy,
  Pet,
  PetCounts,
  PetFile,
  PetFileKind,
  PetFileListResponse,
  PetListResponse,
  PetPhoto,
  PetSex,
  PetSittingInstructionOverride,
  PetSummary,
  SittingInstruction,
  SittingInstructionKind,
  SittingInstructionScope,
  Vaccination,
  VaccinationListResponse,
  VaccinationReminder,
  VaccinationStatus,
  WeightEntry,
  WeightListResponse,
  WeightUnit,
} from "@/lib/pets-ui/types";

/**
 * Browser-side pet fixtures for the static demo build. Shapes mirror the
 * normative API contract exactly and never include storage keys or extra
 * handoff fields. State is in-memory and resets on reload.
 */

type Json = Record<string, unknown>;

type DemoPetRecord = Omit<Pet, "age" | "primaryPhoto" | "currentWeight" | "counts">;
type DemoWeightRecord = Omit<WeightEntry, "normalizedGrams">;
type DemoHealthRecord = Omit<HealthRecord, "fileCount" | "files">;
type DemoVaccinationRecord = Omit<Vaccination, "status" | "daysUntilDue">;
type DemoFileRecord = Omit<PetFile, "contentUrl" | "thumbnailUrl">;

interface DemoStore {
  pets: DemoPetRecord[];
  weights: DemoWeightRecord[];
  healthRecords: DemoHealthRecord[];
  vaccinations: DemoVaccinationRecord[];
  insurance: InsurancePolicy[];
  emergencyVets: EmergencyVet[];
  handling: HandlingInstructions[];
  sittingInstructions: SittingInstruction[];
  sittingOverrides: PetSittingInstructionOverride[];
  files: DemoFileRecord[];
}

const SEXES: PetSex[] = ["male", "female", "unknown"];
const WEIGHT_UNITS: WeightUnit[] = ["g", "kg", "oz", "lb"];
const PROCEDURE_TYPES: HealthProcedureType[] = [
  "checkup",
  "vaccination",
  "surgery",
  "dental",
  "injury",
  "illness",
  "allergy",
  "parasite_treatment",
  "lab_test",
  "imaging",
  "hospitalization",
  "other",
];
const FILE_KINDS: PetFileKind[] = ["photo", "document", "medical_record", "insurance", "other"];
const ALLOWED_MIME = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/json",
];
const IMAGE_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const ALERT_DAYS = 30;

const PLACEHOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360"><rect width="480" height="360" fill="#f3e7d7"/><text x="240" y="190" text-anchor="middle" font-family="Georgia, serif" font-size="24" fill="#6b5a48">Hearth demo pet file</text></svg>`;

let idCounter = 0;
function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  idCounter += 1;
  return `90000000-0000-4000-8000-${String(idCounter).padStart(12, "0")}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function todayDateOnly(): string {
  return new Date().toISOString().slice(0, 10);
}

function dateOnly(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function daysUntil(date: string): number {
  const target = Date.parse(`${date}T00:00:00Z`);
  const today = Date.parse(`${todayDateOnly()}T00:00:00Z`);
  return Math.round((target - today) / 86400000);
}

function normalizeGrams(value: number, unit: WeightUnit): number {
  const factor =
    unit === "g" ? 1 : unit === "kg" ? 1000 : unit === "oz" ? 28.349523125 : 453.59237;
  return Math.round(value * factor * 1000) / 1000;
}

function deriveAge(birthDate: string | null): Pet["age"] {
  if (!birthDate) return null;
  const birth = new Date(`${birthDate}T00:00:00Z`);
  const today = new Date(`${todayDateOnly()}T00:00:00Z`);
  if (Number.isNaN(birth.getTime()) || birth > today) {
    return { years: 0, months: 0, days: 0 };
  }
  let years = today.getUTCFullYear() - birth.getUTCFullYear();
  let months = today.getUTCMonth() - birth.getUTCMonth();
  let days = today.getUTCDate() - birth.getUTCDate();
  if (days < 0) {
    months -= 1;
    const previousMonthDays = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0),
    ).getUTCDate();
    days += previousMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years: Math.max(0, years), months: Math.max(0, months), days: Math.max(0, days) };
}

function vaccinationStatus(dueOn: string | null): { status: VaccinationStatus; daysUntilDue: number | null } {
  if (!dueOn) return { status: "ok", daysUntilDue: null };
  const difference = daysUntil(dueOn);
  if (difference < 0) return { status: "overdue", daysUntilDue: difference };
  if (difference <= ALERT_DAYS) return { status: "due_soon", daysUntilDue: difference };
  return { status: "ok", daysUntilDue: difference };
}

function contentTypeForFile(file: Pick<PetFile, "mimeType">): "inline" | "attachment" {
  const inline = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf", "text/plain", "text/csv", "application/json"];
  return inline.includes(file.mimeType) ? "inline" : "attachment";
}

function createSeedStore(): DemoStore {
  const created = nowIso();
  const firstPet = DEMO_PET_IDS[0];
  const secondPet = DEMO_PET_IDS[1];
  const health1 = "91000000-0000-4000-8000-000000000101";
  const health2 = "91000000-0000-4000-8000-000000000102";
  const health3 = "91000000-0000-4000-8000-000000000201";

  const store: DemoStore = {
    pets: [
      {
        id: firstPet,
        name: "Biscuit",
        species: "dog",
        breed: "Labrador Retriever",
        sex: "male",
        birthDate: dateOnly(-365 * 6 - 40),
        birthDateIsEstimated: true,
        microchipNumber: "985112345678903",
        colorMarkings: "Golden coat, white chest",
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: secondPet,
        name: "Mochi",
        species: "cat",
        breed: "Domestic Shorthair",
        sex: "female",
        birthDate: dateOnly(-365 * 2 - 80),
        birthDateIsEstimated: false,
        microchipNumber: null,
        colorMarkings: "Grey tabby with white paws",
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
    ],
    weights: [
      {
        id: "92000000-0000-4000-8000-000000000001",
        petId: firstPet,
        measuredOn: dateOnly(-60),
        value: 27.2,
        unit: "kg",
        notes: "Home scale",
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: "92000000-0000-4000-8000-000000000002",
        petId: firstPet,
        measuredOn: dateOnly(-30),
        value: 28.1,
        unit: "kg",
        notes: "After starting the new food",
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: "92000000-0000-4000-8000-000000000003",
        petId: firstPet,
        measuredOn: dateOnly(-7),
        value: 28.4,
        unit: "kg",
        notes: "Vet visit",
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: "92000000-0000-4000-8000-000000000004",
        petId: secondPet,
        measuredOn: dateOnly(-14),
        value: 4.2,
        unit: "kg",
        notes: null,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
    ],
    healthRecords: [
      {
        id: health1,
        petId: firstPet,
        procedureType: "checkup",
        procedureName: "Annual wellness exam",
        performedOn: dateOnly(-45),
        vetName: "Dr. Alvarez",
        clinicName: "Riverbend Animal Clinic",
        notes: "Healthy coat and heart. Discussed joint supplements.",
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: health2,
        petId: firstPet,
        procedureType: "dental",
        procedureName: "Dental cleaning",
        performedOn: dateOnly(-180),
        vetName: "Dr. Alvarez",
        clinicName: "Riverbend Animal Clinic",
        notes: null,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: health3,
        petId: secondPet,
        procedureType: "surgery",
        procedureName: "Spay",
        performedOn: dateOnly(-500),
        vetName: "Dr. Nguyen",
        clinicName: "Cedar Grove Vets",
        notes: "Recovered well.",
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
    ],
    vaccinations: [
      {
        id: "93000000-0000-4000-8000-000000000001",
        petId: firstPet,
        vaccineName: "Rabies",
        administeredOn: dateOnly(-300),
        dueOn: dateOnly(20),
        administeredBy: "Riverbend Animal Clinic",
        notes: "3-year booster.",
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: "93000000-0000-4000-8000-000000000002",
        petId: firstPet,
        vaccineName: "DHPP",
        administeredOn: dateOnly(-300),
        dueOn: dateOnly(90),
        administeredBy: "Riverbend Animal Clinic",
        notes: null,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: "93000000-0000-4000-8000-000000000003",
        petId: firstPet,
        vaccineName: "Bordetella",
        administeredOn: dateOnly(-400),
        dueOn: dateOnly(-5),
        administeredBy: "Riverbend Animal Clinic",
        notes: "Needs a booster.",
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: "93000000-0000-4000-8000-000000000004",
        petId: secondPet,
        vaccineName: "FVRCP",
        administeredOn: dateOnly(-320),
        dueOn: dateOnly(12),
        administeredBy: "Cedar Grove Vets",
        notes: null,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
    ],
    insurance: [
      {
        id: "94000000-0000-4000-8000-000000000001",
        petId: firstPet,
        provider: "PawGuard",
        policyNumber: "PG-482193",
        coverageNotes: "Accident and illness, $250 deductible.",
        claimContact: "claims@pawguard.example",
        isPrimary: true,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
    ],
    emergencyVets: [
      {
        id: "95000000-0000-4000-8000-000000000001",
        petId: firstPet,
        clinicName: "Riverbend Emergency Animal Hospital",
        addressLine1: "4100 River Road",
        addressLine2: null,
        city: "Springfield",
        region: "OR",
        postalCode: "97477",
        country: "USA",
        phone: "+1-555-0142",
        hours: "Open 24 hours",
        directions: "Take exit 12 and follow signs for Riverbend.",
        isPrimary: true,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: "95000000-0000-4000-8000-000000000002",
        petId: secondPet,
        clinicName: "Cedar Grove Emergency",
        addressLine1: "88 Cedar Lane",
        addressLine2: null,
        city: "Springfield",
        region: "OR",
        postalCode: "97477",
        country: "USA",
        phone: "+1-555-0188",
        hours: "Open 24 hours",
        directions: null,
        isPrimary: true,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
    ],
    handling: [
      {
        id: "96000000-0000-4000-8000-000000000001",
        petId: firstPet,
        careNotes: "Loves a slow morning walk. Keep water fresh all day.",
        feedingInstructions: "One cup of kibble twice a day. No table scraps.",
        medicationInstructions: "Joint supplement with breakfast.",
        behaviorWarnings: "Nervous around bicycles; keep a firm grip on the leash.",
        sitterContactRules: "Text Maya if Biscuit skips a meal or seems unsteady.",
        ownerContactName: "Maya Chen",
        ownerContactPhone: "+1-555-0100",
        ownerContactEmail: "maya@hearth.demo",
        backupContactName: "Sam Rivera",
        backupContactPhone: "+1-555-0101",
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: "96000000-0000-4000-8000-000000000002",
        petId: secondPet,
        careNotes: "Quiet indoor cat. Likes a sunny windowsill.",
        feedingInstructions: "Two small wet-food servings a day.",
        medicationInstructions: null,
        behaviorWarnings: "Will hide under the bed with new people. Be patient.",
        sitterContactRules: "Call Maya if Mochi hasn't eaten by bedtime.",
        ownerContactName: "Maya Chen",
        ownerContactPhone: "+1-555-0100",
        ownerContactEmail: "maya@hearth.demo",
        backupContactName: null,
        backupContactPhone: null,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
    ],
    sittingInstructions: [
      {
        id: "98000000-0000-4000-8000-000000000001",
        kind: "house_sitting",
        title: "While you're away",
        content:
          "Keep the doors locked and the porch light on at night. Bins go out Tuesday evening. The spare key stays with Sam.",
        scope: "all_pets",
        petIds: [],
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
      {
        id: "98000000-0000-4000-8000-000000000002",
        kind: "pet_sitting",
        title: "Daily pet routine",
        content:
          "Fresh water at all times. Morning and evening meals as listed on each pet's page. Call Maya right away if a pet skips a meal.",
        scope: "all_pets",
        petIds: [],
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
    ],
    sittingOverrides: [
      {
        id: "99000000-0000-4000-8000-000000000001",
        petId: firstPet,
        content:
          "Care notes: Loves a slow morning walk. Keep water fresh all day.\n\nFeeding instructions: One cup of kibble twice a day. No table scraps.\n\nBehavior warnings: Nervous around bicycles; keep a firm grip on the leash.",
        needsReview: true,
        reviewedAt: null,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      },
    ],
    files: [
      {
        id: "97000000-0000-4000-8000-000000000001",
        petId: firstPet,
        healthRecordId: null,
        kind: "photo",
        filename: "biscuit-profile.jpg",
        caption: "Biscuit on the back porch",
        mimeType: "image/jpeg",
        sizeBytes: 48200,
        isPrimary: true,
        uploadedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: "97000000-0000-4000-8000-000000000002",
        petId: firstPet,
        healthRecordId: health1,
        kind: "medical_record",
        filename: "wellness-exam-notes.pdf",
        caption: "Annual exam summary",
        mimeType: "application/pdf",
        sizeBytes: 128000,
        isPrimary: false,
        uploadedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: "97000000-0000-4000-8000-000000000003",
        petId: secondPet,
        healthRecordId: null,
        kind: "photo",
        filename: "mochi-profile.jpg",
        caption: "Mochi on the windowsill",
        mimeType: "image/jpeg",
        sizeBytes: 51200,
        isPrimary: true,
        uploadedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
      },
    ],
  };
  return store;
}

let store: DemoStore | null = null;

function getStore(): DemoStore {
  if (!store) store = createSeedStore();
  return store;
}

function json(body: unknown, status = 200, contentType = "application/json"): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": contentType, "x-request-id": "demo-pet-request" },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  issues?: Record<string, string[]>,
): Response {
  return json(
    {
      error: {
        code,
        message,
        ...(issues && Object.keys(issues).length > 0 ? { issues, details: issues } : {}),
      },
    },
    status,
  );
}

function conflictArchived(): Response {
  return errorResponse(409, "conflict", "This pet is archived. It's read-only.");
}

function notFound(): Response {
  return errorResponse(404, "not_found", "We couldn't find that.");
}

function badRequest(message = "Please check the highlighted fields.", issues?: Record<string, string[]>): Response {
  return errorResponse(400, "validation_error", message, issues);
}

function queryNumber(search: URLSearchParams, key: string, fallback: number): number {
  const raw = search.get(key);
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function clampLimit(raw: number, fallback: number): number {
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(200, Math.max(1, Math.trunc(raw)));
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function has(body: Json, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === "string" && (options as readonly string[]).includes(value);
}

function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isFutureDate(value: string): boolean {
  return value > todayDateOnly();
}

function fileContentUrl(petId: string, fileId: string): string {
  return `/api/v1/pets/${petId}/files/${fileId}/content`;
}

function serializeFile(record: DemoFileRecord): PetFile {
  return {
    ...record,
    contentUrl: fileContentUrl(record.petId, record.id),
    thumbnailUrl: IMAGE_MIME.includes(record.mimeType)
      ? `/api/v1/pets/${record.petId}/files/${record.id}/thumbnail`
      : null,
  };
}

function findFileForPet(petId: string, fileId: string): DemoFileRecord | undefined {
  return getStore().files.find((file) => file.petId === petId && file.id === fileId);
}

function findPet(petId: string): DemoPetRecord | undefined {
  return getStore().pets.find((pet) => pet.id === petId);
}

function buildDemoSitterHandoff(pet: DemoPetRecord): SitterHandoff {
  const current = getStore();
  const handling =
    current.handling.find((item) => item.petId === pet.id && item.archivedAt === null) ?? null;
  const vet =
    current.emergencyVets.find(
      (item) => item.petId === pet.id && item.archivedAt === null && item.isPrimary,
    ) ?? null;

  return buildSitterHandoff({
    pet: { name: pet.name, species: pet.species, breed: pet.breed },
    handlingInstructions: handling
      ? {
          careNotes: handling.careNotes,
          feedingInstructions: handling.feedingInstructions,
          medicationInstructions: handling.medicationInstructions,
          behaviorWarnings: handling.behaviorWarnings,
          sitterContactRules: handling.sitterContactRules,
          ownerContactName: handling.ownerContactName,
          ownerContactPhone: handling.ownerContactPhone,
          ownerContactEmail: handling.ownerContactEmail,
          backupContactName: handling.backupContactName,
          backupContactPhone: handling.backupContactPhone,
        }
      : null,
    emergencyVet: vet
      ? {
          clinicName: vet.clinicName,
          addressLine1: vet.addressLine1,
          addressLine2: vet.addressLine2,
          city: vet.city,
          region: vet.region,
          postalCode: vet.postalCode,
          country: vet.country,
          phone: vet.phone,
          hours: vet.hours,
          directions: vet.directions,
        }
      : null,
    generatedAt: nowIso(),
  });
}

function handoffFileResponse(
  body: string,
  contentType: string,
  dispositionType: "inline" | "attachment",
  filename: string,
): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": contentType,
      "content-disposition": `${dispositionType}; filename="${filename}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-request-id": "demo-pet-request",
    },
  });
}

function primaryPhotoFor(petId: string): PetPhoto | null {
  const file = getStore().files.find(
    (item) => item.petId === petId && item.healthRecordId === null && item.kind === "photo" && item.isPrimary,
  );
  if (!file) return null;
  return {
    fileId: file.id,
    contentUrl: fileContentUrl(petId, file.id),
    thumbnailUrl: IMAGE_MIME.includes(file.mimeType) ? `/api/v1/pets/${petId}/files/${file.id}/thumbnail` : null,
  };
}

function latestWeightFor(petId: string): WeightEntry | null {
  const active = getStore()
    .weights.filter((item) => item.petId === petId && !item.archivedAt)
    .sort((a, b) => compareDesc(a.measuredOn, b.measuredOn) || compareDesc(a.createdAt, b.createdAt) || compareDesc(a.id, b.id));
  return active[0] ? serializeWeight(active[0]) : null;
}

function compareDesc(a: string, b: string): number {
  return b.localeCompare(a);
}

function serializeWeight(record: DemoWeightRecord): WeightEntry {
  return { ...record, normalizedGrams: normalizeGrams(record.value, record.unit) };
}

function serializeHealthRecord(record: DemoHealthRecord): HealthRecord {
  const files = getStore().files.filter((file) => file.healthRecordId === record.id).map(serializeFile);
  const { ...rest } = record;
  return { ...rest, fileCount: files.length };
}

function healthRecordDetail(record: DemoHealthRecord): Response {
  const files = getStore()
    .files.filter((file) => file.healthRecordId === record.id)
    .sort(compareFiles)
    .map(serializeFile);
  return json({ healthRecord: serializeHealthRecord(record), files });
}

function serializeVaccination(record: DemoVaccinationRecord): Vaccination {
  return { ...record, ...vaccinationStatus(record.dueOn) };
}

function countsFor(petId: string): PetCounts {
  const current = getStore();
  return {
    weightEntries: current.weights.filter((item) => item.petId === petId && !item.archivedAt).length,
    healthRecords: current.healthRecords.filter((item) => item.petId === petId && !item.archivedAt).length,
    vaccinations: current.vaccinations.filter((item) => item.petId === petId && !item.archivedAt).length,
    insurancePolicies: current.insurance.filter((item) => item.petId === petId && !item.archivedAt).length,
    emergencyVets: current.emergencyVets.filter((item) => item.petId === petId && !item.archivedAt).length,
    files: current.files.filter((item) => item.petId === petId).length,
  };
}

function toPetSummary(record: DemoPetRecord): PetSummary {
  return {
    id: record.id,
    name: record.name,
    species: record.species,
    breed: record.breed,
    sex: record.sex,
    birthDate: record.birthDate,
    birthDateIsEstimated: record.birthDateIsEstimated,
    age: deriveAge(record.birthDate),
    primaryPhoto: primaryPhotoFor(record.id),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    archivedAt: record.archivedAt,
  };
}

function toPetDetail(record: DemoPetRecord): Pet {
  return {
    ...toPetSummary(record),
    microchipNumber: record.microchipNumber,
    colorMarkings: record.colorMarkings,
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    currentWeight: latestWeightFor(record.id),
    counts: countsFor(record.id),
  };
}

function compareFiles(a: DemoFileRecord, b: DemoFileRecord): number {
  if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
  const byCreated = compareDesc(a.createdAt, b.createdAt);
  if (byCreated !== 0) return byCreated;
  return compareDesc(a.id, b.id);
}

function validatePetBody(body: Json, create: boolean): Record<string, string[]> {
  const issues: Record<string, string[]> = {};
  if (create || has(body, "name")) {
    const value = typeof body.name === "string" ? body.name.trim() : "";
    if (!value) issues.name = ["Name is required."];
    else if (value.length > 80) issues.name = ["That name is a little too long."];
  }
  if (create || has(body, "species")) {
    const value = typeof body.species === "string" ? body.species.trim() : "";
    if (!value) issues.species = ["Species is required."];
    else if (value.length > 60) issues.species = ["That species is a little too long."];
  }
  if (has(body, "breed") && body.breed !== null) {
    if (typeof body.breed !== "string") issues.breed = ["Use text for breed."];
    else if (body.breed.trim().length > 120) issues.breed = ["That breed is a little too long."];
  }
  if (has(body, "sex") && !isOneOf(body.sex, SEXES)) {
    issues.sex = ["Choose male, female, or unknown."];
  }
  if (has(body, "birthDate") && body.birthDate !== null) {
    if (!isValidDateString(body.birthDate)) issues.birthDate = ["Use a date like 2026-01-31."];
    else if (isFutureDate(body.birthDate)) issues.birthDate = ["That date can't be in the future."];
  }
  if (has(body, "microchipNumber") && body.microchipNumber !== null && body.microchipNumber !== "") {
    const value = typeof body.microchipNumber === "string" ? body.microchipNumber.trim() : "";
    if (!/^[A-Za-z0-9-]+$/.test(value)) issues.microchipNumber = ["Use letters, numbers, and dashes only."];
    else if (value.length < 5 || value.length > 64) issues.microchipNumber = ["A microchip number needs 5 to 64 characters."];
  }
  if (has(body, "colorMarkings") && body.colorMarkings !== null) {
    if (typeof body.colorMarkings !== "string") issues.colorMarkings = ["Use text for markings."];
    else if (body.colorMarkings.trim().length > 200) issues.colorMarkings = ["That is a little too long."];
  }
  return issues;
}

function parsePetWrite(body: Json): {
  name?: string;
  species?: string;
  breed?: string | null;
  sex?: PetSex;
  birthDate?: string | null;
  birthDateIsEstimated?: boolean;
  microchipNumber?: string | null;
  colorMarkings?: string | null;
} {
  const result: ReturnType<typeof parsePetWrite> = {};
  if (has(body, "name")) result.name = asString(body.name).trim();
  if (has(body, "species")) result.species = asString(body.species).trim();
  if (has(body, "breed")) result.breed = optionalText(body.breed);
  if (has(body, "sex") && isOneOf(body.sex, SEXES)) result.sex = body.sex;
  if (has(body, "birthDate")) result.birthDate = optionalText(body.birthDate);
  if (has(body, "birthDateIsEstimated")) result.birthDateIsEstimated = Boolean(body.birthDateIsEstimated);
  if (has(body, "microchipNumber")) result.microchipNumber = optionalText(body.microchipNumber);
  if (has(body, "colorMarkings")) result.colorMarkings = optionalText(body.colorMarkings);
  return result;
}

function normalizePrimary<T extends { id: string; isPrimary: boolean; archivedAt: string | null; createdAt: string }>(
  records: T[],
  preferredId?: string,
  demotedId?: string,
): void {
  const active = records
    .filter((record) => record.archivedAt === null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  if (active.length === 0) return;
  let primary: T | undefined;
  if (preferredId) {
    primary = active.find((record) => record.id === preferredId);
  }
  if (!primary && demotedId) {
    const others = active.filter((record) => record.id !== demotedId);
    primary = others.find((record) => record.isPrimary) ?? others[0];
  }
  if (!primary) primary = active.find((record) => record.isPrimary);
  if (!primary) primary = active[0];
  for (const record of records) {
    record.isPrimary = record.id === primary?.id;
  }
}

function listResponse<T>(items: T[], search: URLSearchParams, fallbackLimit: number): {
  items: T[];
  total: number;
  page: number;
  limit: number;
} {
  const page = Math.max(1, Math.trunc(queryNumber(search, "page", 1)));
  const limit = clampLimit(queryNumber(search, "limit", fallbackLimit), fallbackLimit);
  const start = (page - 1) * limit;
  return { items: items.slice(start, start + limit), total: items.length, page, limit };
}

function handleUpload(petId: string, body: Json): Response {
  const current = getStore();
  const pet = findPet(petId);
  if (!pet) return notFound();
  if (pet.archivedAt) return conflictArchived();

  const issues: Record<string, string[]> = {};
  const kind = body.kind;
  if (!isOneOf(kind, FILE_KINDS)) issues.kind = ["Choose a file type."];
  const fileMeta = body.file && typeof body.file === "object" ? (body.file as Json) : null;
  const filename = fileMeta ? optionalText(fileMeta.name) : null;
  const mimeType = fileMeta ? optionalText(fileMeta.type)?.toLowerCase().split(";")[0]?.trim() ?? null : null;
  const sizeBytes = fileMeta && typeof fileMeta.size === "number" ? fileMeta.size : 0;
  if (!filename) issues.file = ["Choose a file."];
  if (!mimeType || !ALLOWED_MIME.includes(mimeType)) issues.file = ["That file type isn't supported here."];
  else if (kind === "photo" && !IMAGE_MIME.includes(mimeType)) issues.file = ["Photos need to be an image file."];
  if (sizeBytes <= 0) issues.file = ["That file looks empty."];

  const healthRecordId = optionalText(body.healthRecordId);
  if (healthRecordId) {
    const record = current.healthRecords.find(
      (item) => item.id === healthRecordId && item.petId === petId && item.archivedAt === null,
    );
    if (!record) issues.healthRecordId = ["Choose a health record for this pet."];
  }
  const wantsPrimary = body.isPrimary === true || body.isPrimary === "true";
  if (wantsPrimary && (kind !== "photo" || healthRecordId)) {
    issues.isPrimary = ["Only a pet-level photo can be the primary profile photo."];
  }
  if (Object.keys(issues).length > 0) return badRequest(undefined, issues);

  const created = nowIso();
  if (wantsPrimary) {
    for (const file of current.files) {
      if (file.petId === petId && file.healthRecordId === null && file.kind === "photo") {
        file.isPrimary = false;
      }
    }
  }
  const record: DemoFileRecord = {
    id: newId(),
    petId,
    healthRecordId: healthRecordId ?? null,
    kind: kind as PetFileKind,
    filename: filename ?? "upload",
    caption: optionalText(body.caption),
    mimeType: mimeType ?? "application/octet-stream",
    sizeBytes,
    isPrimary: wantsPrimary,
    uploadedBy: DEMO_ADMIN.id,
    createdAt: created,
    updatedAt: created,
  };
  current.files.push(record);
  return json({ file: serializeFile(record) }, 201);
}

export function handlePetsApi(method: string, path: string, search: string, body: Json): Response | null {
  if (
    path !== "/api/v1/pets" &&
    !path.startsWith("/api/v1/pets/") &&
    path !== "/api/v1/sitting-instructions" &&
    !path.startsWith("/api/v1/sitting-instructions/")
  ) {
    return null;
  }

  const current = getStore();
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);

  // --- Pets collection ------------------------------------------------------
  if (path === "/api/v1/pets") {
    if (method === "GET") {
      const q = (params.get("q") ?? "").trim().toLowerCase();
      const species = (params.get("species") ?? "").trim().toLowerCase();
      const includeArchived = params.get("includeArchived") === "true";
      let pets = current.pets.filter((pet) => includeArchived || pet.archivedAt === null);
      if (species) pets = pets.filter((pet) => pet.species.toLowerCase() === species);
      if (q) {
        pets = pets.filter((pet) =>
          [pet.name, pet.breed ?? "", pet.species, pet.microchipNumber ?? ""].some((value) =>
            value.toLowerCase().includes(q),
          ),
        );
      }
      const sort = params.get("sort") ?? "name";
      const descending = sort.startsWith("-");
      const key = descending ? sort.slice(1) : sort;
      pets = [...pets].sort((a, b) => {
        const left = key === "createdAt" ? a.createdAt : key === "updatedAt" ? a.updatedAt : a.name;
        const right = key === "createdAt" ? b.createdAt : key === "updatedAt" ? b.updatedAt : b.name;
        return descending ? right.localeCompare(left) : left.localeCompare(right);
      });
      const paged = listResponse(pets.map(toPetSummary), params, 50);
      const result: PetListResponse = {
        pets: paged.items,
        total: paged.total,
        page: paged.page,
        limit: paged.limit,
      };
      return json(result);
    }
    if (method === "POST") {
      const issues = validatePetBody(body, true);
      if (Object.keys(issues).length > 0) return badRequest(undefined, issues);
      const parsed = parsePetWrite(body);
      const created = nowIso();
      // The static demo only pre-renders two pet detail routes, so new pets
      // reuse the last route slot (clearing its seeded records first) to keep
      // create -> detail navigation working without a server.
      const demoId =
        process.env.NEXT_PUBLIC_DEMO_MODE === "1" ? DEMO_PET_IDS[DEMO_PET_IDS.length - 1] : newId();
      if (process.env.NEXT_PUBLIC_DEMO_MODE === "1") {
        current.pets = current.pets.filter((item) => item.id !== demoId);
        current.weights = current.weights.filter((item) => item.petId !== demoId);
        current.healthRecords = current.healthRecords.filter((item) => item.petId !== demoId);
        current.vaccinations = current.vaccinations.filter((item) => item.petId !== demoId);
        current.insurance = current.insurance.filter((item) => item.petId !== demoId);
        current.emergencyVets = current.emergencyVets.filter((item) => item.petId !== demoId);
        current.handling = current.handling.filter((item) => item.petId !== demoId);
        current.sittingOverrides = current.sittingOverrides.filter((item) => item.petId !== demoId);
        for (const instruction of current.sittingInstructions) {
          instruction.petIds = instruction.petIds.filter((petId) => petId !== demoId);
        }
        current.files = current.files.filter((item) => item.petId !== demoId);
      }
      const record: DemoPetRecord = {
        id: demoId,
        name: parsed.name ?? "",
        species: parsed.species ?? "",
        breed: parsed.breed ?? null,
        sex: parsed.sex ?? "unknown",
        birthDate: parsed.birthDate ?? null,
        birthDateIsEstimated: parsed.birthDateIsEstimated ?? false,
        microchipNumber: parsed.microchipNumber ?? null,
        colorMarkings: parsed.colorMarkings ?? null,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      };
      current.pets.push(record);
      return json({ pet: toPetDetail(record) }, 201);
    }
    return null;
  }

  // --- Reminders ------------------------------------------------------------
  if (path === "/api/v1/pets/reminders" && method === "GET") {
    const withinDays = Math.min(365, Math.max(1, Math.trunc(queryNumber(params, "withinDays", ALERT_DAYS))));
    const reminders: VaccinationReminder[] = [];
    for (const vaccination of current.vaccinations) {
      if (vaccination.archivedAt || !vaccination.dueOn) continue;
      const pet = current.pets.find((item) => item.id === vaccination.petId);
      if (!pet || pet.archivedAt) continue;
      const difference = daysUntil(vaccination.dueOn);
      const status: "overdue" | "due_soon" | null =
        difference < 0 ? "overdue" : difference <= withinDays ? "due_soon" : null;
      if (!status) continue;
      reminders.push({
        petId: pet.id,
        petName: pet.name,
        vaccinationId: vaccination.id,
        vaccineName: vaccination.vaccineName,
        dueOn: vaccination.dueOn,
        daysUntilDue: difference,
        status,
      });
    }
    reminders.sort(
      (a, b) =>
        a.dueOn.localeCompare(b.dueOn) ||
        a.petName.localeCompare(b.petName) ||
        a.vaccinationId.localeCompare(b.vaccinationId),
    );
    return json({ reminders });
  }

  // --- Global sitting instructions -----------------------------------------
  if (path === "/api/v1/sitting-instructions") {
    if (method === "GET") {
      const includeArchived = params.get("includeArchived") === "true";
      const kind = params.get("kind");
      const scope = params.get("scope");
      const petId = params.get("petId");
      if (petId && !findPet(petId)) return notFound();
      let items = current.sittingInstructions.filter(
        (item) => includeArchived || item.archivedAt === null,
      );
      if (kind) items = items.filter((item) => item.kind === kind);
      if (scope) items = items.filter((item) => item.scope === scope);
      if (petId) {
        items = items.filter(
          (item) => item.scope === "all_pets" || item.petIds.includes(petId),
        );
      }
      items = [...items].sort(
        (a, b) =>
          a.kind.localeCompare(b.kind) ||
          a.createdAt.localeCompare(b.createdAt) ||
          a.id.localeCompare(b.id),
      );
      const paged = listResponse(items, params, 100);
      return json({
        sittingInstructions: paged.items,
        total: paged.total,
        page: paged.page,
        limit: paged.limit,
      });
    }
    if (method === "POST") {
      const issues: Record<string, string[]> = {};
      const kind = body.kind;
      if (!isOneOf(kind, ["house_sitting", "pet_sitting"] as const)) {
        issues.kind = ["Choose house_sitting or pet_sitting."];
      }
      const title = optionalText(body.title);
      if (!title) issues.title = ["Title is required."];
      else if (title.length > 120) issues.title = ["Title is a little too long."];
      const content = optionalText(body.content);
      if (!content) issues.content = ["Instructions are required."];
      else if (content.length > 20000) issues.content = ["Instructions are a little too long."];
      const scope = has(body, "scope") ? body.scope : "all_pets";
      if (!isOneOf(scope, ["all_pets", "selected_pets"] as const)) {
        issues.scope = ["Choose all_pets or selected_pets."];
      }
      let petIds: string[] = [];
      if (scope === "selected_pets") {
        const rawPetIds = Array.isArray(body.petIds) ? body.petIds : [];
        const candidateIds = [
          ...new Set(rawPetIds.filter((value): value is string => typeof value === "string")),
        ];
        const valid = candidateIds.filter((petId) => {
          const pet = findPet(petId);
          return Boolean(pet && pet.archivedAt === null);
        });
        if (candidateIds.length === 0) issues.petIds = ["Choose at least one pet."];
        else if (valid.length !== candidateIds.length) {
          issues.petIds = ["Choose pets that exist and aren't archived."];
        }
        petIds = valid;
      }
      if (Object.keys(issues).length > 0) return badRequest(undefined, issues);
      const timestamp = nowIso();
      const record: SittingInstruction = {
        id: newId(),
        kind: kind as SittingInstructionKind,
        title: title ?? "",
        content: content ?? "",
        scope: scope as SittingInstructionScope,
        petIds,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: timestamp,
        updatedAt: timestamp,
        archivedAt: null,
      };
      current.sittingInstructions.push(record);
      return json({ sittingInstruction: record }, 201);
    }
    return null;
  }

  // --- Sitting instructions PDF export (demo) ------------------------------
  if (path === "/api/v1/sitting-instructions/export") {
    if (method !== "GET") return null;
    const active = current.sittingInstructions.filter((item) => item.archivedAt === null);
    if (active.length === 0) {
      return errorResponse(
        404,
        "not_found",
        "There are no sitting instructions to export yet. Add house-sitting or pet-sitting instructions first.",
      );
    }
    const document = buildSittingInstructionsDocument({
      instructions: active.map((item) => ({
        kind: item.kind,
        title: item.title,
        content: item.content,
        scope: item.scope,
        petIds: item.petIds,
      })),
      pets: current.pets.map((pet) => ({
        id: pet.id,
        name: pet.name,
        species: pet.species,
        breed: pet.breed,
        archivedAt: pet.archivedAt,
      })),
      handling: current.handling.map((row) => ({
        petId: row.petId,
        ownerContactName: row.ownerContactName,
        ownerContactPhone: row.ownerContactPhone,
        ownerContactEmail: row.ownerContactEmail,
        backupContactName: row.backupContactName,
        backupContactPhone: row.backupContactPhone,
      })),
      emergencyVets: current.emergencyVets.map((vet) => ({
        petId: vet.petId,
        clinicName: vet.clinicName,
        phone: vet.phone,
        addressLine1: vet.addressLine1,
        addressLine2: vet.addressLine2,
        city: vet.city,
        region: vet.region,
        postalCode: vet.postalCode,
        country: vet.country,
        hours: vet.hours,
      })),
      generatedAt: new Date().toISOString(),
    });
    if (!document) {
      return errorResponse(
        404,
        "not_found",
        "There are no sitting instructions to export yet. Add house-sitting or pet-sitting instructions first.",
      );
    }
    return handoffFileResponse(
      renderSimplePdf(sittingInstructionsDocumentLines(document)),
      "application/pdf",
      "attachment",
      sittingInstructionsPdfFileName(document.generatedAt),
    );
  }

  const sittingItemMatch = /^\/api\/v1\/sitting-instructions\/([^/]+)$/.exec(path);
  if (sittingItemMatch) {
    const record = current.sittingInstructions.find((item) => item.id === sittingItemMatch[1]);
    if (!record) return notFound();
    if (method === "GET") return json({ sittingInstruction: record });
    if (method === "PATCH") {
      if (record.archivedAt) return conflictArchived();
      let changed = false;
      if (has(body, "kind")) {
        if (!isOneOf(body.kind, ["house_sitting", "pet_sitting"] as const)) {
          return badRequest(undefined, { kind: ["Choose house_sitting or pet_sitting."] });
        }
        record.kind = body.kind;
        changed = true;
      }
      if (has(body, "title")) {
        const value = optionalText(body.title);
        if (!value) return badRequest(undefined, { title: ["Title is required."] });
        if (value.length > 120) {
          return badRequest(undefined, { title: ["Title is a little too long."] });
        }
        record.title = value;
        changed = true;
      }
      if (has(body, "content")) {
        const value = optionalText(body.content);
        if (!value) return badRequest(undefined, { content: ["Instructions are required."] });
        if (value.length > 20000) {
          return badRequest(undefined, { content: ["Instructions are a little too long."] });
        }
        record.content = value;
        changed = true;
      }
      const nextScope = has(body, "scope") ? body.scope : record.scope;
      if (!isOneOf(nextScope, ["all_pets", "selected_pets"] as const)) {
        return badRequest(undefined, { scope: ["Choose all_pets or selected_pets."] });
      }
      if (nextScope === "all_pets") {
        if (record.scope !== "all_pets" || record.petIds.length > 0) changed = true;
        record.scope = "all_pets";
        record.petIds = [];
      } else if (has(body, "petIds") || record.scope !== "selected_pets") {
        const rawPetIds = Array.isArray(body.petIds) ? body.petIds : record.petIds;
        const candidateIds = [
          ...new Set(rawPetIds.filter((value): value is string => typeof value === "string")),
        ];
        if (candidateIds.length === 0) {
          return badRequest(undefined, { petIds: ["Choose at least one pet."] });
        }
        const valid = candidateIds.filter((petId) => {
          const pet = findPet(petId);
          return Boolean(pet && pet.archivedAt === null);
        });
        if (valid.length !== candidateIds.length) {
          return badRequest(undefined, {
            petIds: ["Choose pets that exist and aren't archived."],
          });
        }
        record.scope = "selected_pets";
        record.petIds = valid;
        changed = true;
      }
      if (!changed) return badRequest("Nothing to update.");
      record.updatedBy = DEMO_ADMIN.id;
      record.updatedAt = nowIso();
      return json({ sittingInstruction: record });
    }
    if (method === "DELETE") {
      if (params.get("purge") === "true") {
        current.sittingInstructions = current.sittingInstructions.filter(
          (item) => item.id !== record.id,
        );
      } else if (!record.archivedAt) {
        record.archivedAt = nowIso();
        record.updatedAt = nowIso();
      }
      return json({ ok: true });
    }
    return null;
  }

  // --- Sitter handoff -------------------------------------------------------
  const sitterHandoffMatch = /^\/api\/v1\/pets\/([^/]+)\/sitter-handoff$/.exec(path);
  if (sitterHandoffMatch) {
    const pet = findPet(sitterHandoffMatch[1]!);
    if (!pet || pet.archivedAt) return notFound();
    if (method === "GET") return json({ handoff: buildDemoSitterHandoff(pet) });
    return null;
  }

  const sitterExportMatch = /^\/api\/v1\/pets\/([^/]+)\/sitter-handoff\/export$/.exec(path);
  if (sitterExportMatch) {
    const pet = findPet(sitterExportMatch[1]!);
    if (!pet || pet.archivedAt) return notFound();
    if (method !== "GET") return null;
    const format = params.get("format");
    if (format !== null && format !== "html" && format !== "txt") {
      return badRequest("Choose html or txt.", { format: ["Choose html or txt."] });
    }
    const resolved = format === "txt" ? "txt" : "html";
    const handoff = buildDemoSitterHandoff(pet);
    const filename = sitterHandoffFileName(handoff, resolved);
    if (resolved === "txt") {
      return handoffFileResponse(
        renderSitterHandoffText(handoff),
        "text/plain; charset=utf-8",
        "attachment",
        filename,
      );
    }
    return handoffFileResponse(
      renderSitterHandoffHtml(handoff),
      "text/html; charset=utf-8",
      "inline",
      filename,
    );
  }

  const sitterEmailMatch = /^\/api\/v1\/pets\/([^/]+)\/sitter-handoff\/email$/.exec(path);
  if (sitterEmailMatch) {
    const pet = findPet(sitterEmailMatch[1]!);
    if (!pet || pet.archivedAt) return notFound();
    if (method !== "POST") return null;
    const email = optionalText(body.to)?.toLowerCase() ?? "";
    const issues: Record<string, string[]> = {};
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      issues.to = ["Enter a valid email address."];
    }
    if (typeof body.subject === "string" && body.subject.trim().length > 150) {
      issues.subject = ["Keep the subject to 150 characters or fewer."];
    }
    if (typeof body.message === "string" && body.message.trim().length > 2000) {
      issues.message = ["Keep the message to 2000 characters or fewer."];
    }
    if (Object.keys(issues).length > 0) return badRequest(undefined, issues);
    return json({ ok: true, to: email });
  }

  // --- Pet item -------------------------------------------------------------
  const petMatch = /^\/api\/v1\/pets\/([^/]+)$/.exec(path);
  if (petMatch) {
    const pet = findPet(petMatch[1]!);
    if (!pet) return notFound();
    if (method === "GET") return json({ pet: toPetDetail(pet) });
    if (method === "PATCH") {
      if (pet.archivedAt) return conflictArchived();
      const issues = validatePetBody(body, false);
      if (Object.keys(issues).length > 0) return badRequest(undefined, issues);
      const parsed = parsePetWrite(body);
      if (Object.keys(parsed).length === 0) return badRequest("Nothing to update.");
      Object.assign(pet, parsed, { updatedBy: DEMO_ADMIN.id, updatedAt: nowIso() });
      return json({ pet: toPetDetail(pet) });
    }
    if (method === "DELETE") {
      const purge = params.get("purge") === "true";
      if (purge) {
        current.pets = current.pets.filter((item) => item.id !== pet.id);
        current.weights = current.weights.filter((item) => item.petId !== pet.id);
        current.healthRecords = current.healthRecords.filter((item) => item.petId !== pet.id);
        current.vaccinations = current.vaccinations.filter((item) => item.petId !== pet.id);
        current.insurance = current.insurance.filter((item) => item.petId !== pet.id);
        current.emergencyVets = current.emergencyVets.filter((item) => item.petId !== pet.id);
        current.handling = current.handling.filter((item) => item.petId !== pet.id);
        current.sittingOverrides = current.sittingOverrides.filter((item) => item.petId !== pet.id);
        for (const instruction of current.sittingInstructions) {
          instruction.petIds = instruction.petIds.filter((petId) => petId !== pet.id);
        }
        current.files = current.files.filter((item) => item.petId !== pet.id);
      } else if (!pet.archivedAt) {
        pet.archivedAt = nowIso();
        pet.updatedAt = nowIso();
      }
      return json({ ok: true });
    }
    return null;
  }

  // --- Weights --------------------------------------------------------------
  const weightsMatch = /^\/api\/v1\/pets\/([^/]+)\/weights$/.exec(path);
  if (weightsMatch) {
    const pet = findPet(weightsMatch[1]!);
    if (!pet) return notFound();
    if (method === "GET") {
      const includeArchived = params.get("includeArchived") === "true";
      const from = params.get("from");
      const to = params.get("to");
      const order = params.get("order") === "asc" ? "asc" : "desc";
      let items = current.weights.filter(
        (item) => item.petId === pet.id && (includeArchived || item.archivedAt === null),
      );
      if (from) items = items.filter((item) => item.measuredOn >= from);
      if (to) items = items.filter((item) => item.measuredOn <= to);
      items = [...items].sort((a, b) => {
        const direction = order === "asc" ? 1 : -1;
        return (
          direction * a.measuredOn.localeCompare(b.measuredOn) ||
          direction * a.createdAt.localeCompare(b.createdAt) ||
          direction * a.id.localeCompare(b.id)
        );
      });
      const paged = listResponse(items.map(serializeWeight), params, 100);
      const result: WeightListResponse = {
        weights: paged.items,
        total: paged.total,
        page: paged.page,
        limit: paged.limit,
        currentWeight: latestWeightFor(pet.id),
      };
      return json(result);
    }
    if (method === "POST") {
      if (pet.archivedAt) return conflictArchived();
      const issues: Record<string, string[]> = {};
      if (!isValidDateString(body.measuredOn) || isFutureDate(body.measuredOn as string)) {
        issues.measuredOn = ["Use a date on or before today."];
      }
      const value = typeof body.value === "number" ? body.value : Number.NaN;
      if (!Number.isFinite(value) || value <= 0 || value > 999999.999) {
        issues.value = ["Enter a weight greater than zero."];
      }
      if (!isOneOf(body.unit, WEIGHT_UNITS)) issues.unit = ["Choose g, kg, oz, or lb."];
      if (Object.keys(issues).length > 0) return badRequest(undefined, issues);
      const created = nowIso();
      const record: DemoWeightRecord = {
        id: newId(),
        petId: pet.id,
        measuredOn: body.measuredOn as string,
        value,
        unit: body.unit as WeightUnit,
        notes: optionalText(body.notes),
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      };
      current.weights.push(record);
      return json({ weight: serializeWeight(record) }, 201);
    }
    return null;
  }

  const weightItemMatch = /^\/api\/v1\/pets\/([^/]+)\/weights\/([^/]+)$/.exec(path);
  if (weightItemMatch) {
    const pet = findPet(weightItemMatch[1]!);
    if (!pet) return notFound();
    const record = current.weights.find(
      (item) => item.id === weightItemMatch[2] && item.petId === pet.id,
    );
    if (!record) return notFound();
    if (method === "GET") return json({ weight: serializeWeight(record) });
    if (method === "PATCH") {
      if (pet.archivedAt || record.archivedAt) return conflictArchived();
      let changed = false;
      if (has(body, "measuredOn")) {
        if (!isValidDateString(body.measuredOn) || isFutureDate(body.measuredOn as string)) {
          return badRequest(undefined, { measuredOn: ["Use a date on or before today."] });
        }
        record.measuredOn = body.measuredOn as string;
        changed = true;
      }
      if (has(body, "value")) {
        const value = typeof body.value === "number" ? body.value : Number.NaN;
        if (!Number.isFinite(value) || value <= 0 || value > 999999.999) {
          return badRequest(undefined, { value: ["Enter a weight greater than zero."] });
        }
        record.value = value;
        changed = true;
      }
      if (has(body, "unit")) {
        if (!isOneOf(body.unit, WEIGHT_UNITS)) {
          return badRequest(undefined, { unit: ["Choose g, kg, oz, or lb."] });
        }
        record.unit = body.unit;
        changed = true;
      }
      if (has(body, "notes")) {
        record.notes = optionalText(body.notes);
        changed = true;
      }
      if (!changed) return badRequest("Nothing to update.");
      record.updatedBy = DEMO_ADMIN.id;
      record.updatedAt = nowIso();
      return json({ weight: serializeWeight(record) });
    }
    if (method === "DELETE") {
      if (pet.archivedAt || record.archivedAt) return conflictArchived();
      if (params.get("purge") === "true") {
        current.weights = current.weights.filter((item) => item.id !== record.id);
      } else {
        record.archivedAt = nowIso();
      }
      return json({ ok: true });
    }
    return null;
  }

  // --- Health records -------------------------------------------------------
  const healthMatch = /^\/api\/v1\/pets\/([^/]+)\/health-records$/.exec(path);
  if (healthMatch) {
    const pet = findPet(healthMatch[1]!);
    if (!pet) return notFound();
    if (method === "GET") {
      const includeArchived = params.get("includeArchived") === "true";
      const from = params.get("from");
      const to = params.get("to");
      const procedureType = params.get("procedureType");
      let items = current.healthRecords.filter(
        (item) => item.petId === pet.id && (includeArchived || item.archivedAt === null),
      );
      if (from) items = items.filter((item) => item.performedOn >= from);
      if (to) items = items.filter((item) => item.performedOn <= to);
      if (procedureType) items = items.filter((item) => item.procedureType === procedureType);
      items = [...items].sort(
        (a, b) =>
          compareDesc(a.performedOn, b.performedOn) ||
          compareDesc(a.createdAt, b.createdAt) ||
          compareDesc(a.id, b.id),
      );
      const paged = listResponse(items.map(serializeHealthRecord), params, 50);
      const result: HealthRecordListResponse = {
        healthRecords: paged.items,
        total: paged.total,
        page: paged.page,
        limit: paged.limit,
      };
      return json(result);
    }
    if (method === "POST") {
      if (pet.archivedAt) return conflictArchived();
      const issues: Record<string, string[]> = {};
      if (!isOneOf(body.procedureType, PROCEDURE_TYPES)) issues.procedureType = ["Choose a procedure type."];
      if (!isValidDateString(body.performedOn) || isFutureDate(body.performedOn as string)) {
        issues.performedOn = ["Use a date on or before today."];
      }
      if (Object.keys(issues).length > 0) return badRequest(undefined, issues);
      const created = nowIso();
      const record: DemoHealthRecord = {
        id: newId(),
        petId: pet.id,
        procedureType: body.procedureType as HealthProcedureType,
        procedureName: optionalText(body.procedureName),
        performedOn: body.performedOn as string,
        vetName: optionalText(body.vetName),
        clinicName: optionalText(body.clinicName),
        notes: optionalText(body.notes),
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      };
      current.healthRecords.push(record);
      return json({ healthRecord: serializeHealthRecord(record) }, 201);
    }
    return null;
  }

  const healthItemMatch = /^\/api\/v1\/pets\/([^/]+)\/health-records\/([^/]+)$/.exec(path);
  if (healthItemMatch) {
    const pet = findPet(healthItemMatch[1]!);
    if (!pet) return notFound();
    const record = current.healthRecords.find(
      (item) => item.id === healthItemMatch[2] && item.petId === pet.id,
    );
    if (!record) return notFound();
    if (method === "GET") return healthRecordDetail(record);
    if (method === "PATCH") {
      if (pet.archivedAt || record.archivedAt) return conflictArchived();
      let changed = false;
      if (has(body, "procedureType")) {
        if (!isOneOf(body.procedureType, PROCEDURE_TYPES)) {
          return badRequest(undefined, { procedureType: ["Choose a procedure type."] });
        }
        record.procedureType = body.procedureType;
        changed = true;
      }
      if (has(body, "performedOn")) {
        if (!isValidDateString(body.performedOn) || isFutureDate(body.performedOn as string)) {
          return badRequest(undefined, { performedOn: ["Use a date on or before today."] });
        }
        record.performedOn = body.performedOn as string;
        changed = true;
      }
      for (const key of ["procedureName", "vetName", "clinicName", "notes"] as const) {
        if (has(body, key)) {
          record[key] = optionalText(body[key]);
          changed = true;
        }
      }
      if (!changed) return badRequest("Nothing to update.");
      record.updatedBy = DEMO_ADMIN.id;
      record.updatedAt = nowIso();
      return json({ healthRecord: serializeHealthRecord(record) });
    }
    if (method === "DELETE") {
      if (pet.archivedAt || record.archivedAt) return conflictArchived();
      if (params.get("purge") === "true") {
        current.healthRecords = current.healthRecords.filter((item) => item.id !== record.id);
        current.files = current.files.filter((file) => file.healthRecordId !== record.id);
      } else {
        record.archivedAt = nowIso();
      }
      return json({ ok: true });
    }
    return null;
  }

  // --- Vaccinations ---------------------------------------------------------
  const vaccinationsMatch = /^\/api\/v1\/pets\/([^/]+)\/vaccinations$/.exec(path);
  if (vaccinationsMatch) {
    const pet = findPet(vaccinationsMatch[1]!);
    if (!pet) return notFound();
    if (method === "GET") {
      const includeArchived = params.get("includeArchived") === "true";
      const withinDays = Math.min(365, Math.max(1, Math.trunc(queryNumber(params, "withinDays", ALERT_DAYS))));
      const statusFilter = params.get("status") ?? "all";
      let items = current.vaccinations.filter(
        (item) => item.petId === pet.id && (includeArchived || item.archivedAt === null),
      );
      if (statusFilter === "upcoming" || statusFilter === "overdue") {
        items = items.filter((item) => {
          if (!item.dueOn) return false;
          const difference = daysUntil(item.dueOn);
          return statusFilter === "overdue" ? difference < 0 : difference >= 0 && difference <= withinDays;
        });
      }
      items = [...items].sort((a, b) => {
        if (a.dueOn === null && b.dueOn !== null) return 1;
        if (a.dueOn !== null && b.dueOn === null) return -1;
        const byDue = (a.dueOn ?? "").localeCompare(b.dueOn ?? "");
        if (byDue !== 0) return byDue;
        return (
          compareDesc(a.administeredOn ?? "", b.administeredOn ?? "") ||
          compareDesc(a.createdAt, b.createdAt) ||
          compareDesc(a.id, b.id)
        );
      });
      const paged = listResponse(items.map(serializeVaccination), params, 50);
      const result: VaccinationListResponse = {
        vaccinations: paged.items,
        total: paged.total,
        page: paged.page,
        limit: paged.limit,
      };
      return json(result);
    }
    if (method === "POST") {
      if (pet.archivedAt) return conflictArchived();
      const issues: Record<string, string[]> = {};
      const vaccineName = optionalText(body.vaccineName);
      if (!vaccineName) issues.vaccineName = ["Vaccine name is required."];
      const administeredOn = optionalText(body.administeredOn);
      const dueOn = optionalText(body.dueOn);
      if (administeredOn && (!isValidDateString(administeredOn) || isFutureDate(administeredOn))) {
        issues.administeredOn = ["Use a date on or before today."];
      }
      if (dueOn && !isValidDateString(dueOn)) issues.dueOn = ["Use a date like 2026-01-31."];
      if (!administeredOn && !dueOn) issues.dueOn = ["Add the date it was given, or the next due date."];
      if (administeredOn && dueOn && dueOn < administeredOn) {
        issues.dueOn = ["The next due date can't be before the date it was given."];
      }
      if (Object.keys(issues).length > 0) return badRequest(undefined, issues);
      const created = nowIso();
      const record: DemoVaccinationRecord = {
        id: newId(),
        petId: pet.id,
        vaccineName: vaccineName ?? "",
        administeredOn,
        dueOn,
        administeredBy: optionalText(body.administeredBy),
        notes: optionalText(body.notes),
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      };
      current.vaccinations.push(record);
      return json({ vaccination: serializeVaccination(record) }, 201);
    }
    return null;
  }

  const vaccinationItemMatch = /^\/api\/v1\/pets\/([^/]+)\/vaccinations\/([^/]+)$/.exec(path);
  if (vaccinationItemMatch) {
    const pet = findPet(vaccinationItemMatch[1]!);
    if (!pet) return notFound();
    const record = current.vaccinations.find(
      (item) => item.id === vaccinationItemMatch[2] && item.petId === pet.id,
    );
    if (!record) return notFound();
    if (method === "GET") return json({ vaccination: serializeVaccination(record) });
    if (method === "PATCH") {
      if (pet.archivedAt || record.archivedAt) return conflictArchived();
      let changed = false;
      if (has(body, "vaccineName")) {
        const name = optionalText(body.vaccineName);
        if (!name) return badRequest(undefined, { vaccineName: ["Vaccine name is required."] });
        record.vaccineName = name;
        changed = true;
      }
      if (has(body, "administeredOn")) {
        const value = optionalText(body.administeredOn);
        if (value && (!isValidDateString(value) || isFutureDate(value))) {
          return badRequest(undefined, { administeredOn: ["Use a date on or before today."] });
        }
        record.administeredOn = value;
        changed = true;
      }
      if (has(body, "dueOn")) {
        const value = optionalText(body.dueOn);
        if (value && !isValidDateString(value)) {
          return badRequest(undefined, { dueOn: ["Use a date like 2026-01-31."] });
        }
        record.dueOn = value;
        changed = true;
      }
      if (has(body, "administeredBy")) {
        record.administeredBy = optionalText(body.administeredBy);
        changed = true;
      }
      if (has(body, "notes")) {
        record.notes = optionalText(body.notes);
        changed = true;
      }
      if (!changed) return badRequest("Nothing to update.");
      if (!record.administeredOn && !record.dueOn) {
        return badRequest(undefined, { dueOn: ["Add the date it was given, or the next due date."] });
      }
      if (record.administeredOn && record.dueOn && record.dueOn < record.administeredOn) {
        return badRequest(undefined, { dueOn: ["The next due date can't be before the date it was given."] });
      }
      record.updatedBy = DEMO_ADMIN.id;
      record.updatedAt = nowIso();
      return json({ vaccination: serializeVaccination(record) });
    }
    if (method === "DELETE") {
      if (pet.archivedAt || record.archivedAt) return conflictArchived();
      if (params.get("purge") === "true") {
        current.vaccinations = current.vaccinations.filter((item) => item.id !== record.id);
      } else {
        record.archivedAt = nowIso();
      }
      return json({ ok: true });
    }
    return null;
  }

  // --- Insurance ------------------------------------------------------------
  const insuranceMatch = /^\/api\/v1\/pets\/([^/]+)\/insurance$/.exec(path);
  if (insuranceMatch) {
    const pet = findPet(insuranceMatch[1]!);
    if (!pet) return notFound();
    if (method === "GET") {
      const includeArchived = params.get("includeArchived") === "true";
      const items = current.insurance
        .filter((item) => item.petId === pet.id && (includeArchived || item.archivedAt === null))
        .sort(
          (a, b) =>
            Number(b.isPrimary) - Number(a.isPrimary) ||
            compareDesc(a.createdAt, b.createdAt) ||
            compareDesc(a.id, b.id),
        );
      const paged = listResponse(items, params, 50);
      const result: InsuranceListResponse = {
        insurancePolicies: paged.items,
        total: paged.total,
        page: paged.page,
        limit: paged.limit,
      };
      return json(result);
    }
    if (method === "POST") {
      if (pet.archivedAt) return conflictArchived();
      const issues: Record<string, string[]> = {};
      if (!optionalText(body.provider)) issues.provider = ["Provider is required."];
      if (!optionalText(body.policyNumber)) issues.policyNumber = ["Policy number is required."];
      if (Object.keys(issues).length > 0) return badRequest(undefined, issues);
      const activeBefore = current.insurance.filter((item) => item.petId === pet.id && item.archivedAt === null);
      const wantsPrimary = has(body, "isPrimary") ? Boolean(body.isPrimary) : true;
      const created = nowIso();
      const record: InsurancePolicy = {
        id: newId(),
        petId: pet.id,
        provider: optionalText(body.provider) ?? "",
        policyNumber: optionalText(body.policyNumber) ?? "",
        coverageNotes: optionalText(body.coverageNotes),
        claimContact: optionalText(body.claimContact),
        isPrimary: activeBefore.length === 0 ? true : wantsPrimary,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      };
      current.insurance.push(record);
      normalizePrimary(
        current.insurance.filter((item) => item.petId === pet.id),
        wantsPrimary || activeBefore.length === 0 ? record.id : undefined,
      );
      return json({ insurancePolicy: record }, 201);
    }
    return null;
  }

  const insuranceItemMatch = /^\/api\/v1\/pets\/([^/]+)\/insurance\/([^/]+)$/.exec(path);
  if (insuranceItemMatch) {
    const pet = findPet(insuranceItemMatch[1]!);
    if (!pet) return notFound();
    const record = current.insurance.find(
      (item) => item.id === insuranceItemMatch[2] && item.petId === pet.id,
    );
    if (!record) return notFound();
    if (method === "GET") return json({ insurancePolicy: record });
    if (method === "PATCH") {
      if (pet.archivedAt || record.archivedAt) return conflictArchived();
      let changed = false;
      if (has(body, "provider")) {
        const value = optionalText(body.provider);
        if (!value) return badRequest(undefined, { provider: ["Provider is required."] });
        record.provider = value;
        changed = true;
      }
      if (has(body, "policyNumber")) {
        const value = optionalText(body.policyNumber);
        if (!value) return badRequest(undefined, { policyNumber: ["Policy number is required."] });
        record.policyNumber = value;
        changed = true;
      }
      if (has(body, "coverageNotes")) {
        record.coverageNotes = optionalText(body.coverageNotes);
        changed = true;
      }
      if (has(body, "claimContact")) {
        record.claimContact = optionalText(body.claimContact);
        changed = true;
      }
      if (has(body, "isPrimary")) {
        record.isPrimary = Boolean(body.isPrimary);
        changed = true;
      }
      if (!changed) return badRequest("Nothing to update.");
      record.updatedBy = DEMO_ADMIN.id;
      record.updatedAt = nowIso();
      const siblings = current.insurance.filter((item) => item.petId === pet.id);
      normalizePrimary(
        siblings,
        record.isPrimary ? record.id : undefined,
        record.isPrimary ? undefined : record.id,
      );
      return json({ insurancePolicy: record });
    }
    if (method === "DELETE") {
      if (pet.archivedAt || record.archivedAt) return conflictArchived();
      if (params.get("purge") === "true") {
        current.insurance = current.insurance.filter((item) => item.id !== record.id);
      } else {
        record.archivedAt = nowIso();
      }
      normalizePrimary(current.insurance.filter((item) => item.petId === pet.id));
      return json({ ok: true });
    }
    return null;
  }

  // --- Emergency vets -------------------------------------------------------
  const vetsMatch = /^\/api\/v1\/pets\/([^/]+)\/emergency-vets$/.exec(path);
  if (vetsMatch) {
    const pet = findPet(vetsMatch[1]!);
    if (!pet) return notFound();
    if (method === "GET") {
      const includeArchived = params.get("includeArchived") === "true";
      const items = current.emergencyVets
        .filter((item) => item.petId === pet.id && (includeArchived || item.archivedAt === null))
        .sort(
          (a, b) =>
            Number(b.isPrimary) - Number(a.isPrimary) ||
            a.clinicName.localeCompare(b.clinicName) ||
            a.createdAt.localeCompare(b.createdAt) ||
            a.id.localeCompare(b.id),
        );
      const paged = listResponse(items, params, 50);
      return json({
        emergencyVets: paged.items,
        total: paged.total,
        page: paged.page,
        limit: paged.limit,
      });
    }
    if (method === "POST") {
      if (pet.archivedAt) return conflictArchived();
      const issues: Record<string, string[]> = {};
      if (!optionalText(body.clinicName)) issues.clinicName = ["Clinic name is required."];
      if (!optionalText(body.phone)) issues.phone = ["Phone number is required."];
      if (Object.keys(issues).length > 0) return badRequest(undefined, issues);
      const activeBefore = current.emergencyVets.filter((item) => item.petId === pet.id && item.archivedAt === null);
      const wantsPrimary = has(body, "isPrimary") ? Boolean(body.isPrimary) : false;
      const created = nowIso();
      const record: EmergencyVet = {
        id: newId(),
        petId: pet.id,
        clinicName: optionalText(body.clinicName) ?? "",
        addressLine1: optionalText(body.addressLine1),
        addressLine2: optionalText(body.addressLine2),
        city: optionalText(body.city),
        region: optionalText(body.region),
        postalCode: optionalText(body.postalCode),
        country: optionalText(body.country),
        phone: optionalText(body.phone) ?? "",
        hours: optionalText(body.hours),
        directions: optionalText(body.directions),
        isPrimary: activeBefore.length === 0 ? true : wantsPrimary,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: created,
        updatedAt: created,
        archivedAt: null,
      };
      current.emergencyVets.push(record);
      normalizePrimary(
        current.emergencyVets.filter((item) => item.petId === pet.id),
        wantsPrimary || activeBefore.length === 0 ? record.id : undefined,
      );
      return json({ emergencyVet: record }, 201);
    }
    return null;
  }

  const vetItemMatch = /^\/api\/v1\/pets\/([^/]+)\/emergency-vets\/([^/]+)$/.exec(path);
  if (vetItemMatch) {
    const pet = findPet(vetItemMatch[1]!);
    if (!pet) return notFound();
    const record = current.emergencyVets.find(
      (item) => item.id === vetItemMatch[2] && item.petId === pet.id,
    );
    if (!record) return notFound();
    if (method === "GET") return json({ emergencyVet: record });
    if (method === "PATCH") {
      if (pet.archivedAt || record.archivedAt) return conflictArchived();
      let changed = false;
      if (has(body, "clinicName")) {
        const value = optionalText(body.clinicName);
        if (!value) return badRequest(undefined, { clinicName: ["Clinic name is required."] });
        record.clinicName = value;
        changed = true;
      }
      if (has(body, "phone")) {
        const value = optionalText(body.phone);
        if (!value) return badRequest(undefined, { phone: ["Phone number is required."] });
        record.phone = value;
        changed = true;
      }
      for (const key of [
        "addressLine1",
        "addressLine2",
        "city",
        "region",
        "postalCode",
        "country",
        "hours",
        "directions",
      ] as const) {
        if (has(body, key)) {
          record[key] = optionalText(body[key]);
          changed = true;
        }
      }
      if (has(body, "isPrimary")) {
        record.isPrimary = Boolean(body.isPrimary);
        changed = true;
      }
      if (!changed) return badRequest("Nothing to update.");
      record.updatedBy = DEMO_ADMIN.id;
      record.updatedAt = nowIso();
      const siblings = current.emergencyVets.filter((item) => item.petId === pet.id);
      normalizePrimary(
        siblings,
        record.isPrimary ? record.id : undefined,
        record.isPrimary ? undefined : record.id,
      );
      return json({ emergencyVet: record });
    }
    if (method === "DELETE") {
      if (pet.archivedAt || record.archivedAt) return conflictArchived();
      if (params.get("purge") === "true") {
        current.emergencyVets = current.emergencyVets.filter((item) => item.id !== record.id);
      } else {
        record.archivedAt = nowIso();
      }
      normalizePrimary(current.emergencyVets.filter((item) => item.petId === pet.id));
      return json({ ok: true });
    }
    return null;
  }

  // --- Handling instructions ------------------------------------------------
  // --- Pet sitting instructions --------------------------------------------
  const petSittingMatch = /^\/api\/v1\/pets\/([^/]+)\/sitting-instructions$/.exec(path);
  if (petSittingMatch) {
    const pet = findPet(petSittingMatch[1]);
    if (!pet) return notFound();
    if (method === "GET") {
      const kind = params.get("kind");
      const sittingInstructions = current.sittingInstructions
        .filter(
          (item) =>
            item.archivedAt === null &&
            (item.scope === "all_pets" || item.petIds.includes(pet.id)) &&
            (!kind || item.kind === kind),
        )
        .sort(
          (a, b) =>
            a.kind.localeCompare(b.kind) ||
            a.createdAt.localeCompare(b.createdAt) ||
            a.id.localeCompare(b.id),
        );
      const override =
        current.sittingOverrides.find(
          (item) => item.petId === pet.id && item.archivedAt === null,
        ) ?? null;
      return json({ sittingInstructions, override });
    }
    return null;
  }

  const petSittingOverrideMatch =
    /^\/api\/v1\/pets\/([^/]+)\/sitting-instruction-override$/.exec(path);
  if (petSittingOverrideMatch) {
    const pet = findPet(petSittingOverrideMatch[1]);
    if (!pet) return notFound();
    const existing =
      current.sittingOverrides.find(
        (item) => item.petId === pet.id && item.archivedAt === null,
      ) ?? null;
    if (method === "GET") return json({ override: existing });
    if (method === "PUT") {
      if (pet.archivedAt) return conflictArchived();
      const content = optionalText(body.content);
      if (!content) {
        return badRequest("Add a note for this pet first.", {
          content: ["Add a note for this pet first."],
        });
      }
      if (content.length > 20000) {
        return badRequest("That note is a little too long.", {
          content: ["That note is a little too long."],
        });
      }
      const timestamp = nowIso();
      if (existing) {
        existing.content = content;
        existing.needsReview = false;
        existing.reviewedAt = timestamp;
        existing.updatedBy = DEMO_ADMIN.id;
        existing.updatedAt = timestamp;
        return json({ override: existing });
      }
      const record: PetSittingInstructionOverride = {
        id: newId(),
        petId: pet.id,
        content,
        needsReview: false,
        reviewedAt: timestamp,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: timestamp,
        updatedAt: timestamp,
        archivedAt: null,
      };
      current.sittingOverrides.push(record);
      return json({ override: record });
    }
    if (method === "DELETE") {
      if (params.get("purge") === "true") {
        current.sittingOverrides = current.sittingOverrides.filter(
          (item) => item.petId !== pet.id,
        );
      } else {
        if (pet.archivedAt) return conflictArchived();
        if (existing) {
          existing.archivedAt = nowIso();
          existing.updatedBy = DEMO_ADMIN.id;
          existing.updatedAt = nowIso();
        }
      }
      return json({ ok: true });
    }
    return null;
  }

  const handlingMatch = /^\/api\/v1\/pets\/([^/]+)\/handling-instructions$/.exec(path);
  if (handlingMatch) {
    const pet = findPet(handlingMatch[1]!);
    if (!pet) return notFound();
    const active = current.handling.find((item) => item.petId === pet.id && item.archivedAt === null);
    if (method === "GET") return json({ handlingInstructions: active ?? null });
    if (method === "PUT") {
      if (pet.archivedAt) return conflictArchived();
      const email = optionalText(body.ownerContactEmail)?.toLowerCase() ?? null;
      const issues: Record<string, string[]> = {};
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        issues.ownerContactEmail = ["Use an email like name@example.com."];
      }
      if (Object.keys(issues).length > 0) return badRequest(undefined, issues);
      const content = {
        careNotes: optionalText(body.careNotes),
        feedingInstructions: optionalText(body.feedingInstructions),
        medicationInstructions: optionalText(body.medicationInstructions),
        behaviorWarnings: optionalText(body.behaviorWarnings),
        sitterContactRules: optionalText(body.sitterContactRules),
        ownerContactName: optionalText(body.ownerContactName),
        ownerContactPhone: optionalText(body.ownerContactPhone),
        ownerContactEmail: email,
        backupContactName: optionalText(body.backupContactName),
        backupContactPhone: optionalText(body.backupContactPhone),
      };
      const timestamp = nowIso();
      if (active) {
        Object.assign(active, content, { updatedBy: DEMO_ADMIN.id, updatedAt: timestamp });
        return json({ handlingInstructions: active });
      }
      const record: HandlingInstructions = {
        id: newId(),
        petId: pet.id,
        ...content,
        createdBy: DEMO_ADMIN.id,
        updatedBy: DEMO_ADMIN.id,
        createdAt: timestamp,
        updatedAt: timestamp,
        archivedAt: null,
      };
      current.handling.push(record);
      return json({ handlingInstructions: record });
    }
    if (method === "DELETE") {
      if (pet.archivedAt) return conflictArchived();
      if (!active) return json({ ok: true });
      if (params.get("purge") === "true") {
        current.handling = current.handling.filter((item) => item.id !== active.id);
      } else {
        active.archivedAt = nowIso();
      }
      return json({ ok: true });
    }
    return null;
  }

  // --- Files ----------------------------------------------------------------
  const filesMatch = /^\/api\/v1\/pets\/([^/]+)\/files$/.exec(path);
  if (filesMatch) {
    const pet = findPet(filesMatch[1]!);
    if (!pet) return notFound();
    if (method === "GET") {
      const healthRecordId = params.get("healthRecordId");
      const kind = params.get("kind");
      let items = current.files.filter((file) => file.petId === pet.id);
      if (healthRecordId) items = items.filter((file) => file.healthRecordId === healthRecordId);
      if (kind) items = items.filter((file) => file.kind === kind);
      items = [...items].sort(compareFiles);
      const paged = listResponse(items.map(serializeFile), params, 50);
      const result: PetFileListResponse = {
        files: paged.items,
        total: paged.total,
        page: paged.page,
        limit: paged.limit,
      };
      return json(result);
    }
    if (method === "POST") return handleUpload(pet.id, body);
    return null;
  }

  const fileContentMatch = /^\/api\/v1\/pets\/([^/]+)\/files\/([^/]+)\/(content|thumbnail)$/.exec(path);
  if (fileContentMatch) {
    const pet = findPet(fileContentMatch[1]!);
    if (!pet) return notFound();
    const record = findFileForPet(pet.id, fileContentMatch[2]!);
    if (!record) return notFound();
    if (fileContentMatch[3] === "thumbnail") {
      if (!IMAGE_MIME.includes(record.mimeType)) return notFound();
      return json(PLACEHOLDER_SVG, 200, "image/svg+xml; charset=utf-8");
    }
    return json(PLACEHOLDER_SVG, 200, "image/svg+xml; charset=utf-8");
  }

  const fileItemMatch = /^\/api\/v1\/pets\/([^/]+)\/files\/([^/]+)$/.exec(path);
  if (fileItemMatch) {
    const pet = findPet(fileItemMatch[1]!);
    if (!pet) return notFound();
    const record = findFileForPet(pet.id, fileItemMatch[2]!);
    if (!record) return notFound();
    if (method === "GET") return json({ file: serializeFile(record) });
    if (method === "PATCH") {
      if (pet.archivedAt) return conflictArchived();
      let changed = false;
      if (has(body, "caption")) {
        record.caption = optionalText(body.caption);
        changed = true;
      }
      if (has(body, "isPrimary")) {
        const wantsPrimary = Boolean(body.isPrimary);
        if (wantsPrimary && (record.kind !== "photo" || record.healthRecordId)) {
          return badRequest(undefined, { isPrimary: ["Only a pet-level photo can be the primary profile photo."] });
        }
        if (wantsPrimary) {
          for (const file of current.files) {
            if (file.petId === pet.id && file.healthRecordId === null && file.kind === "photo") {
              file.isPrimary = false;
            }
          }
        }
        record.isPrimary = wantsPrimary;
        changed = true;
      }
      if (!changed) return badRequest("Nothing to update.");
      record.updatedAt = nowIso();
      return json({ file: serializeFile(record) });
    }
    if (method === "DELETE") {
      if (pet.archivedAt) return conflictArchived();
      current.files = current.files.filter((file) => file.id !== record.id);
      return json({ ok: true });
    }
    return null;
  }

  return null;
}

/** Exposed for tests and static navigation checks. */
export function demoPetIds(): string[] {
  return [...DEMO_PET_IDS];
}

/** Exposed for tests: ensure demo file content helpers stay aligned. */
export function demoPetContentType(petId: string, fileId: string): string | null {
  const file = findFileForPet(petId, fileId);
  if (!file) return null;
  return contentTypeForFile(file);
}

export function _resetDemoPetsForTests(): void {
  store = null;
}
