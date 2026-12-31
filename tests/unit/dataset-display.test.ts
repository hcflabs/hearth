import { describe, expect, it } from "vitest";
import type { DatasetColumn } from "@/server/db/schema/datasets";
import {
  buildRowPayload,
  cellInputType,
  formatCellValue,
  parseCellInput,
  toCellInputValue,
} from "@/lib/datasets";

const column = (key: string, type: DatasetColumn["type"], extra: Partial<DatasetColumn> = {}): DatasetColumn => ({
  key,
  label: key,
  type,
  ...extra,
});

describe("dataset display helpers", () => {
  it("formats booleans, dates, and empty cells", () => {
    expect(formatCellValue(true, "boolean")).toBe("Yes");
    expect(formatCellValue(false, "boolean")).toBe("No");
    expect(formatCellValue(new Date("2026-03-05T00:00:00Z"), "date")).toBe("2026-03-05");
    expect(formatCellValue("2026-03-05", "date")).toBe("2026-03-05");
    expect(formatCellValue(null, "text")).toBe("");
    expect(formatCellValue(undefined, "number")).toBe("");
    expect(formatCellValue(12.5, "number")).toBe("12.5");
    expect(formatCellValue("https://example.com", "url")).toBe("https://example.com");
  });

  it("maps each column type to the right input control", () => {
    expect(cellInputType("text")).toBe("text");
    expect(cellInputType("number")).toBe("number");
    expect(cellInputType("date")).toBe("date");
    expect(cellInputType("boolean")).toBe("checkbox");
    expect(cellInputType("url")).toBe("url");
    expect(cellInputType("select")).toBe("text");
  });

  it("prepares stored values for inline editing", () => {
    expect(toCellInputValue(true, "boolean")).toBe(true);
    expect(toCellInputValue(false, "boolean")).toBe(false);
    expect(toCellInputValue(3.5, "number")).toBe("3.5");
    expect(toCellInputValue(null, "text")).toBe("");
    expect(toCellInputValue("2026-03-05", "date")).toBe("2026-03-05");
  });

  it("parses inline inputs back into typed or empty values", () => {
    expect(parseCellInput("2.5", "number")).toBe(2.5);
    expect(parseCellInput("", "number")).toBeNull();
    expect(parseCellInput("oops", "number")).toBe("oops");
    expect(parseCellInput("  hello  ", "text")).toBe("hello");
    expect(parseCellInput("", "text")).toBeNull();
    expect(parseCellInput(true, "boolean")).toBe(true);
    expect(parseCellInput("2026-03-05", "date")).toBe("2026-03-05");
    expect(parseCellInput("", "select")).toBeNull();
  });

  it("builds a full row payload from draft cell values", () => {
    const columns = [
      column("title", "text", { required: true }),
      column("amount", "number"),
      column("done", "boolean"),
      column("where", "select", { options: ["home", "away"] }),
    ];
    expect(
      buildRowPayload(columns, {
        title: "Dune",
        amount: "42.5",
        done: true,
        where: "",
      }),
    ).toEqual({
      title: "Dune",
      amount: 42.5,
      done: true,
      where: null,
    });
  });
});
