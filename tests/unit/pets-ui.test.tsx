import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { PetOverview, PET_DETAIL_TABS } from "@/components/pets/pet-detail";
import { PetsDenseList, PetsList } from "@/components/pets/pets-list";
import { PetSittingInstructions } from "@/components/pets/pet-sitting-instructions";
import {
  EXPORT_SITTING_INSTRUCTIONS_EMPTY_REASON,
  ExportSittingInstructionsButton,
  exportSittingInstructionsState,
} from "@/components/pets/sitting-instructions-export-button";
import { _resetDemoPetsForTests, handlePetsApi } from "@/demo/pets";
import type {
  HandlingInstructionsResponse,
  InsuranceListResponse,
  Pet,
  PetDetailResponse,
  PetFileListResponse,
  PetListResponse,
  VaccinationListResponse,
  VaccinationReminder,
  WeightListResponse,
} from "@/lib/pets-ui/types";

const FIRST_PET = "90000000-0000-4000-8000-000000000001";

type Json = Record<string, unknown>;

function api(method: string, path: string, search = "", body: Json = {}) {
  return handlePetsApi(method, path, search, body);
}

async function jsonOf<T>(response: Response | null): Promise<T> {
  expect(response).not.toBeNull();
  expect(response!.ok).toBe(true);
  return (await response!.json()) as T;
}

describe("Pet detail tabs", () => {
  it("covers every required section in order", () => {
    expect(PET_DETAIL_TABS.map((tab) => tab.label)).toEqual([
      "Overview",
      "Weight history",
      "Health records",
      "Vaccinations",
      "Insurance",
      "Emergency vets",
      "Handling instructions",
      "Files",
    ]);
  });
});

describe("PetOverview", () => {
  const now = "2026-12-31T12:00:00.000Z";
  const pet: Pet = {
    id: FIRST_PET,
    name: "Biscuit",
    species: "dog",
    breed: "Labrador Retriever",
    sex: "male",
    birthDate: "2020-06-01",
    birthDateIsEstimated: true,
    age: { years: 6, months: 6, days: 30 },
    primaryPhoto: null,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    microchipNumber: "985112345678903",
    colorMarkings: "Golden coat",
    createdBy: "user-1",
    updatedBy: "user-1",
    currentWeight: {
      id: "w1",
      petId: FIRST_PET,
      measuredOn: "2026-12-24",
      value: 28.4,
      unit: "kg",
      notes: null,
      normalizedGrams: 28400,
      createdBy: "user-1",
      updatedBy: "user-1",
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
    },
    counts: {
      weightEntries: 3,
      healthRecords: 2,
      vaccinations: 3,
      insurancePolicies: 1,
      emergencyVets: 1,
      files: 2,
    },
  };

  it("renders core metadata and counts from the API contract", () => {
    const html = renderToStaticMarkup(createElement(PetOverview, { pet, onSelectTab: () => {} }));
    expect(html).toContain("Core details");
    expect(html).toContain("Dog");
    expect(html).toContain("28.4 kg");
    expect(html).toContain("Weight entries");
    expect(html).toContain("Health records");
    expect(html).not.toContain("storageKey");
    expect(html).not.toContain("thumbnailStorageKey");
  });
});

describe("Sitting instructions entry points", () => {
  it("links to the household sitting instructions editor from the pets page header", () => {
    const html = renderToStaticMarkup(createElement(PetsList));
    expect(html).toContain('href="/sitting-instructions"');
    expect(html).toContain("Sitting instructions");
  });

  it("demotes the pet detail section to supplementary notes with a link to the household editor", () => {
    const html = renderToStaticMarkup(
      createElement(PetSittingInstructions, { petId: FIRST_PET, canWrite: true }),
    );
    expect(html).toContain("Pet-specific sitting notes");
    expect(html).toContain("Edit household instructions");
    expect(html).toContain('href="/sitting-instructions"');
  });
});

describe("Sitting instructions PDF export action", () => {
  it("disables export with an explanatory reason when there are no instructions", () => {
    expect(exportSittingInstructionsState({ loading: false, error: false, count: 0 })).toEqual({
      disabled: true,
      reason: EXPORT_SITTING_INSTRUCTIONS_EMPTY_REASON,
    });
    expect(
      exportSittingInstructionsState({ loading: false, error: false, count: 2 }),
    ).toEqual({ disabled: false, reason: null });
    expect(exportSittingInstructionsState({ loading: true, error: false, count: 0 }).disabled).toBe(
      true,
    );
    expect(exportSittingInstructionsState({ loading: false, error: true, count: 2 }).disabled).toBe(
      true,
    );
  });

  it("renders a disabled Export PDF button carrying the reason when nothing can be exported", () => {
    const html = renderToStaticMarkup(
      createElement(ExportSittingInstructionsButton, {
        disabled: true,
        disabledReason: EXPORT_SITTING_INSTRUCTIONS_EMPTY_REASON,
        exporting: false,
        onExport: () => undefined,
      }),
    );
    expect(html).toContain("Export PDF");
    expect(html).toContain("disabled");
    expect(html).toContain("Add sitting instructions first");
    expect(html).toContain("title=");
  });

  it("renders an enabled Export PDF button once instructions exist", () => {
    const html = renderToStaticMarkup(
      createElement(ExportSittingInstructionsButton, {
        disabled: false,
        disabledReason: null,
        exporting: false,
        onExport: () => undefined,
      }),
    );
    expect(html).toContain("Export PDF");
    expect(html).not.toContain('disabled=""');
    expect(html).not.toContain("nothing to export");
  });
});

describe("PetsDenseList", () => {
  it("renders every summary field and links to the pet detail page", () => {
    const now = "2026-12-31T12:00:00.000Z";
    const html = renderToStaticMarkup(
      createElement(PetsDenseList, {
        pets: [
          {
            id: FIRST_PET,
            name: "Biscuit",
            species: "dog",
            breed: "Labrador Retriever",
            sex: "male",
            birthDate: "2020-06-01",
            birthDateIsEstimated: true,
            age: { years: 6, months: 6, days: 30 },
            primaryPhoto: null,
            createdAt: now,
            updatedAt: now,
            archivedAt: now,
          },
        ],
      }),
    );
    expect(html).toContain(`href="/pets/${FIRST_PET}"`);
    expect(html).toContain("Biscuit");
    expect(html).toContain("Dog · Labrador Retriever");
    expect(html).toContain("~6 yrs 6 mos · Male");
    expect(html).toContain("Born Jun 1, 2020 (estimated)");
    expect(html).toContain("Archived");
    expect(html).toContain("divide-y");
    expect(html).not.toContain("grid-cols-3");
  });
});

describe("Demo pets API fixtures", () => {
  beforeEach(() => {
    _resetDemoPetsForTests();
  });

  it("lists pet summaries without leaking private or storage fields", async () => {
    const response = await jsonOf<PetListResponse>(api("GET", "/api/v1/pets"));
    expect(response.pets.length).toBeGreaterThan(0);
    expect(response.total).toBeGreaterThanOrEqual(response.pets.length);
    for (const pet of response.pets) {
      expect(pet).not.toHaveProperty("microchipNumber");
      expect(pet).not.toHaveProperty("storageKey");
      expect(pet).not.toHaveProperty("thumbnailStorageKey");
      expect(typeof pet.name).toBe("string");
    }
    expect(response.pets.map((pet) => pet.name)).toContain("Biscuit");
  });

  it("derives current weight from the latest non-archived entry", async () => {
    const detail = await jsonOf<PetDetailResponse>(api("GET", `/api/v1/pets/${FIRST_PET}`));
    expect(detail.pet.currentWeight?.measuredOn).toBeTruthy();
    expect(detail.pet.currentWeight?.value).toBe(28.4);
    expect(detail.pet.currentWeight?.unit).toBe("kg");
    expect(detail.pet.currentWeight?.normalizedGrams).toBe(28400);
    expect(detail.pet.counts.weightEntries).toBe(3);

    const weights = await jsonOf<WeightListResponse>(
      api("GET", `/api/v1/pets/${FIRST_PET}/weights`, "?order=desc"),
    );
    expect(weights.currentWeight?.id).toBe(detail.pet.currentWeight?.id);
    expect(weights.weights[0]?.measuredOn >= (weights.weights[1]?.measuredOn ?? "")).toBe(true);
  });

  it("highlights overdue and upcoming vaccinations and returns reminders", async () => {
    const vaccinations = await jsonOf<VaccinationListResponse>(
      api("GET", `/api/v1/pets/${FIRST_PET}/vaccinations`),
    );
    const statuses = vaccinations.vaccinations.map((item) => item.status);
    expect(statuses).toContain("overdue");
    expect(statuses).toContain("due_soon");
    expect(statuses).toContain("ok");

    const reminderResponse = await jsonOf<{ reminders: VaccinationReminder[] }>(
      api("GET", "/api/v1/pets/reminders"),
    );
    expect(reminderResponse.reminders.length).toBeGreaterThan(0);
    for (const reminder of reminderResponse.reminders) {
      expect(reminder.dueOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(["overdue", "due_soon"]).toContain(reminder.status);
      expect(reminder.petName).toBeTruthy();
    }
  });

  it("enforces a single primary insurance policy and emergency vet", async () => {
    const first = await jsonOf<InsuranceListResponse>(
      api("GET", `/api/v1/pets/${FIRST_PET}/insurance`),
    );
    expect(first.insurancePolicies[0]?.isPrimary).toBe(true);

    const created = api("POST", `/api/v1/pets/${FIRST_PET}/insurance`, "", {
      provider: "Second Guard",
      policyNumber: "SG-1",
      isPrimary: true,
    });
    expect(created?.status).toBe(201);
    const createdBody = (await created!.json()) as { insurancePolicy: { id: string; isPrimary: boolean } };
    expect(createdBody.insurancePolicy.isPrimary).toBe(true);

    const after = await jsonOf<InsuranceListResponse>(
      api("GET", `/api/v1/pets/${FIRST_PET}/insurance`),
    );
    const primaries = after.insurancePolicies.filter((policy) => policy.isPrimary);
    expect(primaries).toHaveLength(1);
    expect(primaries[0]?.id).toBe(createdBody.insurancePolicy.id);
  });

  it("put replaces all handling fields and delete archives them", async () => {
    const initial = await jsonOf<HandlingInstructionsResponse>(
      api("GET", `/api/v1/pets/${FIRST_PET}/handling-instructions`),
    );
    expect(initial.handlingInstructions).not.toBeNull();

    const put = api("PUT", `/api/v1/pets/${FIRST_PET}/handling-instructions`, "", {
      careNotes: "Updated care notes",
      feedingInstructions: null,
      medicationInstructions: null,
      behaviorWarnings: null,
      sitterContactRules: null,
      ownerContactName: "Maya Chen",
      ownerContactPhone: null,
      ownerContactEmail: "maya@hearth.demo",
      backupContactName: null,
      backupContactPhone: null,
    });
    expect(put?.status).toBe(200);
    const updated = (await put!.json()) as HandlingInstructionsResponse;
    expect(updated.handlingInstructions?.careNotes).toBe("Updated care notes");
    expect(updated.handlingInstructions?.feedingInstructions).toBeNull();

    const deleted = api("DELETE", `/api/v1/pets/${FIRST_PET}/handling-instructions`);
    expect(deleted?.ok).toBe(true);
    const after = await jsonOf<HandlingInstructionsResponse>(
      api("GET", `/api/v1/pets/${FIRST_PET}/handling-instructions`),
    );
    expect(after.handlingInstructions).toBeNull();
  });

  it("uploads files through metadata and rejects primary on non-photo files", async () => {
    const bad = api("POST", `/api/v1/pets/${FIRST_PET}/files`, "", {
      file: { name: "notes.pdf", type: "application/pdf", size: 1024 },
      kind: "document",
      isPrimary: true,
    });
    expect(bad?.status).toBe(400);

    const good = api("POST", `/api/v1/pets/${FIRST_PET}/files`, "", {
      file: { name: "new-photo.png", type: "image/png", size: 2048 },
      kind: "photo",
      caption: "Fresh photo",
      isPrimary: true,
    });
    expect(good?.status).toBe(201);
    const body = (await good!.json()) as { file: { id: string; contentUrl: string; isPrimary: boolean } };
    expect(body.file.contentUrl).toContain(`/api/v1/pets/${FIRST_PET}/files/${body.file.id}/content`);
    expect(body.file.isPrimary).toBe(true);

    const files = await jsonOf<PetFileListResponse>(
      api("GET", `/api/v1/pets/${FIRST_PET}/files`),
    );
    expect(files.files.filter((file) => file.isPrimary)).toHaveLength(1);
    expect(files.files[0]?.isPrimary).toBe(true);
  });

  it("archives pets out of the default list and blocks writes to archived pets", async () => {
    const deleted = api("DELETE", `/api/v1/pets/${FIRST_PET}`);
    expect(deleted?.ok).toBe(true);

    const list = await jsonOf<PetListResponse>(api("GET", "/api/v1/pets"));
    expect(list.pets.map((pet) => pet.id)).not.toContain(FIRST_PET);

    const write = api("PATCH", `/api/v1/pets/${FIRST_PET}`, "", { name: "Renamed" });
    expect(write?.status).toBe(409);

    const archived = await jsonOf<PetDetailResponse>(api("GET", `/api/v1/pets/${FIRST_PET}`));
    expect(archived.pet.archivedAt).not.toBeNull();
  });
});
