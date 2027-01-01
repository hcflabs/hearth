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
    expect(computer.maintenanceRules).toEqual([]);

    const appliance = getTemplate("appliance");
    expect(appliance.typeKey).toBe("appliance");
    expect(appliance.fields.map((field) => field.key)).toEqual(
      expect.arrayContaining(["appliance_category", "model_number", "warranty_expiry"]),
    );
  });

  it("ships car and appliance templates with default maintenance rules", () => {
    const carRules = getTemplate("car").maintenanceRules;
    expect(carRules.map((rule) => rule.name).sort()).toEqual([
      "Change oil",
      "Change tires",
      "Windshield wiper replacement",
    ]);
    expect(carRules.find((rule) => rule.name === "Change tires")).toMatchObject({
      triggerType: "mileage",
      intervalValue: 50000,
      intervalUnit: "miles",
    });
    expect(carRules.find((rule) => rule.name === "Change oil")).toMatchObject({
      triggerType: "mileage",
      intervalValue: 5000,
      intervalUnit: "miles",
    });
    expect(carRules.find((rule) => rule.name === "Windshield wiper replacement")).toMatchObject({
      triggerType: "time",
      intervalValue: 12,
      intervalUnit: "months",
    });

    const applianceRules = getTemplate("appliance").maintenanceRules;
    expect(applianceRules).toHaveLength(1);
    expect(applianceRules[0]).toMatchObject({
      name: "Change filter",
      triggerType: "time",
      intervalValue: 6,
      intervalUnit: "months",
    });
  });

  it("rejects malformed maintenance rule definitions", () => {
    const base: ItemTemplate = {
      id: "rule_fixture",
      name: "Rule fixture",
      typeKey: "rule_fixture",
      description: "Fixture for maintenance rule validation",
      fields: [],
      maintenanceRules: [
        {
          key: "change_oil",
          name: "Change oil",
          description: "Change the oil.",
          triggerType: "mileage",
          intervalValue: 5000,
          intervalUnit: "miles",
        },
      ],
    };
    expect(() => validateTemplateDefinition(base)).not.toThrow();

    expect(() =>
      validateTemplateDefinition({
        ...base,
        id: "bad_mileage_unit",
        typeKey: "bad_mileage_unit",
        maintenanceRules: [
          {
            key: "change_oil",
            name: "Change oil",
            description: "Change the oil.",
            triggerType: "time",
            intervalValue: 5000,
            intervalUnit: "miles",
          },
        ],
      }),
    ).toThrow(/unit/i);

    expect(() =>
      validateTemplateDefinition({
        ...base,
        id: "missing_description",
        typeKey: "missing_description",
        maintenanceRules: [
          {
            key: "change_oil",
            name: "Change oil",
            description: "",
            triggerType: "mileage",
            intervalValue: 5000,
            intervalUnit: "miles",
          },
        ],
      }),
    ).toThrow(/description/i);

    expect(() =>
      validateTemplateDefinition({
        ...base,
        id: "manual_with_interval",
        typeKey: "manual_with_interval",
        maintenanceRules: [
          {
            key: "inspect",
            name: "Inspect",
            description: "Have a look when you remember.",
            triggerType: "manual",
            intervalValue: 5,
            intervalUnit: "miles",
          },
        ],
      }),
    ).toThrow(/manual/i);

    expect(() =>
      validateTemplateDefinition({
        ...base,
        id: "duplicate_rules",
        typeKey: "duplicate_rules",
        maintenanceRules: [
          base.maintenanceRules[0]!,
          { ...base.maintenanceRules[0]!, name: "Change oil again" },
        ],
      }),
    ).toThrow(/more than once|duplicate/i);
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
      maintenanceRules: [],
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
      maintenanceRules: [],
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
      maintenanceRules: [],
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
      maintenanceRules: [],
    };
    expect(() => validateTemplateDefinition(badDefault)).toThrow(/Year/);
  });
});
