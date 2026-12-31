import Ajv from "ajv";
import addFormats from "ajv-formats";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/http/errors";
import {
  SHARE_BOOKLET_EXCLUDED_CATEGORIES,
  SHARE_BOOKLET_KIND,
  SHAREABLE_DESIGN_FIELDS,
  SHAREABLE_PROPERTY_FIELDS,
  findPrivateFieldPaths,
  parseShareBooklet,
  redactMetricForBooklet,
  redactOwnerNotesForBooklet,
  redactPropertyMetadata,
  redactRoomForBooklet,
  validateShareBooklet,
} from "@/server/validation/share-booklet";

type JsonRecord = Record<string, unknown>;

const FIXTURE_DIR = path.join(process.cwd(), "tests", "fixtures", "share-booklet");
const VALID_DIR = path.join(FIXTURE_DIR, "valid");
const INVALID_DIR = path.join(FIXTURE_DIR, "invalid");
const SCHEMA_PATH = path.join(process.cwd(), "docs", "schemas", "share-booklet.v1.schema.json");

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const jsonSchema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as object;
const validateJsonSchema = ajv.compile(jsonSchema);

function fixtureNames(directory: string): string[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort();
}

function readFixture(directory: string, name: string): JsonRecord {
  return JSON.parse(readFileSync(path.join(directory, name), "utf8")) as JsonRecord;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function record(value: unknown): JsonRecord {
  return value as JsonRecord;
}

describe("share booklet schema and redaction rules", () => {
  it("accepts every valid fixture under both JSON Schema and the zod contract", () => {
    const names = fixtureNames(VALID_DIR);
    expect(names.length).toBeGreaterThanOrEqual(2);

    for (const name of names) {
      const doc = readFixture(VALID_DIR, name);
      const schemaOk = validateJsonSchema(doc);
      expect(schemaOk, `${name}: ${JSON.stringify(validateJsonSchema.errors)}`).toBe(true);

      const result = validateShareBooklet(doc);
      expect(result.ok, `${name} should validate`).toBe(true);
      expect(findPrivateFieldPaths(doc)).toEqual([]);
    }
  });

  it("rejects every invalid fixture and reports issues", () => {
    for (const name of fixtureNames(INVALID_DIR)) {
      if (name === "malformed.json") continue;
      const doc = readFixture(INVALID_DIR, name);
      const result = validateShareBooklet(doc);
      expect(result.ok, `${name} should be rejected`).toBe(false);
      if (!result.ok) {
        expect(Object.keys(result.issues).length, `${name} should explain why`).toBeGreaterThan(0);
      }
    }

    const malformed = readFileSync(path.join(INVALID_DIR, "malformed.json"), "utf8");
    expect(() => JSON.parse(malformed)).toThrow();
  });

  it("JSON Schema rejects structurally invalid fixtures", () => {
    const structural = [
      "unsupported-version.json",
      "wrong-kind.json",
      "missing-schema-version.json",
      "unknown-top-level-field.json",
      "missing-manifest-title.json",
      "bad-booklet-id.json",
      "invalid-locale.json",
      "invalid-currency.json",
      "invalid-property-kind.json",
      "invalid-room-type.json",
      "missing-room-name.json",
      "private-property-fields.json",
      "private-room-fields.json",
      "unknown-design-field.json",
      "private-metric-fields.json",
      "invalid-paint-hex.json",
      "invalid-room-change-status.json",
      "invalid-date.json",
      "room-design-empty.json",
      "owner-notes-missing.json",
      "owner-notes-unexpected.json",
      "owner-notes-empty.json",
      "empty-booklet.json",
    ];

    for (const name of structural) {
      const doc = readFixture(INVALID_DIR, name);
      expect(validateJsonSchema(doc), `${name} should fail JSON Schema`).toBe(false);
    }
  });

  it("zod enforces selection and cross-field invariants", () => {
    const cases: Array<[string, string]> = [
      ["room-count-mismatch.json", "manifest.selection.roomCount"],
      ["metric-count-mismatch.json", "manifest.selection.metricCount"],
      ["undeclared-design-field.json", "rooms.0.design.notes"],
      ["duplicate-room-ref.json", "rooms.1.ref"],
      ["duplicate-metric-ref.json", "metrics.1.ref"],
      ["room-design-fields-without-rooms.json", "manifest.selection.roomDesignFields"],
    ];

    for (const [name, expectedKey] of cases) {
      const result = validateShareBooklet(readFixture(INVALID_DIR, name));
      expect(result.ok, name).toBe(false);
      if (!result.ok) {
        expect(result.issues[expectedKey]?.length ?? 0, `${name} should report ${expectedKey}`).toBeGreaterThan(0);
      }
    }
  });

  it("reports incompatible versions and wrong file kinds clearly", () => {
    const minimal = readFixture(VALID_DIR, "minimal-valid.json");

    const future = validateShareBooklet({ ...clone(minimal), schemaVersion: 2 });
    expect(future.ok).toBe(false);
    if (!future.ok) {
      expect(future.issues.schemaVersion?.[0]).toContain("Expected schemaVersion 1");
    }

    const wrongKind = validateShareBooklet({ ...clone(minimal), kind: "hearth.export-bundle" });
    expect(wrongKind.ok).toBe(false);
    if (!wrongKind.ok) {
      expect(wrongKind.issues.kind?.[0]).toContain(SHARE_BOOKLET_KIND);
    }

    expect(() => parseShareBooklet({ ...clone(minimal), schemaVersion: 99 })).toThrow(ValidationError);
  });

  it("detects private fields introduced anywhere in an otherwise valid booklet", () => {
    const doc = clone(readFixture(VALID_DIR, "full-json-export.json"));
    const rooms = doc.rooms as JsonRecord[];
    const firstRoom = rooms[0]!;
    firstRoom.createdBy = "user_123";

    const metrics = doc.metrics as JsonRecord[];
    const readings = metrics[0]!.readings as JsonRecord[];
    readings[0]!.uploadedBy = "user_123";

    expect(findPrivateFieldPaths(doc)).toEqual(
      expect.arrayContaining(["$.rooms[0].createdBy", "$.metrics[0].readings[0].uploadedBy"]),
    );

    const result = validateShareBooklet(doc);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues["$.rooms[0].createdBy"]?.length).toBeGreaterThan(0);
      expect(result.issues["$.metrics[0].readings[0].uploadedBy"]?.length).toBeGreaterThan(0);
    }
  });

  it("redaction helpers strip private source fields and keep only selected design fields", () => {
    const propertySource: JsonRecord = {
      id: "11111111-1111-4111-8111-111111111111",
      slug: "maple-street",
      name: "Maple Street House",
      kind: "primary_residence",
      addressLine1: "41 Maple Street",
      addressLine2: null,
      city: "Springfield",
      region: "IL",
      postalCode: "62704",
      country: "US",
      timezone: "America/Chicago",
      currency: "usd",
      notes: "Gate code 1234",
      createdBy: "user_123",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      archivedAt: null,
    };
    const property = redactPropertyMetadata(propertySource);
    expect(Object.keys(property).sort()).toEqual([...SHAREABLE_PROPERTY_FIELDS].sort());
    expect(property.currency).toBe("USD");
    expect(property).not.toHaveProperty("notes");
    expect(property).not.toHaveProperty("createdBy");

    const roomSource: JsonRecord = {
      id: "22222222-2222-4222-8222-222222222222",
      propertyId: "33333333-3333-4333-8333-333333333333",
      name: "Kitchen",
      roomType: "kitchen",
      notes: "South-facing window over the sink.",
      paintColor: "Sage",
      paintColorHex: "#A7B39A",
      paintBrand: "Benjamin Moore",
      paintFinish: "Eggshell",
      paintCode: "OC-123",
      sortOrder: 1,
      createdBy: "user_123",
      updatedBy: "user_456",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      archivedAt: null,
    };
    const changes: JsonRecord[] = [
      {
        id: "44444444-4444-4444-8444-444444444444",
        propertyId: "33333333-3333-4333-8333-333333333333",
        roomId: "22222222-2222-4222-8222-222222222222",
        title: "Repaint upper cabinets",
        description: "Cream lacquer with soft-close hinges.",
        status: "planned",
        projectId: "55555555-5555-4555-8555-555555555555",
        createdBy: "user_123",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ];

    const room = redactRoomForBooklet("room-kitchen", roomSource, changes, SHAREABLE_DESIGN_FIELDS);
    expect(room).toEqual({
      ref: "room-kitchen",
      name: "Kitchen",
      roomType: "kitchen",
      design: {
        notes: "South-facing window over the sink.",
        paintColor: "Sage",
        paintColorHex: "#A7B39A",
        paintBrand: "Benjamin Moore",
        paintFinish: "Eggshell",
        paintCode: "OC-123",
        changes: [
          {
            title: "Repaint upper cabinets",
            description: "Cream lacquer with soft-close hinges.",
            status: "planned",
          },
        ],
      },
    });
    expect(JSON.stringify(room)).not.toMatch(/createdBy|projectId|propertyId|sortOrder/);

    const partialRoom = redactRoomForBooklet("room-kitchen", roomSource, changes, ["paintColor"]);
    expect(partialRoom).toEqual({
      ref: "room-kitchen",
      name: "Kitchen",
      roomType: "kitchen",
      design: { paintColor: "Sage" },
    });

    const metricSource: JsonRecord = {
      id: "66666666-6666-4666-8666-666666666666",
      propertyId: "33333333-3333-4333-8333-333333333333",
      name: "Electricity use",
      description: "Monthly meter reading in kilowatt-hours.",
      kind: "measurement",
      unit: "kWh",
      category: "Utilities",
      aggregation: "sum",
      targetValue: "900.0000",
      isActive: true,
      createdBy: "user_123",
      updatedBy: "user_456",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      archivedAt: null,
    };
    const readings: JsonRecord[] = [
      {
        id: "77777777-7777-4777-8777-777777777777",
        metricId: "66666666-6666-4666-8666-666666666666",
        propertyId: "33333333-3333-4333-8333-333333333333",
        value: "712.5000",
        recordedOn: "2026-10-01",
        notes: null,
        createdBy: "user_123",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    const metric = redactMetricForBooklet("metric-electricity", metricSource, readings);
    expect(metric).toEqual({
      ref: "metric-electricity",
      name: "Electricity use",
      description: "Monthly meter reading in kilowatt-hours.",
      kind: "measurement",
      unit: "kWh",
      category: "Utilities",
      aggregation: "sum",
      targetValue: 900,
      readings: [{ recordedOn: "2026-10-01", value: 712.5, notes: null }],
    });
    expect(JSON.stringify(metric)).not.toMatch(/createdBy|propertyId|isActive/);

    const ownerNotes = redactOwnerNotesForBooklet({
      intro: "Thank you for taking care of this house.",
      entries: [
        {
          id: "88888888-8888-4888-8888-888888888888",
          title: "Trash and recycling",
          body: "Collection is Tuesday morning.",
          createdBy: "user_123",
        },
      ],
      createdBy: "user_123",
    });
    expect(ownerNotes).toEqual({
      intro: "Thank you for taking care of this house.",
      entries: [{ title: "Trash and recycling", body: "Collection is Tuesday morning." }],
    });

    const assembled = {
      schemaVersion: 1,
      kind: SHARE_BOOKLET_KIND,
      manifest: {
        bookletId: "5f0c9d2e-1b7a-4c3d-9e2f-8a1b2c3d4e5f",
        title: "Redacted Maple Street booklet",
        createdAt: "2026-12-31T18:00:00.000Z",
        locale: "en-US",
        sourceProperty: property,
        selection: {
          roomCount: 1,
          metricCount: 1,
          roomDesignFields: [...SHAREABLE_DESIGN_FIELDS],
          includeOwnerNotes: true,
        },
        redaction: {
          policyVersion: "1",
          mode: "omit",
          excludedCategories: [...SHARE_BOOKLET_EXCLUDED_CATEGORIES],
        },
      },
      rooms: [room],
      metrics: [metric],
      ownerNotes,
      exportMetadata: {
        format: "json",
        exportedAt: "2026-12-31T18:05:00.000Z",
        generator: { name: "hearth", version: "0.1.0" },
      },
    };
    expect(validateShareBooklet(assembled).ok).toBe(true);
  });

  it("rejects oversized and out-of-range values", () => {
    const full = readFixture(VALID_DIR, "full-json-export.json");
    const minimal = readFixture(VALID_DIR, "minimal-valid.json");

    const mutations: Array<[JsonRecord, (doc: JsonRecord) => void]> = [
      [
        clone(full),
        (doc) => {
          record(doc.manifest).title = "x".repeat(201);
        },
      ],
      [
        clone(full),
        (doc) => {
          record(record(doc.manifest).sourceProperty).timezone = "x".repeat(101);
        },
      ],
      [
        clone(minimal),
        (doc) => {
          (doc.rooms as JsonRecord[])[0]!.name = "x".repeat(121);
        },
      ],
      [
        clone(full),
        (doc) => {
          record(doc.ownerNotes).intro = "x".repeat(5001);
        },
      ],
      [
        clone(full),
        (doc) => {
          (doc.metrics as JsonRecord[])[0]!.targetValue = 1_000_000_000_001;
        },
      ],
      [
        clone(full),
        (doc) => {
          const metrics = doc.metrics as JsonRecord[];
          const readings = metrics[0]!.readings as JsonRecord[];
          readings[0]!.value = -1_000_000_000_001;
        },
      ],
    ];

    for (const [doc, mutate] of mutations) {
      mutate(doc);
      expect(validateShareBooklet(doc).ok).toBe(false);
    }
  });

  it("parseShareBooklet returns the typed booklet for valid input", () => {
    const booklet = parseShareBooklet(readFixture(VALID_DIR, "minimal-valid.json"));
    expect(booklet.kind).toBe(SHARE_BOOKLET_KIND);
    expect(booklet.schemaVersion).toBe(1);
    expect(booklet.rooms).toHaveLength(1);
  });
});
