import { describe, expect, it } from "vitest";
import { navLayoutSchema } from "@/server/validation/nav-layout";
import { ValidationError } from "@/server/http/errors";

describe("navLayoutSchema", () => {
  it("accepts a version 1 layout", () => {
    const parsed = navLayoutSchema.safeParse({
      version: 1,
      pinned: ["inventory"],
      order: ["overview", "projects"],
      hidden: [],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a wrong version", () => {
    expect(navLayoutSchema.safeParse({ version: 2, pinned: [], order: [], hidden: [] }).success).toBe(false);
  });

  it("rejects arrays with more than 50 entries", () => {
    const order = Array.from({ length: 51 }, (_, index) => `item-${index}`);
    expect(navLayoutSchema.safeParse({ version: 1, pinned: [], order, hidden: [] }).success).toBe(false);
  });

  it("rejects ids longer than 64 characters", () => {
    expect(
      navLayoutSchema.safeParse({
        version: 1,
        pinned: ["x".repeat(65)],
        order: [],
        hidden: [],
      }).success,
    ).toBe(false);
  });

  it("rejects non-string entries", () => {
    expect(
      navLayoutSchema.safeParse({ version: 1, pinned: [], order: [42], hidden: [] }).success,
    ).toBe(false);
  });

  it("throws a ValidationError through parseBody", async () => {
    const { parseBody } = await import("@/server/validation/properties");
    expect(() => parseBody(navLayoutSchema, { version: 3 })).toThrow(ValidationError);
  });
});
