import { describe, expect, it } from "vitest";
import {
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
import {
  PET_FIELD_MANIFEST,
  PET_FIELD_SENSITIVITY,
  SITTER_SAFE_FIELDS,
  getPetFieldSensitivity,
  isSitterSafeField,
} from "@/lib/pets/sensitivity";

const TABLE_PREFIXES = [
  ["pet", pets],
  ["weight", petWeightEntries],
  ["healthRecord", petHealthRecords],
  ["vaccination", petVaccinations],
  ["insurancePolicy", petInsurancePolicies],
  ["emergencyVet", petEmergencyVets],
  ["handlingInstructions", petHandlingInstructions],
  ["petFile", petFiles],
  ["sittingInstruction", sittingInstructions],
  ["petSittingInstructionOverride", petSittingInstructionOverrides],
] as const;

const DERIVED_KEYS = [
  "pet.age",
  "pet.currentWeight",
  "pet.primaryPhoto",
  "pet.counts",
  "weight.normalizedGrams",
  "vaccination.status",
  "vaccination.daysUntilDue",
  "healthRecord.fileCount",
  "petFile.contentUrl",
  "petFile.thumbnailUrl",
  "sittingInstruction.petIds",
];

describe("pet sensitivity registry", () => {
  it("assigns exactly one tag to every manifest key", () => {
    const keys = PET_FIELD_MANIFEST.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const entry of PET_FIELD_MANIFEST) {
      expect(["public", "sitter-safe", "sensitive"]).toContain(entry.sensitivity);
      expect(PET_FIELD_SENSITIVITY[entry.key]).toBe(entry.sensitivity);
    }
  });

  it("covers every persisted Drizzle column and every derived field", () => {
    const manifestKeys = new Set(PET_FIELD_MANIFEST.map((entry) => entry.key));
    manifestKeys.delete("handoff.generatedAt");

    const schemaKeys = new Set<string>();
    for (const [prefix, table] of TABLE_PREFIXES) {
      for (const property of Object.keys(table)) {
        const value = (table as unknown as Record<string, unknown>)[property];
        if (typeof value === "object" && value !== null && "name" in value) {
          schemaKeys.add(`${prefix}.${property}`);
        }
      }
    }
    const expected = new Set([...schemaKeys, ...DERIVED_KEYS]);
    expect([...manifestKeys].sort()).toEqual([...expected].sort());
    expect(manifestKeys.size).toBe(expected.size);
  });

  it("marks handoff metadata and only the allowlisted fields sitter-safe", () => {
    expect(getPetFieldSensitivity("handoff.generatedAt")).toBe("sitter-safe");
    expect(isSitterSafeField("handoff.generatedAt")).toBe(true);
    expect(SITTER_SAFE_FIELDS).toEqual([
      "pet.name",
      "pet.species",
      "pet.breed",
      "emergencyVet.clinicName",
      "emergencyVet.addressLine1",
      "emergencyVet.addressLine2",
      "emergencyVet.city",
      "emergencyVet.region",
      "emergencyVet.postalCode",
      "emergencyVet.country",
      "emergencyVet.phone",
      "emergencyVet.hours",
      "emergencyVet.directions",
      "handlingInstructions.careNotes",
      "handlingInstructions.feedingInstructions",
      "handlingInstructions.medicationInstructions",
      "handlingInstructions.behaviorWarnings",
      "handlingInstructions.sitterContactRules",
      "handlingInstructions.ownerContactName",
      "handlingInstructions.ownerContactPhone",
      "handlingInstructions.ownerContactEmail",
      "handlingInstructions.backupContactName",
      "handlingInstructions.backupContactPhone",
      "sittingInstruction.title",
      "sittingInstruction.content",
      "petSittingInstructionOverride.content",
      "handoff.generatedAt",
    ]);
  });
});
