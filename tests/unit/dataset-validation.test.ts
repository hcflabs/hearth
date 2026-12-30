import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/http/errors";
import { validateDatasetRow, columnsSchema } from "@/server/validation/datasets";
import type { DatasetColumn } from "@/server/db/schema/datasets";

describe("validateDatasetRow", () => {
  const columns: DatasetColumn[] = [
    { key: "title", label: "Title", type: "text", required: true },
    { key: "level", label: "Level", type: "select", options: ["low", "high"] },
    { key: "amount", label: "Amount", type: "number" },
    { key: "due", label: "Due", type: "date" },
    { key: "done", label: "Done", type: "boolean" },
    { key: "link", label: "Link", type: "url" },
  ];

  it("validates row values against column definitions", () => {
    expect(() => validateDatasetRow(columns, { title: "A", level: "high", amount: 2 })).not.toThrow();
    expect(() => validateDatasetRow(columns, { level: "medium" })).toThrow();
    expect(() => validateDatasetRow(columns, { title: "A", extra: 1 })).toThrow();
  });

  it("accepts a fully valid row and normalizes date values", () => {
    const result = validateDatasetRow(columns, {
      title: "Dune",
      level: "low",
      amount: 42.5,
      due: "2026-03-05",
      done: true,
      link: "https://example.com/book",
    });
    expect(result).toEqual({
      title: "Dune",
      level: "low",
      amount: 42.5,
      due: "2026-03-05",
      done: true,
      link: "https://example.com/book",
    });
  });

  it("rejects missing required values and empty required text", () => {
    expect(() => validateDatasetRow(columns, {})).toThrow(/required|Title/i);
    expect(() => validateDatasetRow(columns, { title: "   " })).toThrow();
    expect(() => validateDatasetRow(columns, { title: null })).toThrow();
  });

  it("rejects wrong types for every column type", () => {
    expect(() => validateDatasetRow(columns, { title: 123 })).toThrow();
    expect(() => validateDatasetRow(columns, { title: "A", amount: "12" })).toThrow();
    expect(() => validateDatasetRow(columns, { title: "A", amount: Number.NaN })).toThrow();
    expect(() => validateDatasetRow(columns, { title: "A", amount: Infinity })).toThrow();
    expect(() => validateDatasetRow(columns, { title: "A", due: "2026-13-40" })).toThrow();
    expect(() => validateDatasetRow(columns, { title: "A", due: "March 5" })).toThrow();
    expect(() => validateDatasetRow(columns, { title: "A", done: "true" })).toThrow();
    expect(() => validateDatasetRow(columns, { title: "A", link: "not a url" })).toThrow();
    expect(() => validateDatasetRow(columns, { title: "A", level: "medium" })).toThrow();
  });

  it("accepts null for optional columns and omits undefined values", () => {
    const result = validateDatasetRow(columns, {
      title: "A",
      level: null,
      amount: undefined,
      due: null,
      done: null,
      link: null,
    });
    expect(result).toEqual({ title: "A", level: null, due: null, done: null, link: null });
  });

  it("reports issues keyed by column key", () => {
    try {
      validateDatasetRow(columns, { title: "A", level: "medium", amount: "nope" });
      throw new Error("expected validateDatasetRow to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      const issues = (error as ValidationError).issues ?? {};
      expect(issues.level?.length).toBeGreaterThan(0);
      expect(issues.amount?.length).toBeGreaterThan(0);
    }
  });

  it("requires select columns to declare options and unique keys", () => {
    expect(() =>
      columnsSchema.parse([{ key: "status", label: "Status", type: "select" }]),
    ).toThrow();
    expect(() =>
      columnsSchema.parse([
        { key: "a", label: "A", type: "text" },
        { key: "a", label: "B", type: "text" },
      ]),
    ).toThrow();
    expect(() =>
      columnsSchema.parse([{ key: "flight risk", label: "X", type: "text" }]),
    ).toThrow();
  });
});
