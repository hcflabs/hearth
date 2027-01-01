import { beforeEach, describe, expect, it } from "vitest";
import { _resetDemoPetsForTests, handlePetsApi } from "@/demo/pets";
import { inspectPdf, normalizePdfWhitespace } from "../support/pdf-inspect";

const FIRST_PET = "90000000-0000-4000-8000-000000000001";
const SECOND_PET = "90000000-0000-4000-8000-000000000002";

describe("demo sitting instructions endpoints", () => {
  beforeEach(() => {
    _resetDemoPetsForTests();
  });

  it("lists seeded global house-sitting and pet-sitting documents", async () => {
    const response = handlePetsApi("GET", "/api/v1/sitting-instructions", "", {});
    expect(response?.status).toBe(200);
    const body = (await response!.json()) as {
      sittingInstructions: Array<{ kind: string; scope: string }>;
      total: number;
    };
    const kinds = body.sittingInstructions.map((item) => item.kind);
    expect(kinds).toContain("house_sitting");
    expect(kinds).toContain("pet_sitting");
    expect(body.sittingInstructions.every((item) => item.scope === "all_pets")).toBe(true);
  });

  it("creates an unscoped document and can scope it to a chosen pet subset", async () => {
    const created = handlePetsApi("POST", "/api/v1/sitting-instructions", "", {
      kind: "pet_sitting",
      title: "Biscuit only",
      content: "Give Biscuit her evening pill.",
      scope: "selected_pets",
      petIds: [FIRST_PET],
    });
    expect(created?.status).toBe(201);
    const createdBody = (await created!.json()) as {
      sittingInstruction: { id: string; petIds: string[]; scope: string };
    };
    expect(createdBody.sittingInstruction.scope).toBe("selected_pets");
    expect(createdBody.sittingInstruction.petIds).toEqual([FIRST_PET]);

    const forFirst = handlePetsApi(
      "GET",
      `/api/v1/pets/${FIRST_PET}/sitting-instructions`,
      "",
      {},
    );
    const forSecond = handlePetsApi(
      "GET",
      `/api/v1/pets/${SECOND_PET}/sitting-instructions`,
      "",
      {},
    );
    const firstBody = (await forFirst!.json()) as {
      sittingInstructions: Array<{ title: string }>;
    };
    const secondBody = (await forSecond!.json()) as {
      sittingInstructions: Array<{ title: string }>;
    };
    expect(firstBody.sittingInstructions.map((item) => item.title)).toContain("Biscuit only");
    expect(secondBody.sittingInstructions.map((item) => item.title)).not.toContain(
      "Biscuit only",
    );
  });

  it("rejects a selected scope without any pets", async () => {
    const response = handlePetsApi("POST", "/api/v1/sitting-instructions", "", {
      kind: "house_sitting",
      title: "Empty scope",
      content: "Nobody selected.",
      scope: "selected_pets",
      petIds: [],
    });
    expect(response?.status).toBe(400);
  });

  it("preserves the migrated per-pet note with a review flag and clears it when saved", async () => {
    const before = handlePetsApi(
      "GET",
      `/api/v1/pets/${FIRST_PET}/sitting-instructions`,
      "",
      {},
    );
    const beforeBody = (await before!.json()) as {
      sittingInstructions: unknown[];
      override: { content: string; needsReview: boolean } | null;
    };
    expect(beforeBody.sittingInstructions.length).toBeGreaterThan(0);
    expect(beforeBody.override?.needsReview).toBe(true);
    expect(beforeBody.override?.content).toContain("Care notes:");

    const saved = handlePetsApi(
      "PUT",
      `/api/v1/pets/${FIRST_PET}/sitting-instruction-override`,
      "",
      { content: "Reviewed note." },
    );
    expect(saved?.status).toBe(200);
    const savedBody = (await saved!.json()) as {
      override: { content: string; needsReview: boolean };
    };
    expect(savedBody.override.needsReview).toBe(false);
    expect(savedBody.override.content).toBe("Reviewed note.");
  });

  it("exports both instruction sections and the applicable pets as a PDF", async () => {
    const response = handlePetsApi("GET", "/api/v1/sitting-instructions/export", "", {});
    expect(response?.status).toBe(200);
    expect(response!.headers.get("content-type")).toBe("application/pdf");
    expect(response!.headers.get("content-disposition")).toMatch(
      /^attachment; filename="sitting-instructions-\d{4}-\d{2}-\d{2}\.pdf"$/,
    );

    const buffer = Buffer.from(await response!.arrayBuffer());
    expect(buffer.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const parsed = inspectPdf(buffer);
    const text = normalizePdfWhitespace(parsed.text);
    expect(text).toContain("House and pet sitting instructions");
    expect(text).toContain("House-sitting instructions");
    expect(text).toContain("Pet-sitting instructions");
    expect(text).toContain("While you're away");
    expect(text).toContain("Daily pet routine");
    expect(text).toContain("Pets these instructions cover");
    expect(text).toContain("Biscuit");
    expect(text).toContain("Mochi");
    expect(text).not.toContain("Edit");
    expect(text).not.toContain("New instructions");
  });

  it("returns a clear error when there is nothing to export", async () => {
    const list = handlePetsApi("GET", "/api/v1/sitting-instructions", "", {});
    const body = (await list!.json()) as { sittingInstructions: Array<{ id: string }> };
    for (const item of body.sittingInstructions) {
      handlePetsApi("DELETE", `/api/v1/sitting-instructions/${item.id}`, "", {});
    }
    const response = handlePetsApi("GET", "/api/v1/sitting-instructions/export", "", {});
    expect(response?.status).toBe(404);
    const errorBody = (await response!.json()) as { error: { code: string; message: string } };
    expect(errorBody.error.code).toBe("not_found");
    expect(errorBody.error.message).toContain("no sitting instructions to export");
  });
});
