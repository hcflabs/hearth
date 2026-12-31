import { describe, expect, it } from "vitest";
import {
  EXPORT_MODULES,
  mapHeaders,
  parseCsv,
  stringifyCsv,
} from "@/server/services/importExport/csv";

describe("CSV parsing and serialization", () => {
  it("round-trips quoted CSV with commas and newlines", () => {
    const csv = 'name,notes\n"HVAC, unit","line one\nline two"\n';
    const rows = parseCsv(csv);
    expect(rows[1]).toEqual(["HVAC, unit", "line one\nline two"]);
    expect(stringifyCsv([["a", "b,c"]])).toBe('"a","b,c"\n');
  });

  it("handles escaped quotes, CRLF, and a UTF-8 BOM", () => {
    const rows = parseCsv('\uFEFFa,b\r\n"say ""hi""",c\r\n');
    expect(rows).toEqual([
      ["a", "b"],
      ['say "hi"', "c"],
    ]);
  });

  it("round-trips values through serialization and parsing", () => {
    const source = [
      ["name", "notes"],
      ['HVAC, unit', "line one\nline two"],
      ['say "hi"', ""],
    ];
    expect(parseCsv(stringifyCsv(source))).toEqual(source);
  });

  it("exposes the documented export modules", () => {
    expect(EXPORT_MODULES).toContain("items");
    expect(EXPORT_MODULES).toContain("dataset_rows");
    expect(EXPORT_MODULES).toContain("audit");
  });
});

describe("header mapping", () => {
  it("maps canonical names and aliases, reporting unknown headers", () => {
    const { mapped, unknown } = mapHeaders(
      ["Name", "Asset Tag", "Qty", "Condition", "Status", "Mystery"],
      "items",
    );
    expect(mapped).toEqual({
      Name: "name",
      "Asset Tag": "asset_tag",
      Qty: "quantity",
      Condition: "condition",
      Status: "status",
    });
    expect(unknown).toEqual(["Mystery"]);
  });

  it("accepts canonical snake_case headers", () => {
    const { mapped, unknown } = mapHeaders(["external_id", "name", "purchase_cost_cents"], "items");
    expect(mapped).toEqual({
      external_id: "external_id",
      name: "name",
      purchase_cost_cents: "purchase_cost_cents",
    });
    expect(unknown).toEqual([]);
  });
});
