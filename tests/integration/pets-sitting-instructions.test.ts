import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import {
  petEmergencyVets,
  petHandlingInstructions,
  petSittingInstructionOverrides,
  pets,
  sittingInstructionPets,
  sittingInstructions,
} from "@/server/db/schema/pets";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { createTokenKey } from "@/server/services/tokens";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import {
  GET as listSittingRoute,
  POST as createSittingRoute,
} from "@/app/api/v1/sitting-instructions/route";
import {
  DELETE as deleteSittingRoute,
  GET as getSittingRoute,
  PATCH as patchSittingRoute,
} from "@/app/api/v1/sitting-instructions/[instructionId]/route";
import { GET as petSittingRoute } from "@/app/api/v1/pets/[petId]/sitting-instructions/route";
import { GET as exportSittingRoute } from "@/app/api/v1/sitting-instructions/export/route";
import { inspectPdf, normalizePdfWhitespace } from "../support/pdf-inspect";
import {
  DELETE as deleteOverrideRoute,
  GET as getOverrideRoute,
  PUT as putOverrideRoute,
} from "@/app/api/v1/pets/[petId]/sitting-instruction-override/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

type RouteHandler = (
  request: Request,
  context?: { params: Promise<Record<string, string>> },
) => Promise<Response>;

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];
const createdPetIds: string[] = [];
const createdInstructionIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t900-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin }, email };
}

async function cleanup(): Promise<void> {
  if (createdInstructionIds.length > 0) {
    await db.delete(sittingInstructions).where(inArray(sittingInstructions.id, createdInstructionIds));
  }
  if (createdPetIds.length > 0) {
    await db.delete(pets).where(inArray(pets.id, createdPetIds));
  }
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(apiTokens).where(inArray(apiTokens.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
    await db.delete(account).where(inArray(account.userId, createdUserIds));
    await db.delete(session).where(inArray(session.userId, createdUserIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.userId, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdInstructionIds.length = 0;
  createdPetIds.length = 0;
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
}

async function callJson(
  handler: RouteHandler,
  method: string,
  url: string,
  token: string | null,
  body?: unknown,
  params?: Record<string, string>,
) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const request = new Request(`http://localhost${url}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const response = await handler(
    request,
    params ? { params: Promise.resolve(params) } : undefined,
  );
  const text = await response.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: response.status, json: json as any, text };
}

async function seedPet(name: string, archived = false): Promise<string> {
  const [row] = await db
    .insert(pets)
    .values({
      name,
      species: "dog",
      archivedAt: archived ? new Date() : null,
    })
    .returning({ id: pets.id });
  const id = row!.id;
  createdPetIds.push(id);
  return id;
}

let admin: TestUser;
let regular: TestUser;
let writeToken: string;
let readToken: string;
let adminToken: string;
let property: Property;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  regular = await makeUser("regular");
  property = await createProperty(admin.actor, {
    name: `Sitting Property ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  createdPropertyIds.push(property.id);
  await addMember(admin.actor, property.id, regular.id, "owner");

  writeToken = (
    await createTokenKey(regular.actor, { name: "sitting-write", scopes: ["read", "write"] })
  ).token;
  readToken = (
    await createTokenKey(regular.actor, { name: "sitting-read", scopes: ["read"] })
  ).token;
  adminToken = (
    await createTokenKey(admin.actor, { name: "sitting-admin", scopes: ["read", "write"] })
  ).token;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("global sitting instruction routes", () => {
  it("requires authentication on every sitting endpoint", async () => {
    const dummyPet = randomUUID();
    const dummyInstruction = randomUUID();
    const calls: Array<[unknown, string, string, Record<string, string>?]> = [
      [listSittingRoute, "GET", "/api/v1/sitting-instructions"],
      [createSittingRoute, "POST", "/api/v1/sitting-instructions"],
      [exportSittingRoute, "GET", "/api/v1/sitting-instructions/export"],
      [getSittingRoute, "GET", `/api/v1/sitting-instructions/${dummyInstruction}`, { instructionId: dummyInstruction }],
      [patchSittingRoute, "PATCH", `/api/v1/sitting-instructions/${dummyInstruction}`, { instructionId: dummyInstruction }],
      [deleteSittingRoute, "DELETE", `/api/v1/sitting-instructions/${dummyInstruction}`, { instructionId: dummyInstruction }],
      [petSittingRoute, "GET", `/api/v1/pets/${dummyPet}/sitting-instructions`, { petId: dummyPet }],
      [getOverrideRoute, "GET", `/api/v1/pets/${dummyPet}/sitting-instruction-override`, { petId: dummyPet }],
      [putOverrideRoute, "PUT", `/api/v1/pets/${dummyPet}/sitting-instruction-override`, { petId: dummyPet }],
      [deleteOverrideRoute, "DELETE", `/api/v1/pets/${dummyPet}/sitting-instruction-override`, { petId: dummyPet }],
    ];
    for (const [handler, method, url, params] of calls) {
      const result = await callJson(
        handler as RouteHandler,
        method,
        url,
        null,
        undefined,
        params,
      );
      expect(result.status, `${method} ${url}`).toBe(401);
    }
  });

  it("creates a global document with no pet selected, scopes it to a subset, and archives it", async () => {
    const biscuit = await seedPet("Biscuit");
    const mochi = await seedPet("Mochi");

    const created = await callJson(
      createSittingRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/sitting-instructions",
      writeToken,
      {
        kind: "house_sitting",
        title: "While you're away",
        content: "Lock up, bins out Tuesday.",
      },
    );
    expect(created.status).toBe(201);
    const instruction = created.json.sittingInstruction;
    createdInstructionIds.push(instruction.id);
    expect(instruction.scope).toBe("all_pets");
    expect(instruction.petIds).toEqual([]);
    expect(instruction.createdBy).toBe(regular.id);

    const allPets = await callJson(
      petSittingRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${biscuit}/sitting-instructions`,
      readToken,
      undefined,
      { petId: biscuit },
    );
    expect(allPets.status).toBe(200);
    expect(allPets.json.sittingInstructions.map((item: { id: string }) => item.id)).toContain(
      instruction.id,
    );

    const scoped = await callJson(
      patchSittingRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/sitting-instructions/${instruction.id}`,
      writeToken,
      { scope: "selected_pets", petIds: [biscuit] },
      { instructionId: instruction.id },
    );
    expect(scoped.status).toBe(200);
    expect(scoped.json.sittingInstruction.scope).toBe("selected_pets");
    expect(scoped.json.sittingInstruction.petIds).toEqual([biscuit]);

    const biscuitDocs = await callJson(
      petSittingRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${biscuit}/sitting-instructions`,
      readToken,
      undefined,
      { petId: biscuit },
    );
    expect(biscuitDocs.json.sittingInstructions.map((item: { id: string }) => item.id)).toContain(
      instruction.id,
    );
    const mochiDocs = await callJson(
      petSittingRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${mochi}/sitting-instructions`,
      readToken,
      undefined,
      { petId: mochi },
    );
    expect(
      mochiDocs.json.sittingInstructions.map((item: { id: string }) => item.id),
    ).not.toContain(instruction.id);

    const petFiltered = await callJson(
      listSittingRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/sitting-instructions?petId=${biscuit}`,
      readToken,
    );
    expect(petFiltered.status).toBe(200);
    expect(petFiltered.json.total).toBeGreaterThanOrEqual(1);

    const archived = await callJson(
      deleteSittingRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/sitting-instructions/${instruction.id}`,
      writeToken,
      undefined,
      { instructionId: instruction.id },
    );
    expect(archived.status).toBe(200);

    const afterArchive = await callJson(
      petSittingRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${biscuit}/sitting-instructions`,
      readToken,
      undefined,
      { petId: biscuit },
    );
    expect(
      afterArchive.json.sittingInstructions.map((item: { id: string }) => item.id),
    ).not.toContain(instruction.id);

    const badScope = await callJson(
      createSittingRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/sitting-instructions",
      writeToken,
      {
        kind: "pet_sitting",
        title: "Only one pet",
        content: "Give Biscuit her pills.",
        scope: "selected_pets",
        petIds: [],
      },
    );
    expect(badScope.status).toBe(400);
    expect(badScope.json.error.issues.petIds).toBeTruthy();

    const unknownPet = await callJson(
      createSittingRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/sitting-instructions",
      writeToken,
      {
        kind: "pet_sitting",
        title: "Unknown pet",
        content: "Give pills.",
        scope: "selected_pets",
        petIds: [randomUUID()],
      },
    );
    expect(unknownPet.status).toBe(400);
    expect(unknownPet.json.error.issues.petIds).toBeTruthy();

    const readOnlyWrite = await callJson(
      createSittingRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/sitting-instructions",
      readToken,
      { kind: "pet_sitting", title: "No", content: "Read only" },
    );
    expect(readOnlyWrite.status).toBe(403);

    const purgeAsRegular = await callJson(
      deleteSittingRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/sitting-instructions/${instruction.id}?purge=true`,
      writeToken,
      undefined,
      { instructionId: instruction.id },
    );
    expect(purgeAsRegular.status).toBe(403);

    const purgeAsAdmin = await callJson(
      deleteSittingRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/sitting-instructions/${instruction.id}?purge=true`,
      adminToken,
      undefined,
      { instructionId: instruction.id },
    );
    expect(purgeAsAdmin.status).toBe(200);

    const audits = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, instruction.id));
    expect(audits.map((row) => row.action)).toEqual(
      expect.arrayContaining([
        "sitting_instruction.create",
        "sitting_instruction.update",
        "sitting_instruction.archive",
        "sitting_instruction.purge",
      ]),
    );

    const joinRows = await db
      .select()
      .from(sittingInstructionPets)
      .where(eq(sittingInstructionPets.instructionId, instruction.id));
    expect(joinRows).toHaveLength(0);
  });

  it("stores per-pet sitting notes without replacing the global instructions and clears review flags", async () => {
    const petId = await seedPet("Rex");

    const global = await callJson(
      createSittingRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/sitting-instructions",
      writeToken,
      {
        kind: "pet_sitting",
        title: "Daily care",
        content: "Fresh water and two meals.",
      },
    );
    expect(global.status).toBe(201);
    createdInstructionIds.push(global.json.sittingInstruction.id);

    const before = await callJson(
      getOverrideRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/sitting-instruction-override`,
      readToken,
      undefined,
      { petId },
    );
    expect(before.json.override).toBeNull();

    const put = await callJson(
      putOverrideRoute as unknown as RouteHandler,
      "PUT",
      `/api/v1/pets/${petId}/sitting-instruction-override`,
      writeToken,
      { content: "Rex takes a pill with breakfast." },
      { petId },
    );
    expect(put.status).toBe(200);
    expect(put.json.override.content).toBe("Rex takes a pill with breakfast.");
    expect(put.json.override.needsReview).toBe(false);

    await db
      .update(petSittingInstructionOverrides)
      .set({ needsReview: true, reviewedAt: null })
      .where(eq(petSittingInstructionOverrides.petId, petId));

    const cleared = await callJson(
      putOverrideRoute as unknown as RouteHandler,
      "PUT",
      `/api/v1/pets/${petId}/sitting-instruction-override`,
      writeToken,
      { content: "Rex takes a pill with breakfast and dinner." },
      { petId },
    );
    expect(cleared.json.override.needsReview).toBe(false);
    expect(cleared.json.override.reviewedAt).toBeTruthy();

    const combined = await callJson(
      petSittingRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/sitting-instructions`,
      readToken,
      undefined,
      { petId },
    );
    expect(
      combined.json.sittingInstructions.map((item: { title: string }) => item.title),
    ).toContain("Daily care");
    expect(combined.json.override.content).toContain("dinner");

    const deleted = await callJson(
      deleteOverrideRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/sitting-instruction-override`,
      writeToken,
      undefined,
      { petId },
    );
    expect(deleted.status).toBe(200);
    const afterDelete = await callJson(
      getOverrideRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/sitting-instruction-override`,
      readToken,
      undefined,
      { petId },
    );
    expect(afterDelete.json.override).toBeNull();
    const stillGlobal = await callJson(
      petSittingRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/sitting-instructions`,
      readToken,
      undefined,
      { petId },
    );
    expect(
      stillGlobal.json.sittingInstructions.map((item: { title: string }) => item.title),
    ).toContain("Daily care");

    const archivedPet = await seedPet("Old Dog", true);
    const archivedWrite = await callJson(
      putOverrideRoute as unknown as RouteHandler,
      "PUT",
      `/api/v1/pets/${archivedPet}/sitting-instruction-override`,
      writeToken,
      { content: "Should fail." },
      { petId: archivedPet },
    );
    expect(archivedWrite.status).toBe(409);
  });

  it("exports both instruction sections, covered pets, and emergency details as a PDF", async () => {
    const suffix = randomUUID().slice(0, 6);
    const petName = `Export Pet ${suffix}`;
    const petId = await seedPet(petName);
    await db.insert(petHandlingInstructions).values({
      petId,
      ownerContactName: "Maya Export",
      ownerContactPhone: "+1-555-0177",
      backupContactName: "Sam Backup",
      backupContactPhone: "+1-555-0188",
    });
    await db.insert(petEmergencyVets).values({
      petId,
      clinicName: `Export Emergency Vets ${suffix}`,
      phone: "+1-555-0199",
      addressLine1: "12 River Road",
      city: "Springfield",
      region: "OR",
    });

    const house = await callJson(
      createSittingRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/sitting-instructions",
      writeToken,
      {
        kind: "house_sitting",
        title: `Export house ${suffix}`,
        content: "Lock the back gate and bring the bins in.",
        scope: "selected_pets",
        petIds: [petId],
      },
    );
    expect(house.status).toBe(201);
    createdInstructionIds.push(house.json.sittingInstruction.id);

    const petsDoc = await callJson(
      createSittingRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/sitting-instructions",
      writeToken,
      {
        kind: "pet_sitting",
        title: `Export pet care ${suffix}`,
        content: "Feed the cat twice a day.",
        scope: "all_pets",
      },
    );
    expect(petsDoc.status).toBe(201);
    createdInstructionIds.push(petsDoc.json.sittingInstruction.id);

    const request = new Request("http://localhost/api/v1/sitting-instructions/export", {
      headers: { authorization: `Bearer ${readToken}` },
    });
    const response = await exportSittingRoute(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="sitting-instructions-\d{4}-\d{2}-\d{2}\.pdf"$/,
    );

    const pdf = Buffer.from(await response.arrayBuffer());
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const text = normalizePdfWhitespace(inspectPdf(pdf).text);
    expect(text).toContain("House-sitting instructions");
    expect(text).toContain("Pet-sitting instructions");
    expect(text).toContain(`Export house ${suffix}`);
    expect(text).toContain("Lock the back gate and bring the bins in.");
    expect(text).toContain(`Export pet care ${suffix}`);
    expect(text).toContain(petName);
    expect(text).toContain("Maya Export");
    expect(text).toContain("Sam Backup");
    expect(text).toContain(`Export Emergency Vets ${suffix}`);
    expect(text).not.toContain(petId);
    expect(text).not.toContain("New instructions");
    expect(text).not.toContain("Archive");

    const audits = await db
      .select({ action: auditEvents.action, entityId: auditEvents.entityId })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.actorId, regular.id),
          eq(auditEvents.action, "sitting_instruction.export"),
        ),
      );
    expect(audits.length).toBeGreaterThan(0);
    expect(audits.at(-1)?.entityId).toBe("household");

    const propertyToken = (
      await createTokenKey(regular.actor, {
        name: "sitting-export-property-scoped",
        scopes: ["read"],
        propertyId: property.id,
      })
    ).token;
    const forbidden = await exportSittingRoute(
      new Request("http://localhost/api/v1/sitting-instructions/export", {
        headers: { authorization: `Bearer ${propertyToken}` },
      }),
    );
    expect(forbidden.status).toBe(403);
  });
});

describe("sitting instructions migration 0009", () => {
  const splitSql = (path: string): string[] =>
    readFileSync(path, "utf8")
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);

  it("is reversible and preserves per-pet guide text as flagged overrides", async () => {
    const upStatements = splitSql("drizzle/0009_sitting_instructions.sql");
    const downStatements = splitSql("drizzle/rollbacks/0009_sitting_instructions.down.sql");
    const client = await pool.connect();
    const petWithGuide = randomUUID();
    const petWithoutGuide = randomUUID();
    try {
      await client.query("BEGIN");
      await client.query(
        `insert into "pets" (id, name, species) values ($1, $2, 'dog'), ($3, $4, 'cat')`,
        [petWithGuide, "Migration Guide", petWithoutGuide, "Migration Quiet"],
      );
      await client.query(
        `insert into "pet_handling_instructions" (pet_id, care_notes, feeding_instructions, behavior_warnings)
         values ($1, 'Loves a slow walk', 'One cup twice a day', 'Nervous near bicycles')`,
        [petWithGuide],
      );
      await client.query(
        `insert into "pet_handling_instructions" (pet_id, care_notes, feeding_instructions, behavior_warnings)
         values ($1, '   ', null, '')`,
        [petWithoutGuide],
      );

      for (const statement of downStatements) {
        await client.query(statement);
      }
      const tablesAfterDown = await client.query(`
        select table_name from information_schema.tables
        where table_schema = 'public'
          and table_name in ('sitting_instructions', 'sitting_instruction_pets', 'pet_sitting_instruction_overrides')
      `);
      expect(tablesAfterDown.rows).toHaveLength(0);

      for (const statement of upStatements) {
        await client.query(statement);
      }

      const overrides = await client.query(
        `select pet_id, content, needs_review, archived_at
         from pet_sitting_instruction_overrides
         where pet_id in ($1, $2)`,
        [petWithGuide, petWithoutGuide],
      );
      expect(overrides.rows).toHaveLength(1);
      expect(overrides.rows[0].pet_id).toBe(petWithGuide);
      expect(overrides.rows[0].needs_review).toBe(true);
      expect(overrides.rows[0].archived_at).toBeNull();
      expect(overrides.rows[0].content).toContain("Care notes: Loves a slow walk");
      expect(overrides.rows[0].content).toContain("Feeding instructions: One cup twice a day");
      expect(overrides.rows[0].content).toContain("Behavior warnings: Nervous near bicycles");

      const active = await client.query(
        `select count(*)::int as n from sitting_instructions where archived_at is null`,
      );
      expect(active.rows[0].n).toBe(0);

      for (const statement of downStatements) {
        await client.query(statement);
      }
      await client.query("ROLLBACK");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
});
