import { describe, expect, it } from "vitest";
import {
  SITTING_INSTRUCTIONS_DOCUMENT_TITLE,
  buildSittingInstructionsDocument,
  resolveApplicablePets,
  sittingInstructionsDocumentLines,
  sittingInstructionsPdfFileName,
  type SittingInstructionsDocumentInput,
} from "@/lib/sitting-instructions-document";
import { renderSittingInstructionsPdf } from "@/lib/sitting-instructions-pdf";
import { inspectPdf, normalizePdfWhitespace } from "../support/pdf-inspect";

const BISCUIT = "90000000-0000-4000-8000-000000000001";
const MOCHI = "90000000-0000-4000-8000-000000000002";
const REX = "90000000-0000-4000-8000-000000000003";
const GENERATED_AT = "2027-01-01T12:00:00.000Z";

function baseInput(): SittingInstructionsDocumentInput {
  return {
    instructions: [
      {
        kind: "house_sitting",
        title: "While you're away",
        content: "Keep the doors locked and the porch light on at night. Bins go out Tuesday evening.",
        scope: "all_pets",
        petIds: [],
      },
      {
        kind: "pet_sitting",
        title: "Daily pet routine",
        content: "Fresh water at all times. Call Maya right away if a pet skips a meal.",
        scope: "selected_pets",
        petIds: [MOCHI],
      },
    ],
    pets: [
      {
        id: BISCUIT,
        name: "Biscuit",
        species: "dog",
        breed: "Labrador Retriever",
        archivedAt: null,
      },
      { id: MOCHI, name: "Mochi", species: "cat", breed: null, archivedAt: null },
      { id: REX, name: "Rex", species: "dog", breed: "Boxer", archivedAt: "2026-12-01T00:00:00.000Z" },
    ],
    handling: [
      {
        petId: BISCUIT,
        ownerContactName: "Maya Chen",
        ownerContactPhone: "+1-555-0100",
        ownerContactEmail: "maya@example.test",
        backupContactName: "Sam Rivera",
        backupContactPhone: "+1-555-0101",
      },
    ],
    emergencyVets: [
      {
        petId: BISCUIT,
        clinicName: "Riverbend Emergency Animal Hospital",
        phone: "+1-555-0142",
        addressLine1: "4100 River Road",
        addressLine2: null,
        city: "Springfield",
        region: "OR",
        postalCode: "97477",
        country: "USA",
        hours: "Open 24 hours",
      },
    ],
    generatedAt: GENERATED_AT,
  };
}

describe("sitting instructions printable document", () => {
  it("returns null when there are no instructions", () => {
    expect(buildSittingInstructionsDocument({ ...baseInput(), instructions: [] })).toBeNull();
  });

  it("resolves covered pets across all-pets and selected-pets scopes, skipping archived pets", () => {
    const input = baseInput();
    const pets = resolveApplicablePets(input.instructions, input.pets);
    expect(pets.map((pet) => pet.name)).toEqual(["Biscuit", "Mochi"]);

    const selectedOnly = resolveApplicablePets(
      [{ scope: "selected_pets", petIds: [MOCHI] }],
      input.pets,
    );
    expect(selectedOnly.map((pet) => pet.name)).toEqual(["Mochi"]);
  });

  it("keeps only human-readable content: no ids, edit metadata, or UI chrome", () => {
    const document = buildSittingInstructionsDocument(baseInput())!;
    expect(document.title).toBe(SITTING_INSTRUCTIONS_DOCUMENT_TITLE);
    expect(document.pets.map((pet) => pet.name)).toEqual(["Biscuit", "Mochi"]);
    expect(document.pets[0]).toEqual({
      name: "Biscuit",
      species: "Dog",
      breed: "Labrador Retriever",
    });
    expect(document.contacts).toEqual([
      { label: "Owner contact", value: "Maya Chen · +1-555-0100 · maya@example.test" },
      { label: "Backup contact", value: "Sam Rivera · +1-555-0101" },
    ]);
    expect(document.emergencyVets).toEqual([
      {
        clinicName: "Riverbend Emergency Animal Hospital",
        phone: "+1-555-0142",
        address: "4100 River Road, Springfield, OR, 97477, USA",
        hours: "Open 24 hours",
      },
    ]);

    const lines = sittingInstructionsDocumentLines(document).join("\n");
    expect(lines).toContain("House-sitting instructions");
    expect(lines).toContain("Pet-sitting instructions");
    expect(lines).not.toContain(BISCUIT);
    expect(lines).not.toContain(MOCHI);
    expect(lines).not.toContain("undef");
  });

  it("omits emergency contacts entirely when none exist", () => {
    const document = buildSittingInstructionsDocument({
      ...baseInput(),
      handling: [],
      emergencyVets: [],
    })!;
    expect(document.contacts).toEqual([]);
    expect(document.emergencyVets).toEqual([]);
    expect(sittingInstructionsDocumentLines(document).join("\n")).not.toContain(
      "Emergency contacts",
    );
  });

  it("derives a dated PDF filename", () => {
    expect(sittingInstructionsPdfFileName(GENERATED_AT)).toBe("sitting-instructions-2027-01-01.pdf");
  });
});

describe("sitting instructions PDF", () => {
  it("renders both instruction sections, covered pets, and emergency contacts", async () => {
    const document = buildSittingInstructionsDocument(baseInput())!;
    const pdf = await renderSittingInstructionsPdf(document);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");

    const parsed = inspectPdf(pdf);
    expect(parsed.pageCount).toBeGreaterThanOrEqual(3);
    for (const size of parsed.pageSizes) {
      expect(Math.round(size.width)).toBe(595);
      expect(Math.round(size.height)).toBe(842);
    }

    const text = normalizePdfWhitespace(parsed.text);
    expect(text).toContain("House and pet sitting instructions");
    expect(text).toContain("Generated on 2027-01-01");
    expect(text).toContain("Pets these instructions cover");
    expect(text).toContain("Biscuit — Dog · Labrador Retriever");
    expect(text).toContain("Mochi — Cat");
    expect(text).not.toContain("Rex");
    expect(text).toContain("Emergency contacts");
    expect(text).toContain("OWNER CONTACT");
    expect(text).toContain("Maya Chen");
    expect(text).toContain("BACKUP CONTACT");
    expect(text).toContain("EMERGENCY VET");
    expect(text).toContain("Riverbend Emergency Animal Hospital");
    expect(text).toContain("House-sitting instructions");
    expect(text).toContain("While you're away");
    expect(text).toContain("Keep the doors locked and the porch light on at night.");
    expect(text).toContain("Pet-sitting instructions");
    expect(text).toContain("Daily pet routine");
    expect(text).toContain("Fresh water at all times.");

    for (let page = 1; page <= parsed.pageCount; page++) {
      expect(parsed.pageTexts[page - 1]).toContain(`Page ${page} of ${parsed.pageCount}`);
    }

    for (const forbidden of [
      BISCUIT,
      MOCHI,
      REX,
      "New instructions",
      "Archive",
      "Edit",
      "Sitting instructions archived",
      "inventory",
      "Settings",
      "createdBy",
      "sitting_instruction",
    ]) {
      expect(text).not.toContain(forbidden);
    }
  });

  it("starts each instruction section on its own page", async () => {
    const document = buildSittingInstructionsDocument(baseInput())!;
    const parsed = inspectPdf(await renderSittingInstructionsPdf(document));
    const pages = parsed.pageTexts.map(normalizePdfWhitespace);

    const summaryPage = pages.findIndex((page) => page.includes("Pets these instructions cover"));
    const housePage = pages.findIndex((page) => page.includes("House-sitting instructions"));
    const petPage = pages.findIndex((page) => page.includes("Pet-sitting instructions"));
    expect(summaryPage).toBe(0);
    expect(housePage).toBeGreaterThan(summaryPage);
    expect(petPage).toBeGreaterThan(housePage);
    expect(pages[housePage]).not.toContain("Pet-sitting instructions");
    expect(pages[petPage]).not.toContain("House-sitting instructions");
  });

  it("keeps each instruction paragraph intact across page breaks", async () => {
    const entries = Array.from({ length: 10 }, (_, index) => ({
      kind: "house_sitting" as const,
      title: `Entry ${index + 1}`,
      content: `Paragraph ${index + 1}. ${"Keep the walkway clear and the spare key with Sam. ".repeat(6)}End of paragraph ${index + 1}.`,
      scope: "all_pets" as const,
      petIds: [],
    }));
    const document = buildSittingInstructionsDocument({
      ...baseInput(),
      instructions: entries,
    })!;
    const parsed = inspectPdf(await renderSittingInstructionsPdf(document));
    const pages = parsed.pageTexts.map(normalizePdfWhitespace);
    expect(parsed.pageCount).toBeGreaterThanOrEqual(3);

    for (const entry of entries) {
      const owningPages = pages.filter((page) => page.includes(`Paragraph ${entry.title.split(" ")[1]}.`));
      expect(owningPages.length).toBe(1);
      expect(owningPages[0]).toContain(`End of paragraph ${entry.title.split(" ")[1]}.`);
    }
  });

  it("renders the empty-pets notice and omits missing emergency fields", async () => {
    const document = buildSittingInstructionsDocument({
      ...baseInput(),
      instructions: [
        {
          kind: "pet_sitting",
          title: "General routine",
          content: "Fresh water and quiet mornings.",
          scope: "selected_pets",
          petIds: [],
        },
      ],
      pets: [],
      handling: [],
      emergencyVets: [],
    })!;
    const text = normalizePdfWhitespace(
      inspectPdf(await renderSittingInstructionsPdf(document)).text,
    );
    expect(text).toContain("Pets these instructions cover");
    expect(text).toContain("No pets are covered by these instructions.");
    expect(text).not.toContain("Emergency contacts");
    expect(text).toContain("Pet-sitting instructions");
    expect(text).not.toContain("House-sitting instructions");
  });
});
