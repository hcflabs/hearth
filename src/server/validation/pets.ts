import { z } from "zod";
import { utcTodayDateOnly } from "@/lib/pets/age";
import { ValidationError } from "@/server/http/errors";

export const petSexSchema = z.enum(["male", "female", "unknown"]);
export const weightUnitSchema = z.enum(["g", "kg", "oz", "lb"]);
export const healthProcedureTypeSchema = z.enum([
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
]);
export const petFileKindSchema = z.enum([
  "photo",
  "document",
  "medical_record",
  "insurance",
  "other",
]);

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateOnly(value: string): boolean {
  if (!DATE_ONLY_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dateOnlySchema(label: string) {
  return z
    .string()
    .trim()
    .refine(isValidDateOnly, `${label} must be a valid date (YYYY-MM-DD).`);
}

function notFutureDateSchema(label: string) {
  return dateOnlySchema(label).refine(
    (value) => value <= utcTodayDateOnly(),
    `${label} can't be in the future.`,
  );
}

function optionalNullableDate(label: string, options: { notFuture?: boolean } = {}) {
  const base = options.notFuture ? notFutureDateSchema(label) : dateOnlySchema(label);
  return z.union([base, z.null()]).optional();
}

function nullableText(max: number, label: string) {
  return z
    .union([
      z
        .string()
        .trim()
        .max(max, `${label} is a little too long.`)
        .transform((value) => (value.length > 0 ? value : null)),
      z.null(),
    ])
    .optional();
}

function requiredText(label: string, max: number, min = 1) {
  return z
    .string()
    .trim()
    .min(min, `${label} is required.`)
    .max(max, `${label} is a little too long.`);
}

const optionalMicrochip = z
  .union([
    z
      .string()
      .trim()
      .transform((value) => (value.length > 0 ? value : null))
      .refine(
        (value) =>
          value === null ||
          (value.length >= 5 && value.length <= 64 && /^[A-Za-z0-9-]+$/.test(value)),
        "Microchip numbers are 5–64 letters, numbers, or dashes.",
      ),
    z.null(),
  ])
  .optional();

const optionalNullableEmail = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const trimmed = value.trim().toLowerCase();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine(
    (value) =>
      value === undefined ||
      value === null ||
      (value.length <= 254 && z.email().safeParse(value).success),
    "Enter a valid email address.",
  );

function hasAtMostThreeDecimals(value: number): boolean {
  const text = String(value);
  if (text.includes("e") || text.includes("E")) return false;
  return (text.split(".")[1]?.length ?? 0) <= 3;
}

const weightValueSchema = z
  .number()
  .finite("Enter a weight as a number.")
  .gt(0, "Weight must be greater than zero.")
  .lte(999999.999, "Weight is too large.")
  .refine(hasAtMostThreeDecimals, "Use at most three decimal places.");

const hasAnyField = (value: Record<string, unknown>) => Object.keys(value).length > 0;

/* -------------------------------------------------------------------------- */
/* Pets                                                                        */
/* -------------------------------------------------------------------------- */

export const createPetSchema = z.object({
  name: requiredText("Name", 80),
  species: requiredText("Species", 60),
  breed: nullableText(120, "Breed"),
  sex: petSexSchema.optional(),
  birthDate: optionalNullableDate("Birth date", { notFuture: true }),
  birthDateIsEstimated: z.boolean().optional(),
  microchipNumber: optionalMicrochip,
  colorMarkings: nullableText(200, "Color or markings"),
});

export const updatePetSchema = createPetSchema.partial().refine(hasAnyField, {
  message: "Nothing to update.",
});

/* -------------------------------------------------------------------------- */
/* Weight log                                                                  */
/* -------------------------------------------------------------------------- */

export const createWeightSchema = z.object({
  measuredOn: notFutureDateSchema("Measured date"),
  value: weightValueSchema,
  unit: weightUnitSchema,
  notes: nullableText(1000, "Notes"),
});

export const updateWeightSchema = z
  .object({
    measuredOn: notFutureDateSchema("Measured date").optional(),
    value: weightValueSchema.optional(),
    unit: weightUnitSchema.optional(),
    notes: nullableText(1000, "Notes"),
  })
  .refine(hasAnyField, { message: "Nothing to update." });

/* -------------------------------------------------------------------------- */
/* Health records                                                              */
/* -------------------------------------------------------------------------- */

export const createHealthRecordSchema = z.object({
  procedureType: healthProcedureTypeSchema,
  procedureName: nullableText(120, "Procedure name"),
  performedOn: notFutureDateSchema("Performed date"),
  vetName: nullableText(120, "Vet name"),
  clinicName: nullableText(120, "Clinic name"),
  notes: nullableText(5000, "Notes"),
});

export const updateHealthRecordSchema = z
  .object({
    procedureType: healthProcedureTypeSchema.optional(),
    procedureName: nullableText(120, "Procedure name"),
    performedOn: notFutureDateSchema("Performed date").optional(),
    vetName: nullableText(120, "Vet name"),
    clinicName: nullableText(120, "Clinic name"),
    notes: nullableText(5000, "Notes"),
  })
  .refine(hasAnyField, { message: "Nothing to update." });

/* -------------------------------------------------------------------------- */
/* Vaccinations                                                                */
/* -------------------------------------------------------------------------- */

export const createVaccinationSchema = z
  .object({
    vaccineName: requiredText("Vaccine name", 120),
    administeredOn: optionalNullableDate("Administered date", { notFuture: true }),
    dueOn: optionalNullableDate("Due date"),
    administeredBy: nullableText(120, "Administered by"),
    notes: nullableText(2000, "Notes"),
  })
  .superRefine((value, ctx) => {
    if (!value.administeredOn && !value.dueOn) {
      ctx.addIssue({
        code: "custom",
        path: ["dueOn"],
        message: "Add an administered date, a due date, or both.",
      });
    }
    if (
      value.administeredOn &&
      value.dueOn &&
      value.dueOn < value.administeredOn
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["dueOn"],
        message: "Due date must be on or after the administered date.",
      });
    }
  });

export const updateVaccinationSchema = z
  .object({
    vaccineName: requiredText("Vaccine name", 120).optional(),
    administeredOn: optionalNullableDate("Administered date", { notFuture: true }),
    dueOn: optionalNullableDate("Due date"),
    administeredBy: nullableText(120, "Administered by"),
    notes: nullableText(2000, "Notes"),
  })
  .refine(hasAnyField, { message: "Nothing to update." });

/* -------------------------------------------------------------------------- */
/* Insurance                                                                   */
/* -------------------------------------------------------------------------- */

export const createInsurancePolicySchema = z.object({
  provider: requiredText("Provider", 120),
  policyNumber: requiredText("Policy number", 100),
  coverageNotes: nullableText(5000, "Coverage notes"),
  claimContact: nullableText(200, "Claim contact"),
  isPrimary: z.boolean().optional(),
});

export const updateInsurancePolicySchema = z
  .object({
    provider: requiredText("Provider", 120).optional(),
    policyNumber: requiredText("Policy number", 100).optional(),
    coverageNotes: nullableText(5000, "Coverage notes"),
    claimContact: nullableText(200, "Claim contact"),
    isPrimary: z.boolean().optional(),
  })
  .refine(hasAnyField, { message: "Nothing to update." });

/* -------------------------------------------------------------------------- */
/* Emergency vets                                                              */
/* -------------------------------------------------------------------------- */

export const createEmergencyVetSchema = z.object({
  clinicName: requiredText("Clinic name", 120),
  phone: requiredText("Phone", 40),
  addressLine1: nullableText(160, "Address line 1"),
  addressLine2: nullableText(160, "Address line 2"),
  city: nullableText(100, "City"),
  region: nullableText(100, "Region"),
  postalCode: nullableText(32, "Postal code"),
  country: nullableText(80, "Country"),
  hours: nullableText(200, "Hours"),
  directions: nullableText(2000, "Directions"),
  isPrimary: z.boolean().optional(),
});

export const updateEmergencyVetSchema = z
  .object({
    clinicName: requiredText("Clinic name", 120).optional(),
    phone: requiredText("Phone", 40).optional(),
    addressLine1: nullableText(160, "Address line 1"),
    addressLine2: nullableText(160, "Address line 2"),
    city: nullableText(100, "City"),
    region: nullableText(100, "Region"),
    postalCode: nullableText(32, "Postal code"),
    country: nullableText(80, "Country"),
    hours: nullableText(200, "Hours"),
    directions: nullableText(2000, "Directions"),
    isPrimary: z.boolean().optional(),
  })
  .refine(hasAnyField, { message: "Nothing to update." });

/* -------------------------------------------------------------------------- */
/* Handling instructions                                                       */
/* -------------------------------------------------------------------------- */

const handlingContentFields = {
  careNotes: nullableText(5000, "Care notes"),
  feedingInstructions: nullableText(5000, "Feeding instructions"),
  medicationInstructions: nullableText(5000, "Medication instructions"),
  behaviorWarnings: nullableText(5000, "Behavior warnings"),
  sitterContactRules: nullableText(5000, "Sitter contact rules"),
  ownerContactName: nullableText(120, "Owner contact name"),
  ownerContactPhone: nullableText(40, "Owner contact phone"),
  ownerContactEmail: optionalNullableEmail,
  backupContactName: nullableText(120, "Backup contact name"),
  backupContactPhone: nullableText(40, "Backup contact phone"),
};

export const handlingInstructionsSchema = z.object(handlingContentFields);

/* -------------------------------------------------------------------------- */
/* Global sitting instructions                                                */
/* -------------------------------------------------------------------------- */

export const sittingInstructionKindSchema = z.enum(["house_sitting", "pet_sitting"]);
export const sittingInstructionScopeSchema = z.enum(["all_pets", "selected_pets"]);

const sittingInstructionPetIds = z
  .array(z.string().uuid("Choose a valid pet."))
  .max(200, "Choose 200 pets or fewer.")
  .optional();

export const createSittingInstructionSchema = z
  .object({
    kind: sittingInstructionKindSchema,
    title: requiredText("Title", 120),
    content: requiredText("Instructions", 20000),
    scope: sittingInstructionScopeSchema.optional().default("all_pets"),
    petIds: sittingInstructionPetIds,
  })
  .superRefine((value, ctx) => {
    if (value.scope === "selected_pets" && (!value.petIds || value.petIds.length === 0)) {
      ctx.addIssue({
        code: "custom",
        path: ["petIds"],
        message: "Choose at least one pet.",
      });
    }
  });

export const updateSittingInstructionSchema = z
  .object({
    kind: sittingInstructionKindSchema.optional(),
    title: requiredText("Title", 120).optional(),
    content: requiredText("Instructions", 20000).optional(),
    scope: sittingInstructionScopeSchema.optional(),
    petIds: sittingInstructionPetIds,
  })
  .refine(hasAnyField, { message: "Nothing to update." });

export const petSittingInstructionOverrideSchema = z.object({
  content: requiredText("Pet-specific sitting notes", 20000),
});

/* -------------------------------------------------------------------------- */
/* Sitter handoff                                                              */
/* -------------------------------------------------------------------------- */

export const sitterHandoffEmailSchema = z.object({
  to: z.preprocess(
    (value) => (typeof value === "string" ? value.trim().toLowerCase() : value),
    z.email("Enter a valid email address."),
  ),
  subject: z
    .string()
    .trim()
    .max(150, "Keep the subject to 150 characters or fewer.")
    .optional(),
  message: z
    .string()
    .trim()
    .max(2000, "Keep the message to 2000 characters or fewer.")
    .optional(),
});

/* -------------------------------------------------------------------------- */
/* Files                                                                       */
/* -------------------------------------------------------------------------- */

export const updateFileSchema = z
  .object({
    caption: nullableText(500, "Caption"),
    isPrimary: z.boolean().optional(),
  })
  .refine(hasAnyField, { message: "Nothing to update." });

/* -------------------------------------------------------------------------- */
/* Query parameter helpers                                                     */
/* -------------------------------------------------------------------------- */

function queryIssue(field: string, message: string): never {
  throw new ValidationError(message, { [field]: [message] });
}

export function parsePagination(
  searchParams: URLSearchParams,
  defaultLimit = 50,
): { page: number; limit: number } {
  const rawPage = searchParams.get("page");
  const rawLimit = searchParams.get("limit");
  const page = rawPage === null ? 1 : Number(rawPage);
  const limit = rawLimit === null ? defaultLimit : Number(rawLimit);
  if (!Number.isInteger(page) || page < 1) {
    queryIssue("page", "Page must be a whole number of 1 or more.");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    queryIssue("limit", "Limit must be a whole number between 1 and 200.");
  }
  return { page, limit };
}

export function parseIncludeArchived(searchParams: URLSearchParams): boolean {
  const raw = searchParams.get("includeArchived");
  if (raw === null) return false;
  if (raw === "true") return true;
  if (raw === "false") return false;
  queryIssue("includeArchived", "Choose true or false.");
}

export function parseDateQueryParam(
  searchParams: URLSearchParams,
  field: string,
): string | null {
  const raw = searchParams.get(field);
  if (raw === null || raw === "") return null;
  if (!isValidDateOnly(raw)) {
    queryIssue(field, `${field} must be a valid date (YYYY-MM-DD).`);
  }
  return raw;
}

export function parseUuidQueryParam(
  searchParams: URLSearchParams,
  field: string,
): string | null {
  const raw = searchParams.get(field);
  if (raw === null || raw === "") return null;
  if (!z.string().uuid().safeParse(raw).success) {
    queryIssue(field, `Choose a valid ${field}.`);
  }
  return raw;
}

export function parseEnumQueryParam<T extends string>(
  searchParams: URLSearchParams,
  field: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const raw = searchParams.get(field);
  if (raw === null || raw === "") return fallback;
  if (!(allowed as readonly string[]).includes(raw)) {
    queryIssue(field, `Choose one of: ${allowed.join(", ")}.`);
  }
  return raw as T;
}

export function parseWithinDays(
  searchParams: URLSearchParams,
  defaultDays: number,
): number {
  const raw = searchParams.get("withinDays");
  if (raw === null || raw === "") return defaultDays;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 365) {
    queryIssue("withinDays", "Use a whole number of days between 1 and 365.");
  }
  return value;
}

const PET_SORT_VALUES = [
  "name",
  "-name",
  "createdAt",
  "-createdAt",
  "updatedAt",
  "-updatedAt",
] as const;

export type PetSortParam = (typeof PET_SORT_VALUES)[number];

export function parsePetSortQuery(searchParams: URLSearchParams): PetSortParam {
  const raw = searchParams.get("sort") ?? "name";
  if (!(PET_SORT_VALUES as readonly string[]).includes(raw)) {
    queryIssue("sort", "Choose name, createdAt, or updatedAt (optionally prefixed with -).");
  }
  return raw as PetSortParam;
}

export function parseSittingInstructionKindQuery(
  searchParams: URLSearchParams,
): "house_sitting" | "pet_sitting" | null {
  const raw = searchParams.get("kind");
  if (raw === null || raw === "") return null;
  if (raw === "house_sitting" || raw === "pet_sitting") return raw;
  queryIssue("kind", "Choose house_sitting or pet_sitting.");
}

export function parseSittingInstructionScopeQuery(
  searchParams: URLSearchParams,
): "all_pets" | "selected_pets" | null {
  const raw = searchParams.get("scope");
  if (raw === null || raw === "") return null;
  if (raw === "all_pets" || raw === "selected_pets") return raw;
  queryIssue("scope", "Choose all_pets or selected_pets.");
}

export function parseSittingInstructionPetQuery(searchParams: URLSearchParams): string | null {
  const raw = searchParams.get("petId");
  if (raw === null || raw === "") return null;
  if (!z.string().uuid().safeParse(raw).success) {
    queryIssue("petId", "Choose a valid pet.");
  }
  return raw;
}

export function parseSitterHandoffFormat(searchParams: URLSearchParams): "html" | "txt" {
  const raw = searchParams.get("format");
  if (raw === null || raw === "html") return "html";
  if (raw === "txt") return "txt";
  queryIssue("format", "Choose html or txt.");
}

export function parseWeightOrderQuery(searchParams: URLSearchParams): "asc" | "desc" {
  return parseEnumQueryParam(searchParams, "order", ["asc", "desc"] as const, "desc");
}

export function parseVaccinationStatusQuery(
  searchParams: URLSearchParams,
): "all" | "upcoming" | "overdue" {
  return parseEnumQueryParam(
    searchParams,
    "status",
    ["all", "upcoming", "overdue"] as const,
    "all",
  );
}

