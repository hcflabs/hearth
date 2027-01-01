import type {
  EmergencyVet,
  HealthProcedureType,
  PetAge,
  PetFile,
  PetFileKind,
  PetSex,
  Sensitivity,
  VaccinationStatus,
  WeightUnit,
} from "./types";

export const PET_SEX_OPTIONS = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "unknown", label: "Unknown" },
] as const satisfies ReadonlyArray<{ value: PetSex; label: string }>;

export const WEIGHT_UNIT_OPTIONS = [
  { value: "g", label: "g" },
  { value: "kg", label: "kg" },
  { value: "oz", label: "oz" },
  { value: "lb", label: "lb" },
] as const satisfies ReadonlyArray<{ value: WeightUnit; label: string }>;

export const SPECIES_SUGGESTIONS = [
  "dog",
  "cat",
  "bird",
  "rabbit",
  "reptile",
  "fish",
  "small_mammal",
  "horse",
  "other",
] as const;

export const HEALTH_PROCEDURE_OPTIONS = [
  { value: "checkup", label: "Checkup" },
  { value: "vaccination", label: "Vaccination" },
  { value: "surgery", label: "Surgery" },
  { value: "dental", label: "Dental" },
  { value: "injury", label: "Injury" },
  { value: "illness", label: "Illness" },
  { value: "allergy", label: "Allergy" },
  { value: "parasite_treatment", label: "Parasite treatment" },
  { value: "lab_test", label: "Lab test" },
  { value: "imaging", label: "Imaging" },
  { value: "hospitalization", label: "Hospitalization" },
  { value: "other", label: "Other" },
] as const satisfies ReadonlyArray<{ value: HealthProcedureType; label: string }>;

export const PET_FILE_KIND_OPTIONS = [
  { value: "photo", label: "Photo" },
  { value: "document", label: "Document" },
  { value: "medical_record", label: "Medical record" },
  { value: "insurance", label: "Insurance" },
  { value: "other", label: "Other" },
] as const satisfies ReadonlyArray<{ value: PetFileKind; label: string }>;

export const SENSITIVITY_LABELS: Record<Sensitivity, string> = {
  public: "Household view",
  "sitter-safe": "Sitter-safe",
  sensitive: "Private",
};

export function petSexLabel(sex: string | null | undefined): string {
  return PET_SEX_OPTIONS.find((option) => option.value === sex)?.label ?? "Unknown";
}

export function healthProcedureLabel(type: string | null | undefined): string {
  return (
    HEALTH_PROCEDURE_OPTIONS.find((option) => option.value === type)?.label ?? "Other"
  );
}

export function petFileKindLabel(kind: string | null | undefined): string {
  return PET_FILE_KIND_OPTIONS.find((option) => option.value === kind)?.label ?? "File";
}

export function weightUnitLabel(unit: string | null | undefined): string {
  return WEIGHT_UNIT_OPTIONS.find((option) => option.value === unit)?.label ?? "";
}

/** Render a species/slug token in warm, readable household language. */
export function prettyToken(value: string | null | undefined, fallback = "Unknown"): string {
  const text = (value ?? "").trim();
  if (!text) return fallback;
  return text
    .replace(/[_-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function vaccinationStatusLabel(status: VaccinationStatus | string): string {
  switch (status) {
    case "overdue":
      return "Overdue";
    case "due_soon":
      return "Due soon";
    default:
      return "Up to date";
  }
}

export function vaccinationStatusVariant(
  status: VaccinationStatus | string,
): "destructive" | "warning" | "success" {
  switch (status) {
    case "overdue":
      return "destructive";
    case "due_soon":
      return "warning";
    default:
      return "success";
  }
}

/** Human-friendly countdown derived only from the server-provided day count. */
export function vaccinationDueText(
  status: VaccinationStatus | string,
  daysUntilDue: number | null,
): string {
  if (daysUntilDue === null) return "No due date";
  if (daysUntilDue < 0) {
    const days = Math.abs(daysUntilDue);
    return `${days} day${days === 1 ? "" : "s"} overdue`;
  }
  if (daysUntilDue === 0) return "Due today";
  if (status === "due_soon") {
    return `Due in ${daysUntilDue} day${daysUntilDue === 1 ? "" : "s"}`;
  }
  return `Due in ${daysUntilDue} day${daysUntilDue === 1 ? "" : "s"}`;
}

const UTC_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/** Format a `YYYY-MM-DD` calendar date without depending on the viewer timezone. */
export function formatPetDate(value: string | null | undefined, fallback = "Not provided"): string {
  if (!value) return fallback;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return fallback;
  return UTC_DATE_FORMATTER.format(date);
}

export function formatPetAge(age: PetAge | null, estimated = false): string {
  if (!age) return "Age unknown";
  const parts: string[] = [];
  if (age.years > 0) parts.push(`${age.years} yr${age.years === 1 ? "" : "s"}`);
  if (age.months > 0) parts.push(`${age.months} mo${age.months === 1 ? "" : "s"}`);
  if (parts.length === 0) parts.push(`${age.days} day${age.days === 1 ? "" : "s"}`);
  return `${estimated ? "~" : ""}${parts.join(" ")}`;
}

export function formatWeightNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 1000) / 1000;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(rounded);
}

export function formatWeight(value: number | null | undefined, unit: string): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${formatWeightNumber(value)} ${unit}`;
}

export function formatGrams(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${formatWeightNumber(value)} g`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let index = 1; index < units.length && value >= 1024; index += 1) {
    value /= 1024;
    unit = units[index];
  }
  const rounded = value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${unit}`;
}

export function emergencyVetAddress(vet: EmergencyVet): string {
  return [
    vet.addressLine1,
    vet.addressLine2,
    [vet.city, vet.region, vet.postalCode].filter(Boolean).join(", "),
    vet.country,
  ]
    .filter((line): line is string => Boolean(line && line.trim()))
    .join(" · ");
}

/**
 * In the static demo there is no file route, so authenticated pet-file URLs
 * map to the bundled placeholder image. Real builds keep the contract URL.
 */
export function petFileSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "1" && url.startsWith("/api/v1/pets/")) {
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    return `${basePath}/demo/placeholder.svg`;
  }
  return url;
}

export function petPhotoSrc(photo: { contentUrl: string; thumbnailUrl: string | null } | null): string | null {
  if (!photo) return null;
  return petFileSrc(photo.thumbnailUrl ?? photo.contentUrl);
}

export const ALLOWED_PET_UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/json",
] as const;

export const IMAGE_UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

export function isImageMimeType(mimeType: string): boolean {
  return (IMAGE_UPLOAD_MIME_TYPES as readonly string[]).includes(mimeType);
}

export function isAllowedPetMimeType(mimeType: string): boolean {
  return (ALLOWED_PET_UPLOAD_MIME_TYPES as readonly string[]).includes(mimeType);
}

/** Shared upload accept attribute for pet file inputs. */
export const PET_UPLOAD_ACCEPT = ALLOWED_PET_UPLOAD_MIME_TYPES.join(",");

/** Convert a pet file into the gallery image source, falling back to content. */
export function petFileImageSrc(file: PetFile): string | null {
  if (!isImageMimeType(file.mimeType)) return null;
  return petFileSrc(file.thumbnailUrl ?? file.contentUrl);
}
