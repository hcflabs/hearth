import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  numeric,
  primaryKey,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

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

export type SittingInstructionKind = "house_sitting" | "pet_sitting";

export type SittingInstructionScope = "all_pets" | "selected_pets";

export const pets = pgTable(
  "pets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    species: text("species").notNull(),
    breed: text("breed"),
    sex: text("sex").$type<PetSex>().notNull().default("unknown"),
    birthDate: date("birth_date", { mode: "string" }),
    birthDateIsEstimated: boolean("birth_date_is_estimated").notNull().default(false),
    microchipNumber: text("microchip_number"),
    colorMarkings: text("color_markings"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("pets_archived_idx").on(table.archivedAt),
    index("pets_name_idx").on(table.name),
    uniqueIndex("pets_microchip_number_unique")
      .on(table.microchipNumber)
      .where(sql`microchip_number IS NOT NULL`),
  ],
);

export const petWeightEntries = pgTable(
  "pet_weight_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    petId: uuid("pet_id")
      .notNull()
      .references(() => pets.id, { onDelete: "cascade" }),
    measuredOn: date("measured_on", { mode: "string" }).notNull(),
    value: numeric("weight_value", { precision: 9, scale: 3 }).notNull(),
    unit: text("weight_unit").$type<WeightUnit>().notNull(),
    notes: text("notes"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [index("pet_weight_entries_pet_date_idx").on(table.petId, table.measuredOn)],
);

export const petHealthRecords = pgTable(
  "pet_health_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    petId: uuid("pet_id")
      .notNull()
      .references(() => pets.id, { onDelete: "cascade" }),
    procedureType: text("procedure_type").$type<HealthProcedureType>().notNull(),
    procedureName: text("procedure_name"),
    performedOn: date("performed_on", { mode: "string" }).notNull(),
    vetName: text("vet_name"),
    clinicName: text("clinic_name"),
    notes: text("notes"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("pet_health_records_pet_date_idx").on(table.petId, table.performedOn),
  ],
);

export const petVaccinations = pgTable(
  "pet_vaccinations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    petId: uuid("pet_id")
      .notNull()
      .references(() => pets.id, { onDelete: "cascade" }),
    vaccineName: text("vaccine_name").notNull(),
    administeredOn: date("administered_on", { mode: "string" }),
    dueOn: date("due_on", { mode: "string" }),
    administeredBy: text("administered_by"),
    notes: text("notes"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("pet_vaccinations_pet_due_idx").on(table.petId, table.dueOn),
    index("pet_vaccinations_due_idx").on(table.dueOn),
  ],
);

export const petInsurancePolicies = pgTable(
  "pet_insurance_policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    petId: uuid("pet_id")
      .notNull()
      .references(() => pets.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    policyNumber: text("policy_number").notNull(),
    coverageNotes: text("coverage_notes"),
    claimContact: text("claim_contact"),
    isPrimary: boolean("is_primary").notNull().default(true),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("pet_insurance_policies_pet_idx").on(table.petId),
    uniqueIndex("pet_insurance_policies_one_primary_unique")
      .on(table.petId)
      .where(sql`is_primary AND archived_at IS NULL`),
  ],
);

export const petEmergencyVets = pgTable(
  "pet_emergency_vets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    petId: uuid("pet_id")
      .notNull()
      .references(() => pets.id, { onDelete: "cascade" }),
    clinicName: text("clinic_name").notNull(),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    region: text("region"),
    postalCode: text("postal_code"),
    country: text("country"),
    phone: text("phone").notNull(),
    hours: text("hours"),
    directions: text("directions"),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("pet_emergency_vets_pet_idx").on(table.petId),
    uniqueIndex("pet_emergency_vets_one_primary_unique")
      .on(table.petId)
      .where(sql`is_primary AND archived_at IS NULL`),
  ],
);

export const petHandlingInstructions = pgTable(
  "pet_handling_instructions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    petId: uuid("pet_id")
      .notNull()
      .references(() => pets.id, { onDelete: "cascade" }),
    careNotes: text("care_notes"),
    feedingInstructions: text("feeding_instructions"),
    medicationInstructions: text("medication_instructions"),
    behaviorWarnings: text("behavior_warnings"),
    sitterContactRules: text("sitter_contact_rules"),
    ownerContactName: text("owner_contact_name"),
    ownerContactPhone: text("owner_contact_phone"),
    ownerContactEmail: text("owner_contact_email"),
    backupContactName: text("backup_contact_name"),
    backupContactPhone: text("backup_contact_phone"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("pet_handling_instructions_one_active_unique")
      .on(table.petId)
      .where(sql`archived_at IS NULL`),
  ],
);

export const sittingInstructions = pgTable(
  "sitting_instructions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").$type<SittingInstructionKind>().notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    scope: text("scope").$type<SittingInstructionScope>().notNull().default("all_pets"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("sitting_instructions_kind_idx").on(table.kind),
    index("sitting_instructions_archived_idx").on(table.archivedAt),
  ],
);

export const sittingInstructionPets = pgTable(
  "sitting_instruction_pets",
  {
    instructionId: uuid("instruction_id")
      .notNull()
      .references(() => sittingInstructions.id, { onDelete: "cascade" }),
    petId: uuid("pet_id")
      .notNull()
      .references(() => pets.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.instructionId, table.petId],
      name: "sitting_instruction_pets_pk",
    }),
    index("sitting_instruction_pets_pet_idx").on(table.petId),
    index("sitting_instruction_pets_instruction_idx").on(table.instructionId),
  ],
);

export const petSittingInstructionOverrides = pgTable(
  "pet_sitting_instruction_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    petId: uuid("pet_id")
      .notNull()
      .references(() => pets.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    needsReview: boolean("needs_review").notNull().default(false),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("pet_sitting_instruction_overrides_pet_idx").on(table.petId),
    uniqueIndex("pet_sitting_instruction_overrides_one_active_unique")
      .on(table.petId)
      .where(sql`archived_at IS NULL`),
  ],
);

export const petFiles = pgTable(
  "pet_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    petId: uuid("pet_id")
      .notNull()
      .references(() => pets.id, { onDelete: "cascade" }),
    healthRecordId: uuid("health_record_id").references(() => petHealthRecords.id, {
      onDelete: "cascade",
    }),
    kind: text("kind").$type<PetFileKind>().notNull(),
    filename: text("filename").notNull(),
    caption: text("caption"),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageKey: text("storage_key").notNull(),
    thumbnailStorageKey: text("thumbnail_storage_key"),
    isPrimary: boolean("is_primary").notNull().default(false),
    uploadedBy: text("uploaded_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("pet_files_pet_health_idx").on(table.petId, table.healthRecordId),
    index("pet_files_pet_kind_idx").on(table.petId, table.kind),
    uniqueIndex("pet_files_storage_key_unique").on(table.storageKey),
    uniqueIndex("pet_files_one_primary_profile_photo_unique")
      .on(table.petId)
      .where(sql`is_primary AND health_record_id IS NULL AND kind = 'photo'`),
  ],
);
