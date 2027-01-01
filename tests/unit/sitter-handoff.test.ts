import { beforeEach, describe, expect, it } from "vitest";
import { SITTER_SAFE_FIELDS, isSitterSafeField } from "@/lib/pets/sensitivity";
import {
  SITTER_HANDOFF_SOURCE_KEYS,
  buildSitterHandoff,
  renderSitterHandoffHtml,
  renderSitterHandoffText,
  sanitizeHeaderValue,
  sitterHandoffFileName,
  sitterHandoffSlug,
  type SitterHandoffInput,
} from "@/lib/pets/sitterHandoff";
import { _resetDemoPetsForTests, handlePetsApi } from "@/demo/pets";

const FIRST_PET = "90000000-0000-4000-8000-000000000001";

const SENSITIVE_CANARIES = [
  "MICROCHIP-SECRET-985112345678903",
  "POLICY-SECRET-PG-482193",
  "HEALTH-SECRET-annual-exam",
  "VACCINE-SECRET-rabies",
  "WEIGHT-SECRET-28.4kg",
  "FILE-SECRET-biscuit-profile.jpg",
];

function sampleInput(): SitterHandoffInput {
  return {
    pet: {
      name: "Biscuit",
      species: "dog",
      breed: "Labrador Retriever",
    },
    handlingInstructions: {
      careNotes: "Loves a slow morning walk.",
      feedingInstructions: "One cup of kibble twice a day.",
      medicationInstructions: "Joint supplement with breakfast.",
      behaviorWarnings: "Nervous around bicycles.",
      sitterContactRules: "Text Maya if Biscuit skips a meal.",
      ownerContactName: "Maya Chen",
      ownerContactPhone: "+1-555-0100",
      ownerContactEmail: "maya@hearth.demo",
      backupContactName: "Sam Rivera",
      backupContactPhone: "+1-555-0101",
    },
    emergencyVet: {
      clinicName: "Riverbend Emergency Animal Hospital",
      addressLine1: "4100 River Road",
      addressLine2: null,
      city: "Springfield",
      region: "OR",
      postalCode: "97477",
      country: "USA",
      phone: "+1-555-0142",
      hours: "Open 24 hours",
      directions: "Take exit 12.",
    },
    generatedAt: "2026-12-31T12:00:00.000Z",
  };
}

function sortedKeys(value: object): string[] {
  return Object.keys(value).sort();
}

describe("sitter handoff allowlist builder", () => {
  it("only reads manifest keys tagged sitter-safe", () => {
    expect(SITTER_HANDOFF_SOURCE_KEYS.every((key) => isSitterSafeField(key))).toBe(true);
    for (const key of SITTER_HANDOFF_SOURCE_KEYS) {
      expect(SITTER_SAFE_FIELDS).toContain(key);
    }
  });

  it("emits exactly the documented handoff keys and values", () => {
    const handoff = buildSitterHandoff(sampleInput());
    expect(sortedKeys(handoff)).toEqual(
      ["care", "emergencyVet", "generatedAt", "ownerContact", "pet"].sort(),
    );
    expect(sortedKeys(handoff.pet)).toEqual(["breed", "name", "species"]);
    expect(sortedKeys(handoff.care)).toEqual([
      "behaviorWarnings",
      "careNotes",
      "feedingInstructions",
      "medicationInstructions",
      "sitterContactRules",
    ]);
    expect(sortedKeys(handoff.ownerContact)).toEqual([
      "backupName",
      "backupPhone",
      "email",
      "name",
      "phone",
    ]);
    expect(sortedKeys(handoff.emergencyVet!)).toEqual([
      "addressLine1",
      "addressLine2",
      "city",
      "clinicName",
      "country",
      "directions",
      "hours",
      "phone",
      "postalCode",
      "region",
    ]);
    expect(handoff.pet.name).toBe("Biscuit");
    expect(handoff.emergencyVet?.clinicName).toBe("Riverbend Emergency Animal Hospital");
    expect(handoff.generatedAt).toBe("2026-12-31T12:00:00.000Z");
  });

  it("ignores any non-allowlisted fields even when present on the source objects", () => {
    const input = sampleInput() as SitterHandoffInput & Record<string, unknown>;
    Object.assign(input.pet, { microchipNumber: SENSITIVE_CANARIES[0] });
    Object.assign(input, {
      insurancePolicy: { policyNumber: SENSITIVE_CANARIES[1] },
      healthRecords: [{ notes: SENSITIVE_CANARIES[2] }],
      vaccinations: [{ vaccineName: SENSITIVE_CANARIES[3] }],
      weights: [{ notes: SENSITIVE_CANARIES[4] }],
      files: [{ filename: SENSITIVE_CANARIES[5] }],
    });
    const handoff = buildSitterHandoff(input);
    const serialized = JSON.stringify(handoff);
    for (const canary of SENSITIVE_CANARIES) {
      expect(serialized).not.toContain(canary);
    }
  });

  it("handles missing handling instructions and emergency vet with explicit nulls", () => {
    const handoff = buildSitterHandoff({
      pet: { name: "Mochi", species: "cat", breed: null },
      handlingInstructions: null,
      emergencyVet: null,
      generatedAt: "2026-12-31T12:00:00.000Z",
    });
    expect(handoff.pet.breed).toBeNull();
    expect(handoff.care.careNotes).toBeNull();
    expect(handoff.ownerContact.email).toBeNull();
    expect(handoff.emergencyVet).toBeNull();

    const html = renderSitterHandoffHtml(handoff);
    const text = renderSitterHandoffText(handoff);
    expect(html).toContain("Not provided");
    expect(text).toContain("Not provided");
  });
});

describe("sitter handoff renderers", () => {
  it("renders a print-friendly HTML document with no scripts or external resources", () => {
    const html = renderSitterHandoffHtml(buildSitterHandoff(sampleInput()));
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("@media print");
    expect(html).toContain("@page { size: A4");
    expect(html).toContain('name="robots" content="noindex, nofollow"');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<link");
    expect(html).not.toContain("http://");
    expect(html).not.toContain("https://");
    expect(html).toContain("Biscuit");
    expect(html).toContain("Riverbend Emergency Animal Hospital");
    for (const canary of SENSITIVE_CANARIES) {
      expect(html).not.toContain(canary);
    }
  });

  it("escapes user-supplied HTML in the document", () => {
    const input = sampleInput();
    input.handlingInstructions!.careNotes = "<script>alert('xss')</script>";
    const html = renderSitterHandoffHtml(buildSitterHandoff(input));
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;");
  });

  it("renders the same redacted values in text form", () => {
    const handoff = buildSitterHandoff(sampleInput());
    const text = renderSitterHandoffText(handoff);
    expect(text).toContain("Pet care instructions for Biscuit");
    expect(text).toContain("Care notes: Loves a slow morning walk.");
    expect(text).toContain("Emergency vet");
    expect(text).toContain("Clinic: Riverbend Emergency Animal Hospital");
    for (const canary of SENSITIVE_CANARIES) {
      expect(text).not.toContain(canary);
    }
  });

  it("derives safe filenames and header values", () => {
    expect(sitterHandoffSlug("Biscuit")).toBe("biscuit");
    expect(sitterHandoffSlug("  Sir  Beans!! ")).toBe("sir-beans");
    expect(sitterHandoffSlug("!!!")).toBe("pet");
    const handoff = buildSitterHandoff(sampleInput());
    expect(sitterHandoffFileName(handoff, "html")).toBe("biscuit-sitter-handoff-2026-12-31.html");
    expect(sitterHandoffFileName(handoff, "txt")).toBe("biscuit-sitter-handoff-2026-12-31.txt");
    expect(sanitizeHeaderValue("Hi\r\nBcc: evil@example.com")).toBe("Hi Bcc: evil@example.com");
  });
});

describe("demo sitter handoff endpoints", () => {
  beforeEach(() => {
    _resetDemoPetsForTests();
  });

  it("previews only allowlisted fields and never leaks sensitive demo data", async () => {
    const response = handlePetsApi("GET", `/api/v1/pets/${FIRST_PET}/sitter-handoff`, "", {});
    expect(response?.status).toBe(200);
    const text = await response!.text();
    expect(text).not.toContain("985112345678903");
    expect(text).not.toContain("PG-482193");
    expect(text).not.toContain("wellness-exam-notes.pdf");
    expect(text).not.toContain("PawGuard");
    const body = JSON.parse(text) as {
      handoff: { pet: { name: string }; care: Record<string, string | null> };
    };
    expect(body.handoff.pet.name).toBe("Biscuit");
    expect(body.handoff.care.feedingInstructions).toContain("kibble");
    expect(body.handoff).not.toHaveProperty("id");
    expect(body.handoff).not.toHaveProperty("microchipNumber");
  });

  it("exports html and txt with headers and rejects unknown formats", async () => {
    const htmlResponse = handlePetsApi(
      "GET",
      `/api/v1/pets/${FIRST_PET}/sitter-handoff/export`,
      "?format=html",
      {},
    );
    expect(htmlResponse?.status).toBe(200);
    expect(htmlResponse?.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(htmlResponse?.headers.get("content-disposition")).toContain("inline");
    expect(htmlResponse?.headers.get("cache-control")).toBe("private, no-store");
    const html = await htmlResponse!.text();
    expect(html).toContain("@media print");
    expect(html).not.toContain("985112345678903");

    const txtResponse = handlePetsApi(
      "GET",
      `/api/v1/pets/${FIRST_PET}/sitter-handoff/export`,
      "?format=txt",
      {},
    );
    expect(txtResponse?.status).toBe(200);
    expect(txtResponse?.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(txtResponse?.headers.get("content-disposition")).toContain("attachment");
    const txt = await txtResponse!.text();
    expect(txt).toContain("Pet care instructions for Biscuit");
    expect(txt).not.toContain("985112345678903");

    const bad = handlePetsApi(
      "GET",
      `/api/v1/pets/${FIRST_PET}/sitter-handoff/export`,
      "?format=pdf",
      {},
    );
    expect(bad?.status).toBe(400);
    const badBody = (await bad!.json()) as { error: { code: string; issues: Record<string, string[]> } };
    expect(badBody.error.code).toBe("validation_error");
    expect(badBody.error.issues.format?.[0]).toBe("Choose html or txt.");
  });

  it("accepts a demo email action and returns 404 for archived pets", async () => {
    const email = handlePetsApi("POST", `/api/v1/pets/${FIRST_PET}/sitter-handoff/email`, "", {
      to: "sitter@example.com",
    });
    expect(email?.status).toBe(200);
    expect(await email!.json()).toEqual({ ok: true, to: "sitter@example.com" });

    handlePetsApi("DELETE", `/api/v1/pets/${FIRST_PET}`, "", {});
    const archived = handlePetsApi("GET", `/api/v1/pets/${FIRST_PET}/sitter-handoff`, "", {});
    expect(archived?.status).toBe(404);
  });
});
