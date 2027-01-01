import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq, inArray, sql } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { auth } from "@/server/auth";
import { createCredentialUser } from "@/server/auth/users";
import { ConflictError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import {
  archiveFieldDefinition,
  createFieldDefinition,
  getEffectiveFieldSet,
  listFieldDefinitions,
  updateFieldDefinition,
} from "@/server/services/inventory/fieldDefinitions";
import { createItem, updateItem } from "@/server/services/inventory/items";
import {
  GET as listDefinitionsRoute,
  POST as createFieldRoute,
} from "@/app/api/v1/properties/[propertyId]/field-definitions/route";
import { GET as effectiveFieldsRoute } from "@/app/api/v1/properties/[propertyId]/field-definitions/effective/route";
import {
  DELETE as deleteFieldRoute,
  PATCH as updateFieldRoute,
} from "@/app/api/v1/properties/[propertyId]/field-definitions/[definitionId]/route";

interface TestUser {
  id: string;
  actor: Actor;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `field-defs-${label}-${randomUUID()}`;
  await db.insert(user).values({
    id,
    name: `Field Defs ${label}`,
    email: `${id}@hearth.test`,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin } };
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.userId, createdUserIds));
    await db.update(properties).set({ createdBy: null }).where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdUserIds.length = 0;
  createdPropertyIds.length = 0;
}

let admin: TestUser;
let owner: TestUser;
let property: Property;
let engineFieldId: string;
let tintedFieldId: string;
let cpuScoreFieldId: string;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");

  property = await createProperty(admin.actor, {
    name: `Field Definitions ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  createdPropertyIds.push(property.id);
  await addMember(admin.actor, property.id, owner.id, "owner");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("custom field definitions", () => {
  it("creates global and template-scoped definitions and merges the effective field set", async () => {
    const inspection = await createFieldDefinition(owner.actor, property.id, {
      key: "inspection_note",
      label: "Inspection note",
      type: "text",
    });
    expect(inspection.scope).toBeNull();

    const engine = await createFieldDefinition(owner.actor, property.id, {
      key: "engine_code",
      label: "Engine code",
      type: "text",
      scope: "car",
      required: true,
      validationRules: {
        minLength: 3,
        maxLength: 20,
        pattern: "^[A-Z0-9-]+$",
        patternMessage: "Use uppercase letters, digits, or dashes.",
      },
    });
    expect(engine.scope).toBe("car");
    expect(engine.validationRules).toMatchObject({ minLength: 3, maxLength: 20 });
    engineFieldId = engine.id;

    const tinted = await createFieldDefinition(owner.actor, property.id, {
      key: "tinted",
      label: "Tinted windows",
      type: "boolean",
      scope: "car",
      defaultValue: false,
    });
    expect(tinted.scope).toBe("car");
    expect(tinted.defaultValue).toBe(false);
    tintedFieldId = tinted.id;

    const listed = await listFieldDefinitions(owner.actor, property.id);
    expect(listed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "inspection_note", scope: null }),
        expect.objectContaining({ key: "engine_code", scope: "car" }),
        expect.objectContaining({ key: "tinted", scope: "car", defaultValue: false }),
      ]),
    );

    const carEffective = await getEffectiveFieldSet(owner.actor, property.id, "car");
    expect(carEffective.templateKey).toBe("car");
    const carKeys = carEffective.fields.map((field) => field.key);
    expect(carKeys).toEqual(
      expect.arrayContaining([
        "make",
        "vin",
        "fuel_type",
        "inspection_note",
        "engine_code",
        "tinted",
      ]),
    );
    expect(carKeys).not.toContain("cpu");
    expect(carEffective.fields.find((field) => field.key === "vin")).toMatchObject({
      source: "builtin",
      scope: "car",
      required: false,
    });
    expect(carEffective.fields.find((field) => field.key === "engine_code")).toMatchObject({
      source: "custom",
      scope: "car",
      dataType: "text",
      required: true,
      definitionId: engineFieldId,
    });
    expect(carEffective.fields.find((field) => field.key === "inspection_note")).toMatchObject({
      source: "custom",
      scope: null,
    });

    const computerEffective = await getEffectiveFieldSet(owner.actor, property.id, "computer");
    const computerKeys = computerEffective.fields.map((field) => field.key);
    expect(computerKeys).toEqual(expect.arrayContaining(["cpu", "ram_gb", "inspection_note"]));
    expect(computerKeys).not.toContain("engine_code");
    expect(computerKeys).not.toContain("tinted");

    const generalEffective = await getEffectiveFieldSet(owner.actor, property.id, "general");
    expect(generalEffective.fields.map((field) => field.key)).toContain("inspection_note");
    expect(generalEffective.fields.map((field) => field.key)).not.toContain("make");
  });

  it("enforces key uniqueness per template and rejects reserved common-field collisions", async () => {
    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "ENGINE_CODE",
        label: "Duplicate engine code",
        type: "text",
        scope: "car",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "inspection_note",
        label: "Duplicate global",
        type: "text",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    // The same key may be reused on a different template.
    const computerEngine = await createFieldDefinition(owner.actor, property.id, {
      key: "engine_code",
      label: "Engine code",
      type: "text",
      scope: "computer",
    });
    expect(computerEngine.scope).toBe("computer");

    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "engine_code",
        label: "Global collision",
        type: "text",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "item_code",
        label: "Item code",
        type: "text",
      }),
    ).rejects.toMatchObject({
      message: expect.stringMatching(/reserved.*common item field/i),
    });

    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "item_code",
        label: "Item code scoped",
        type: "text",
        scope: "car",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "vin",
        label: "VIN override",
        type: "text",
        scope: "car",
      }),
    ).rejects.toMatchObject({
      message: expect.stringMatching(/already used by the built-in car template/i),
    });

    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "make",
        label: "Make global",
        type: "text",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "bad_scope",
        label: "Bad scope",
        type: "text",
        scope: "Not A Scope",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("validates rules and default values when definitions are created", async () => {
    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "bad_bounds",
        label: "Bad bounds",
        type: "number",
        scope: "computer",
        validationRules: { min: 10, max: 5 },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "bad_pattern",
        label: "Bad pattern",
        type: "text",
        scope: "computer",
        validationRules: { pattern: "(" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "wrong_rule",
        label: "Wrong rule",
        type: "text",
        scope: "computer",
        validationRules: { min: 1 },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createFieldDefinition(owner.actor, property.id, {
        key: "bad_default",
        label: "Bad default",
        type: "number",
        scope: "computer",
        defaultValue: "not a number",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const cpuScore = await createFieldDefinition(owner.actor, property.id, {
      key: "cpu_score",
      label: "CPU score",
      type: "number",
      scope: "computer",
      validationRules: { min: 0, max: 100, integer: true },
    });
    expect(cpuScore.validationRules).toEqual({ min: 0, max: 100, integer: true });
    cpuScoreFieldId = cpuScore.id;
  });

  it("validates item custom fields against the effective template field set on create and update", async () => {
    await expect(
      createItem(owner.actor, property.id, {
        name: "Missing engine code",
        type: "car",
        customFields: {},
      }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/Engine code is required/i) });

    await expect(
      createItem(owner.actor, property.id, {
        name: "Bad engine code",
        type: "car",
        customFields: { engine_code: "bad!" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const car = await createItem(owner.actor, property.id, {
      name: "Templated car",
      type: "car",
      customFields: { engine_code: "ENG-123" },
    });
    expect(car.type).toBe("car");
    expect(car.customFields).toEqual({ engine_code: "ENG-123", tinted: false });

    await expect(
      createItem(owner.actor, property.id, {
        name: "Computer with engine code",
        type: "computer",
        customFields: { engine_code: "ENG-456", cpu_score: 150 },
      }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/can't be more than 100/i) });

    await expect(
      createItem(owner.actor, property.id, {
        name: "Fractional score",
        type: "computer",
        customFields: { cpu_score: 50.5 },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createItem(owner.actor, property.id, {
        name: "Unknown custom field",
        type: "computer",
        customFields: { cpu_score: 50, bogus: true },
      }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/Unknown custom field/i) });

    const computer = await createItem(owner.actor, property.id, {
      name: "Templated computer",
      type: "computer",
      customFields: { engine_code: "ENG-456", cpu_score: 50 },
    });
    expect(computer.customFields).toEqual({ engine_code: "ENG-456", cpu_score: 50 });

    await expect(
      updateItem(owner.actor, car.id, { customFields: { engine_code: 123 } }),
    ).rejects.toBeInstanceOf(ValidationError);

    const updated = await updateItem(owner.actor, car.id, {
      customFields: { engine_code: "ENG-999" },
    });
    expect(updated.customFields).toEqual({ engine_code: "ENG-999", tinted: false });
  });

  it("updates and archives definitions, including scope changes and clear errors", async () => {
    const updated = await updateFieldDefinition(owner.actor, engineFieldId, {
      label: "Engine serial",
      validationRules: { minLength: 3, maxLength: 10, pattern: "^[A-Z0-9-]+$" },
    });
    expect(updated.label).toBe("Engine serial");
    expect(updated.validationRules).toMatchObject({ maxLength: 10 });

    await expect(
      updateFieldDefinition(owner.actor, engineFieldId, {
        validationRules: { minLength: 20, maxLength: 5 },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      updateFieldDefinition(owner.actor, engineFieldId, { key: "item_code" }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/reserved/i) });

    await expect(
      updateFieldDefinition(owner.actor, cpuScoreFieldId, {
        scope: "car",
        key: "engine_code",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    const temporary = await createFieldDefinition(owner.actor, property.id, {
      key: "last_checked",
      label: "Last checked",
      type: "date",
    });
    const rescoped = await updateFieldDefinition(owner.actor, temporary.id, {
      scope: "appliance",
      label: "Last inspected",
    });
    expect(rescoped.scope).toBe("appliance");
    expect(rescoped.label).toBe("Last inspected");
    expect(
      (await getEffectiveFieldSet(owner.actor, property.id, "appliance")).fields.map(
        (field) => field.key,
      ),
    ).toContain("last_checked");
    expect(
      (await getEffectiveFieldSet(owner.actor, property.id, "car")).fields.map(
        (field) => field.key,
      ),
    ).not.toContain("last_checked");

    await archiveFieldDefinition(owner.actor, temporary.id);
    expect(
      (await listFieldDefinitions(owner.actor, property.id)).some(
        (definition) => definition.key === "last_checked",
      ),
    ).toBe(false);
    expect(
      (await getEffectiveFieldSet(owner.actor, property.id, "appliance")).fields.map(
        (field) => field.key,
      ),
    ).not.toContain("last_checked");

    // Archiving an optional scoped field leaves item validation working.
    await archiveFieldDefinition(owner.actor, tintedFieldId);
    expect(
      (await getEffectiveFieldSet(owner.actor, property.id, "car")).fields.map(
        (field) => field.key,
      ),
    ).not.toContain("tinted");

    const events = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, property.id));
    const actions = events.map((event) => event.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "field_definition.create",
        "field_definition.update",
        "field_definition.archive",
      ]),
    );
  });

  it("serves CRUD and effective-field endpoints with authentication and clear errors", async () => {
    const editorEmail = `field-defs-editor-${randomUUID()}@hearth.test`;
    const editor = await createCredentialUser({
      email: editorEmail,
      name: "Field Route Editor",
      password: "field-route-editor-password",
    });
    createdUserIds.push(editor.id);
    await addMember(admin.actor, property.id, editor.id, "editor");

    const signIn = await auth.api.signInEmail({
      body: { email: editorEmail, password: "field-route-editor-password" },
      returnHeaders: true,
    });
    const sessionCookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(sessionCookie).toContain("=");

    const unauth = await listDefinitionsRoute(
      new Request(`http://localhost:3000/api/v1/properties/${property.id}/field-definitions`),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(unauth.status).toBe(401);

    const created = await createFieldRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${property.id}/field-definitions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: sessionCookie },
          body: JSON.stringify({
            key: "route_field",
            label: "Route field",
            type: "number",
            scope: "car",
            required: false,
            defaultValue: 5,
            validationRules: { min: 1, max: 10, integer: true },
          }),
        },
      ),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as {
      fieldDefinition: { id: string; key: string; scope: string | null; defaultValue: number };
    };
    expect(createdBody.fieldDefinition).toMatchObject({
      key: "route_field",
      scope: "car",
      defaultValue: 5,
    });

    const listed = await listDefinitionsRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${property.id}/field-definitions`,
        { headers: { cookie: sessionCookie } },
      ),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as {
      fieldDefinitions: { key: string; scope: string | null }[];
    };
    expect(
      listedBody.fieldDefinitions.find((definition) => definition.key === "route_field"),
    ).toMatchObject({ scope: "car" });

    const effectiveCar = await effectiveFieldsRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${property.id}/field-definitions/effective?template=car`,
        { headers: { cookie: sessionCookie } },
      ),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(effectiveCar.status).toBe(200);
    const effectiveCarBody = (await effectiveCar.json()) as {
      templateKey: string;
      fields: { key: string; source: string }[];
    };
    expect(effectiveCarBody.templateKey).toBe("car");
    expect(effectiveCarBody.fields.map((field) => field.key)).toEqual(
      expect.arrayContaining(["make", "route_field", "engine_code"]),
    );
    expect(effectiveCarBody.fields.find((field) => field.key === "route_field")?.source).toBe(
      "custom",
    );

    const effectiveComputer = await effectiveFieldsRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${property.id}/field-definitions/effective?type=computer`,
        { headers: { cookie: sessionCookie } },
      ),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(effectiveComputer.status).toBe(200);
    const effectiveComputerBody = (await effectiveComputer.json()) as {
      templateKey: string;
      fields: { key: string }[];
    };
    expect(effectiveComputerBody.templateKey).toBe("computer");
    expect(effectiveComputerBody.fields.map((field) => field.key)).toContain("cpu");
    expect(effectiveComputerBody.fields.map((field) => field.key)).not.toContain("route_field");

    const reserved = await createFieldRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${property.id}/field-definitions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: sessionCookie },
          body: JSON.stringify({
            key: "item_code",
            label: "Reserved",
            type: "text",
          }),
        },
      ),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    expect(reserved.status).toBe(400);
    const reservedBody = (await reserved.json()) as { error: { message: string } };
    expect(reservedBody.error.message).toMatch(/reserved.*common item field/i);

    const updated = await updateFieldRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${property.id}/field-definitions/${createdBody.fieldDefinition.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", cookie: sessionCookie },
          body: JSON.stringify({ label: "Route field renamed" }),
        },
      ),
      { params: Promise.resolve({ definitionId: createdBody.fieldDefinition.id }) },
    );
    expect(updated.status).toBe(200);
    const updatedBody = (await updated.json()) as {
      fieldDefinition: { label: string; key: string };
    };
    expect(updatedBody.fieldDefinition).toMatchObject({
      key: "route_field",
      label: "Route field renamed",
    });

    const removed = await deleteFieldRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${property.id}/field-definitions/${createdBody.fieldDefinition.id}`,
        { method: "DELETE", headers: { cookie: sessionCookie } },
      ),
      { params: Promise.resolve({ definitionId: createdBody.fieldDefinition.id }) },
    );
    expect(removed.status).toBe(200);
    const afterDelete = await effectiveFieldsRoute(
      new Request(
        `http://localhost:3000/api/v1/properties/${property.id}/field-definitions/effective?template=car`,
        { headers: { cookie: sessionCookie } },
      ),
      { params: Promise.resolve({ propertyId: property.id }) },
    );
    const afterDeleteBody = (await afterDelete.json()) as { fields: { key: string }[] };
    expect(afterDeleteBody.fields.map((field) => field.key)).not.toContain("route_field");
  });

  it("adds scoped columns and indexes and rolls back and re-applies the migration", async () => {
    const columns = await db.execute(sql`
      select column_name, data_type
      from information_schema.columns
      where table_schema = 'public' and table_name = 'item_field_definitions'
        and column_name in ('scope', 'default_value', 'validation_rules')
    `);
    const byName = new Map(
      (columns.rows as { column_name: string; data_type: string }[]).map((row) => [
        row.column_name,
        row.data_type,
      ]),
    );
    expect(byName.get("scope")).toBe("text");
    expect(byName.get("default_value")).toBe("jsonb");
    expect(byName.get("validation_rules")).toBe("jsonb");

    const indexes = await db.execute(sql`
      select indexname, indexdef from pg_indexes
      where schemaname = 'public' and tablename = 'item_field_definitions'
        and indexname in (
          'item_field_definitions_property_key_global_unique',
          'item_field_definitions_property_scope_key_unique'
        )
    `);
    expect((indexes.rows as { indexname: string }[]).map((row) => row.indexname).sort()).toEqual([
      "item_field_definitions_property_key_global_unique",
      "item_field_definitions_property_scope_key_unique",
    ]);

    const upStatements = readFileSync("drizzle/0006_custom_field_definitions.sql", "utf8")
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);
    const downStatements = readFileSync(
      "drizzle/rollbacks/0006_custom_field_definitions.down.sql",
      "utf8",
    )
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // The previous unique index was global per (property_id, key); remove
      // duplicate-scope rows so the down migration can recreate it.
      await client.query("DELETE FROM item_field_definitions");
      for (const statement of downStatements) {
        await client.query(statement);
      }
      const afterDown = await client.query(`
        select
          (select column_name from information_schema.columns
            where table_schema = 'public' and table_name = 'item_field_definitions'
              and column_name = 'scope') as scope_column,
          (select indexname from pg_indexes
            where schemaname = 'public' and tablename = 'item_field_definitions'
              and indexname = 'item_field_definitions_property_key_unique') as old_index
      `);
      expect(afterDown.rows[0]).toEqual({
        scope_column: null,
        old_index: "item_field_definitions_property_key_unique",
      });

      for (const statement of upStatements) {
        await client.query(statement);
      }
      const afterUp = await client.query(`
        select
          (select column_name from information_schema.columns
            where table_schema = 'public' and table_name = 'item_field_definitions'
              and column_name = 'scope') as scope_column,
          (select indexname from pg_indexes
            where schemaname = 'public' and tablename = 'item_field_definitions'
              and indexname = 'item_field_definitions_property_scope_key_unique') as scoped_index
      `);
      expect(afterUp.rows[0]).toEqual({
        scope_column: "scope",
        scoped_index: "item_field_definitions_property_scope_key_unique",
      });
      await client.query("ROLLBACK");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
});
