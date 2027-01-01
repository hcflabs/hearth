import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HandlingInstructionsSection } from "@/components/pets/handling-instructions-section";

describe("sitter handoff UI entry point", () => {
  it("offers a preview action from the handling instructions section", () => {
    const html = renderToStaticMarkup(
      createElement(HandlingInstructionsSection, {
        petId: "90000000-0000-4000-8000-000000000001",
        canWrite: true,
        onPetChanged: () => undefined,
      }),
    );
    expect(html).toContain("Sitter handoff");
    expect(html).toContain("Preview sitter handoff");
    expect(html).toContain("Everything else stays private.");
  });

  it("hides the preview action for read-only viewers", () => {
    const html = renderToStaticMarkup(
      createElement(HandlingInstructionsSection, {
        petId: "90000000-0000-4000-8000-000000000001",
        canWrite: false,
        onPetChanged: () => undefined,
      }),
    );
    expect(html).not.toContain("Sitter handoff");
    expect(html).not.toContain("Preview sitter handoff");
  });
});
