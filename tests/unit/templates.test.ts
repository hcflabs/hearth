import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/http/errors";
import {
  COMMON_ITEM_FIELD_KEYS,
  RESERVED_TEMPLATE_FIELD_KEYS,
  getTemplate,
  listTemplates,
  loadBuiltInTemplates,
  validateTemplateDefinition,
  validateTemplateMetadata,
  type ItemTemplate,
} from "@/server/services/inventory/templates";

describe("built-in item template registry", () => {
  it("loads built-in templates for car, computer, and appliance", () => {
    const templates = listTemplates();
    const ids = templates.map((template) => template.id).sort();
    expect(ids).toEqual(["appliance", "car", "computer"]);

    const car = getTemplate("car");
    expect(car.name).toBe("Car");
    expect(car.typeKey).toBe("car");
    expect(car.fields.map((field) => field.key)).toEqual(
      expect.arrayContaining(["make", "model", "year", "vin", "license_plate", "mileage", "fuel_type"]),
    );

    const computer = getTemplate("computer");
    expect(computer.typeKey).toBe("computer");
    expect(computer.fields.map((field) => field.key)).toEqual(
      expect.arrayContaining(["cpu", "ram_gb", "storage_gb", "os", "serial_number"]),
    );

    const appliance = getTemplate("appliance");
    expect(appliance.typeKey).toBe("appliance");
    expect(appliance.fields.map((field) => field.key)).toEqual(
      expect.arrayContaining(["appliance_category", "model_number", "warranty_expiry"]),
    );
  });

  it("is idempotent when templates load again on startup", () => {
    const first = loadBuiltInTemplates();
    const second = loadBuiltInTemplates();
    expect(second.map((template) => template.id)).toEqual(first.map((template) => template.id));
  });

  it("inherits common item fields and never redefines item_code", () => {
    expect(COMMON_ITEM_FIELD_KEYS).toContain("item_code");
    expect(RESERVED_TEMPLATE_FIELD_KEYS).toContain("item_code");

    for (const template of listTemplates()) {
      const fieldKeys = template.fields.map((field) => field.key);
      for (const reserved of RESERVED_TEMPLATE_FIELD_KEYS) {
        expect(fieldKeys).not.toContain(reserved);
      }
      expect(fieldKeys).not.toContain("itemCode");
    }
  });

  it("rejects a template that redefines item_code or another common field", () => {
    const redefining: ItemTemplate = {
      id: "custom_car",
      name: "Custom car",
      typeKey: "custom_car",
      description: "Bad template",
      fields: [
        { key: "item_code", label: "Item code", dataType: "text", required: true },
      ],
    };
    expect(() => validateTemplateDefinition(redefining)).toThrow(ValidationError);
    expect(() => validateTemplateDefinition(redefining)).toThrow(/item_code/);

    const redefiningName: ItemTemplate = {
      ...redefining,
      fields: [{ key: "name", label: "Name", dataType: "text", required: true }],
    };
    expect(() => validateTemplateDefinition(redefiningName)).toThrow(/common item field/);
  });

  it("resolves templates by type key and rejects unknown templates", () => {
    expect(getTemplate("car").id).toBe("car");
    expect(() => getTemplate("spaceship")).toThrow(/couldn't find that item template/i);
  });

  it("accepts valid metadata and applies defaults for omitted optional fields", () => {
    const template: ItemTemplate = {
      id: "test_gadget",
      name: "Test gadget",
      typeKey: "test_gadget",
      description: "Unit test fixture",
      fields: [
        { key: "label", label: "Label", dataType: "text", required: true, defaultValue: "Default label" },
        { key: "count", label: "Count", dataType: "number", required: true, validation: { integer: true, min: 0 } },
        { key: "enabled", label: "Enabled", dataType: "boolean", required: false },
        { key: "kind", label: "Kind", dataType: "select", required: false, validation: { options: ["a", "b"] } },
        { key: "expires_on", label: "Expires on", dataType: "date", required: false },
      ],
    };
    validateTemplateDefinition(template);

    const normalized = validateTemplateMetadata(template, {
      count: 3,
      enabled: true,
      kind: "a",
      expires_on: "2026-12-31",
    });
    expect(normalized).toEqual({
      label: "Default label",
      count: 3,
      enabled: true,
      kind: "a",
      expires_on: "2026-12-31",
    });
  });

  it("rejects missing required fields, unknown keys, and invalid values", () => {
    const car = getTemplate("car");

    expect(() =>
      validateTemplateMetadata(car, { make: "Toyota", model: "Corolla", fuel_type: "gasoline" }),
    ).toThrow(/Year is required/);

    expect(() =>
      validateTemplateMetadata(car, {
        make: "Toyota",
        model: "Corolla",
        year: 2020,
        fuel_type: "gasoline",
        color: "red",
      }),
    ).toThrow(/color/);

    expect(() =>
      validateTemplateMetadata(car, {
        make: "Toyota",
        model: "Corolla",
        year: 2020,
        fuel_type: "steam",
      }),
    ).toThrow(/Fuel type/);

    expect(() =>
      validateTemplateMetadata(car, {
        make: "Toyota",
        model: "Corolla",
        year: 2020,
        fuel_type: "gasoline",
        vin: "BADVIN",
      }),
    ).toThrow(/VIN/);

    expect(() =>
      validateTemplateMetadata(getTemplate("computer"), {
        cpu: "Ryzen 7",
        ram_gb: 16.5,
        storage_gb: 1024,
        os: "Linux",
      }),
    ).toThrow(/whole number/);

    expect(() =>
      validateTemplateMetadata(getTemplate("appliance"), {
        appliance_category: "kitchen",
        model_number: "XYZ-1",
        warranty_expiry: "2026-02-30",
      }),
    ).toThrow(/Warranty expiry/);
  });

  it("rejects malformed template definitions", () => {
    const base: ItemTemplate = {
      id: "bad_select",
      name: "Bad select",
      typeKey: "bad_select",
      description: "Missing options",
      fields: [{ key: "kind", label: "Kind", dataType: "select", required: true }],
    };
    expect(() => validateTemplateDefinition(base)).toThrow(/options/);

    const duplicate: ItemTemplate = {
      ...base,
      fields: [
        { key: "a", label: "A", dataType: "text", required: true },
        { key: "a", label: "A again", dataType: "text", required: false },
      ],
    };
    expect(() => validateTemplateDefinition(duplicate)).toThrow(/more than once/);

    const badDefault: ItemTemplate = {
      id: "bad_default",
      name: "Bad default",
      typeKey: "bad_default",
      description: "Default violates bounds",
      fields: [
        { key: "year", label: "Year", dataType: "number", required: true, defaultValue: 99, validation: { min: 1886 } },
      ],
    };
    expect(() => validateTemplateDefinition(badDefault)).toThrow(/Year/);
  });
});
