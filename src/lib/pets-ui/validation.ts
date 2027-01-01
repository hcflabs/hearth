import { z } from "zod";
import type { PetFileKind } from "./types";

export type IssueMap = Record<string, string[]>;

export function todayDateOnly(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export const dateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-01-31.")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "That date doesn't look right.");

function notFutureDate(now: () => Date = () => new Date()) {
  return dateOnlySchema.refine((value) => value <= todayDateOnly(now()), "That date can't be in the future.");
}

const optionalNullableText = (max: number) =>
  z.union([z.string().trim().max(max, "That is a little too long."), z.null()]).optional();

const emailSchema = z
  .union([
    z
      .string()
      .trim()
      .toLowerCase()
      .max(254, "That email is too long.")
      .refine((value) => value === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), "Use an email like name@example.com."),
    z.null(),
  ])
  .optional();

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
export const petFileKindSchema = z.enum(["photo", "document", "medical_record", "insurance", "other"]);

const microchipSchema = z
  .string()
  .trim()
  .min(5, "A microchip number needs at least 5 characters.")
  .max(64, "That microchip number is too long.")
  .regex(/^[A-Za-z0-9-]+$/, "Use letters, numbers, and dashes only.");

const weightValueSchema = z
  .number()
  .finite("Enter a number.")
  .gt(0, "Weight needs to be more than zero.")
  .lte(999999.999, "That weight is too large.")
  .refine((value) => Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-9, "Use at most 3 decimals.");

export const petSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required.")
    .max(80, "That name is a little too long."),
  species: z
    .string()
    .trim()
    .min(1, "Species is required.")
    .max(60, "That species is a little too long."),
  breed: z.union([z.string().trim().max(120, "That breed is a little too long."), z.null()]),
  sex: petSexSchema,
  birthDate: z.union([notFutureDate(), z.null()]),
  birthDateIsEstimated: z.boolean(),
  microchipNumber: z.union([microchipSchema, z.null()]),
  colorMarkings: z.union([z.string().trim().max(200, "That is a little too long."), z.null()]),
});

export const petCreateSchema = petSchema;

export const petUpdateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Name is required.")
      .max(80, "That name is a little too long.")
      .optional(),
    species: z
      .string()
      .trim()
      .min(1, "Species is required.")
      .max(60, "That species is a little too long.")
      .optional(),
    breed: optionalNullableText(120),
    sex: petSexSchema.optional(),
    birthDate: z.union([notFutureDate(), z.null()]).optional(),
    birthDateIsEstimated: z.boolean().optional(),
    microchipNumber: z.union([microchipSchema, z.null()]).optional(),
    colorMarkings: optionalNullableText(200),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

export const weightSchema = z.object({
  measuredOn: notFutureDate(),
  value: weightValueSchema,
  unit: weightUnitSchema,
  notes: z.union([z.string().trim().max(1000, "Notes are a little too long."), z.null()]),
});

export const weightUpdateSchema = z
  .object({
    measuredOn: notFutureDate().optional(),
    value: weightValueSchema.optional(),
    unit: weightUnitSchema.optional(),
    notes: optionalNullableText(1000),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

const healthRecordBase = {
  procedureType: healthProcedureTypeSchema,
  procedureName: optionalNullableText(120),
  vetName: optionalNullableText(120),
  clinicName: optionalNullableText(120),
  notes: optionalNullableText(5000),
};

export const healthRecordSchema = z.object({
  ...healthRecordBase,
  performedOn: notFutureDate(),
});

export const healthRecordUpdateSchema = z
  .object({
    ...healthRecordBase,
    procedureType: healthProcedureTypeSchema.optional(),
    performedOn: notFutureDate().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

export const vaccinationSchema = z
  .object({
    vaccineName: z
      .string()
      .trim()
      .min(1, "Vaccine name is required.")
      .max(120, "That vaccine name is a little too long."),
    administeredOn: z.union([notFutureDate(), z.null()]),
    dueOn: z.union([dateOnlySchema, z.null()]),
    administeredBy: optionalNullableText(120),
    notes: optionalNullableText(2000),
  })
  .superRefine((value, ctx) => {
    if (!value.administeredOn && !value.dueOn) {
      ctx.addIssue({
        code: "custom",
        path: ["dueOn"],
        message: "Add the date it was given, or the next due date.",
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
        message: "The next due date can't be before the date it was given.",
      });
    }
  });

export const vaccinationUpdateSchema = z
  .object({
    vaccineName: z
      .string()
      .trim()
      .min(1, "Vaccine name is required.")
      .max(120, "That vaccine name is a little too long.")
      .optional(),
    administeredOn: z.union([notFutureDate(), z.null()]).optional(),
    dueOn: z.union([dateOnlySchema, z.null()]).optional(),
    administeredBy: optionalNullableText(120),
    notes: optionalNullableText(2000),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

const insuranceBase = {
  provider: z
    .string()
    .trim()
    .min(1, "Provider is required.")
    .max(120, "That provider name is a little too long."),
  policyNumber: z
    .string()
    .trim()
    .min(1, "Policy number is required.")
    .max(100, "That policy number is a little too long."),
  coverageNotes: optionalNullableText(5000),
  claimContact: optionalNullableText(200),
  isPrimary: z.boolean().optional(),
};

export const insuranceSchema = z.object(insuranceBase);

export const insuranceUpdateSchema = z
  .object({
    provider: insuranceBase.provider.optional(),
    policyNumber: insuranceBase.policyNumber.optional(),
    coverageNotes: insuranceBase.coverageNotes,
    claimContact: insuranceBase.claimContact,
    isPrimary: insuranceBase.isPrimary,
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

const emergencyVetBase = {
  clinicName: z
    .string()
    .trim()
    .min(1, "Clinic name is required.")
    .max(120, "That clinic name is a little too long."),
  phone: z
    .string()
    .trim()
    .min(1, "Phone number is required.")
    .max(40, "That phone number is a little too long."),
  addressLine1: optionalNullableText(160),
  addressLine2: optionalNullableText(160),
  city: optionalNullableText(100),
  region: optionalNullableText(100),
  postalCode: optionalNullableText(32),
  country: optionalNullableText(80),
  hours: optionalNullableText(200),
  directions: optionalNullableText(2000),
  isPrimary: z.boolean().optional(),
};

export const emergencyVetSchema = z.object(emergencyVetBase);

export const emergencyVetUpdateSchema = z
  .object({
    clinicName: emergencyVetBase.clinicName.optional(),
    phone: emergencyVetBase.phone.optional(),
    addressLine1: emergencyVetBase.addressLine1,
    addressLine2: emergencyVetBase.addressLine2,
    city: emergencyVetBase.city,
    region: emergencyVetBase.region,
    postalCode: emergencyVetBase.postalCode,
    country: emergencyVetBase.country,
    hours: emergencyVetBase.hours,
    directions: emergencyVetBase.directions,
    isPrimary: emergencyVetBase.isPrimary,
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

export const handlingInstructionsSchema = z.object({
  careNotes: optionalNullableText(5000),
  feedingInstructions: optionalNullableText(5000),
  medicationInstructions: optionalNullableText(5000),
  behaviorWarnings: optionalNullableText(5000),
  sitterContactRules: optionalNullableText(5000),
  ownerContactName: optionalNullableText(120),
  ownerContactPhone: optionalNullableText(40),
  ownerContactEmail: emailSchema,
  backupContactName: optionalNullableText(120),
  backupContactPhone: optionalNullableText(40),
});

export const sittingInstructionFormSchema = z
  .object({
    kind: z.enum(["house_sitting", "pet_sitting"]),
    title: z
      .string()
      .trim()
      .min(1, "Title is required.")
      .max(120, "That title is a little too long."),
    content: z
      .string()
      .trim()
      .min(1, "Write the instructions first.")
      .max(20000, "Those instructions are a little too long."),
    scope: z.enum(["all_pets", "selected_pets"]),
    petIds: z.array(z.string()).optional(),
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

export const petSittingOverrideFormSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Add a note for this pet first.")
    .max(20000, "That note is a little too long."),
});

export const filePatchSchema = z
  .object({
    caption: z.union([z.string().trim().max(500, "That caption is a little too long."), z.null()]).optional(),
    isPrimary: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

export interface UploadValidationInput {
  kind: PetFileKind;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

export function validateUpload(input: UploadValidationInput): IssueMap {
  const issues: IssueMap = {};
  if (!input.filename.trim()) {
    issues.file = ["Choose a file."];
  }
  if (!petFileKindSchema.safeParse(input.kind).success) {
    issues.kind = ["Choose a file type."];
  }
  const normalizedMime = input.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  const allowed = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "application/pdf",
    "text/plain",
    "text/csv",
    "application/json",
  ];
  if (!allowed.includes(normalizedMime)) {
    issues.file = ["That file type isn't supported here."];
  } else if (input.kind === "photo" && !normalizedMime.startsWith("image/")) {
    issues.file = ["Photos need to be an image file."];
  }
  if (input.sizeBytes <= 0) {
    issues.file = ["That file looks empty."];
  }
  return issues;
}

export function mergeIssues(base: IssueMap, extra: IssueMap): IssueMap {
  const merged: IssueMap = { ...base };
  for (const [key, messages] of Object.entries(extra)) {
    merged[key] = [...(merged[key] ?? []), ...messages];
  }
  return merged;
}

export function zodIssues(error: z.ZodError): IssueMap {
  const issues: IssueMap = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join(".") : "_form";
    issues[key] = [...(issues[key] ?? []), issue.message];
  }
  return issues;
}

export function parseIssues<T>(schema: z.ZodType<T>, input: unknown): { data?: T; issues: IssueMap } {
  const result = schema.safeParse(input);
  if (result.success) return { data: result.data, issues: {} };
  return { issues: zodIssues(result.error) };
}

/** Normalize an empty form string to null before building API payloads. */
export function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export type ParsedPet = z.infer<typeof petSchema>;
export type ParsedWeight = z.infer<typeof weightSchema>;
export type ParsedHealthRecord = z.infer<typeof healthRecordSchema>;
export type ParsedVaccination = z.infer<typeof vaccinationSchema>;
export type ParsedInsurance = z.infer<typeof insuranceSchema>;
export type ParsedEmergencyVet = z.infer<typeof emergencyVetSchema>;
export type ParsedHandlingInstructions = z.infer<typeof handlingInstructionsSchema>;
