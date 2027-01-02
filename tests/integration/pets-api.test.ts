import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { inArray, eq } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import {
  pets,
  petFiles,
  petHealthRecords,
  petWeightEntries,
} from "@/server/db/schema/pets";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { createTokenKey } from "@/server/services/tokens";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { GET as listPetsRoute, POST as createPetRoute } from "@/app/api/v1/pets/route";
import { GET as remindersRoute } from "@/app/api/v1/pets/reminders/route";
import {
  DELETE as deletePetRoute,
  GET as getPetRoute,
  PATCH as patchPetRoute,
} from "@/app/api/v1/pets/[petId]/route";
import {
  GET as listWeightsRoute,
  POST as createWeightRoute,
} from "@/app/api/v1/pets/[petId]/weights/route";
import {
  DELETE as deleteWeightRoute,
  GET as getWeightRoute,
  PATCH as patchWeightRoute,
} from "@/app/api/v1/pets/[petId]/weights/[weightId]/route";
import {
  GET as listHealthRoute,
  POST as createHealthRoute,
} from "@/app/api/v1/pets/[petId]/health-records/route";
import {
  DELETE as deleteHealthRoute,
  GET as getHealthRoute,
  PATCH as patchHealthRoute,
} from "@/app/api/v1/pets/[petId]/health-records/[recordId]/route";
import {
  GET as listVaccinationsRoute,
  POST as createVaccinationRoute,
} from "@/app/api/v1/pets/[petId]/vaccinations/route";
import {
  DELETE as deleteVaccinationRoute,
  GET as getVaccinationRoute,
  PATCH as patchVaccinationRoute,
} from "@/app/api/v1/pets/[petId]/vaccinations/[vaccinationId]/route";
import {
  GET as listInsuranceRoute,
  POST as createInsuranceRoute,
} from "@/app/api/v1/pets/[petId]/insurance/route";
import {
  DELETE as deleteInsuranceRoute,
  GET as getInsuranceRoute,
  PATCH as patchInsuranceRoute,
} from "@/app/api/v1/pets/[petId]/insurance/[policyId]/route";
import {
  GET as listVetsRoute,
  POST as createVetRoute,
} from "@/app/api/v1/pets/[petId]/emergency-vets/route";
import {
  DELETE as deleteVetRoute,
  GET as getVetRoute,
  PATCH as patchVetRoute,
} from "@/app/api/v1/pets/[petId]/emergency-vets/[vetId]/route";
import {
  DELETE as deleteHandlingRoute,
  GET as getHandlingRoute,
  PUT as putHandlingRoute,
} from "@/app/api/v1/pets/[petId]/handling-instructions/route";
import {
  GET as listFilesRoute,
  POST as uploadFileRoute,
} from "@/app/api/v1/pets/[petId]/files/route";
import {
  DELETE as deleteFileRoute,
  GET as getFileRoute,
  PATCH as patchFileRoute,
} from "@/app/api/v1/pets/[petId]/files/[fileId]/route";
import { GET as contentRoute } from "@/app/api/v1/pets/[petId]/files/[fileId]/content/route";
import { GET as thumbnailRoute } from "@/app/api/v1/pets/[petId]/files/[fileId]/thumbnail/route";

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
const createdEmails: string[] = [];
const createdPropertyIds: string[] = [];
const createdPetIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t323-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  createdEmails.push(email);
  return { id, actor: { userId: id, isAdmin }, email };
}

async function cleanup(): Promise<void> {
  if (createdPetIds.length > 0) {
    for (const petId of createdPetIds) {
      await rm(path.resolve(process.env.UPLOAD_DIR ?? "/tmp/hearth-test-uploads", "pets", petId), {
        recursive: true,
        force: true,
      }).catch(() => undefined);
    }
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
  createdPetIds.length = 0;
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
  createdEmails.length = 0;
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
  return { status: response.status, headers: response.headers, json: json as any, text };
}

let admin: TestUser;
let regular: TestUser;
let writeToken: string;
let readToken: string;
let adminToken: string;
let propertyToken: string;
let property: Property;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  regular = await makeUser("regular");
  property = await createProperty(admin.actor, {
    name: `Pet Property ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  createdPropertyIds.push(property.id);
  await addMember(admin.actor, property.id, regular.id, "owner");

  writeToken = (
    await createTokenKey(regular.actor, {
      name: "pets-write",
      scopes: ["read", "write"],
    })
  ).token;
  readToken = (
    await createTokenKey(regular.actor, {
      name: "pets-read",
      scopes: ["read"],
    })
  ).token;
  adminToken = (
    await createTokenKey(admin.actor, {
      name: "pets-admin",
      scopes: ["read", "write"],
    })
  ).token;
  propertyToken = (
    await createTokenKey(regular.actor, {
      name: "pets-property",
      scopes: ["read", "write"],
      propertyId: property.id,
    })
  ).token;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

async function createPetViaRoute(body: Record<string, unknown>, token = writeToken) {
  const result = await callJson(createPetRoute as unknown as RouteHandler, "POST", "/api/v1/pets", token, body);
  if (result.status === 201) createdPetIds.push(result.json.pet.id);
  return result;
}

describe("pet route authentication and token scopes", () => {
  it("rejects unauthenticated calls on every documented endpoint with 401", async () => {
    const dummyPet = randomUUID();
    const dummyChild = randomUUID();
    const cases: Array<{
      method: string;
      url: string;
      handler: RouteHandler;
      params?: Record<string, string>;
    }> = [
      { method: "GET", url: "/api/v1/pets", handler: listPetsRoute as unknown as RouteHandler },
      { method: "POST", url: "/api/v1/pets", handler: createPetRoute as unknown as RouteHandler },
      { method: "GET", url: "/api/v1/pets/reminders", handler: remindersRoute as unknown as RouteHandler },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}`,
        handler: getPetRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "PATCH",
        url: `/api/v1/pets/${dummyPet}`,
        handler: patchPetRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "DELETE",
        url: `/api/v1/pets/${dummyPet}`,
        handler: deletePetRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/weights`,
        handler: listWeightsRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "POST",
        url: `/api/v1/pets/${dummyPet}/weights`,
        handler: createWeightRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/weights/${dummyChild}`,
        handler: getWeightRoute as unknown as RouteHandler,
        params: { petId: dummyPet, weightId: dummyChild },
      },
      {
        method: "PATCH",
        url: `/api/v1/pets/${dummyPet}/weights/${dummyChild}`,
        handler: patchWeightRoute as unknown as RouteHandler,
        params: { petId: dummyPet, weightId: dummyChild },
      },
      {
        method: "DELETE",
        url: `/api/v1/pets/${dummyPet}/weights/${dummyChild}`,
        handler: deleteWeightRoute as unknown as RouteHandler,
        params: { petId: dummyPet, weightId: dummyChild },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/health-records`,
        handler: listHealthRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "POST",
        url: `/api/v1/pets/${dummyPet}/health-records`,
        handler: createHealthRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/health-records/${dummyChild}`,
        handler: getHealthRoute as unknown as RouteHandler,
        params: { petId: dummyPet, recordId: dummyChild },
      },
      {
        method: "PATCH",
        url: `/api/v1/pets/${dummyPet}/health-records/${dummyChild}`,
        handler: patchHealthRoute as unknown as RouteHandler,
        params: { petId: dummyPet, recordId: dummyChild },
      },
      {
        method: "DELETE",
        url: `/api/v1/pets/${dummyPet}/health-records/${dummyChild}`,
        handler: deleteHealthRoute as unknown as RouteHandler,
        params: { petId: dummyPet, recordId: dummyChild },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/vaccinations`,
        handler: listVaccinationsRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "POST",
        url: `/api/v1/pets/${dummyPet}/vaccinations`,
        handler: createVaccinationRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/vaccinations/${dummyChild}`,
        handler: getVaccinationRoute as unknown as RouteHandler,
        params: { petId: dummyPet, vaccinationId: dummyChild },
      },
      {
        method: "PATCH",
        url: `/api/v1/pets/${dummyPet}/vaccinations/${dummyChild}`,
        handler: patchVaccinationRoute as unknown as RouteHandler,
        params: { petId: dummyPet, vaccinationId: dummyChild },
      },
      {
        method: "DELETE",
        url: `/api/v1/pets/${dummyPet}/vaccinations/${dummyChild}`,
        handler: deleteVaccinationRoute as unknown as RouteHandler,
        params: { petId: dummyPet, vaccinationId: dummyChild },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/insurance`,
        handler: listInsuranceRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "POST",
        url: `/api/v1/pets/${dummyPet}/insurance`,
        handler: createInsuranceRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/insurance/${dummyChild}`,
        handler: getInsuranceRoute as unknown as RouteHandler,
        params: { petId: dummyPet, policyId: dummyChild },
      },
      {
        method: "PATCH",
        url: `/api/v1/pets/${dummyPet}/insurance/${dummyChild}`,
        handler: patchInsuranceRoute as unknown as RouteHandler,
        params: { petId: dummyPet, policyId: dummyChild },
      },
      {
        method: "DELETE",
        url: `/api/v1/pets/${dummyPet}/insurance/${dummyChild}`,
        handler: deleteInsuranceRoute as unknown as RouteHandler,
        params: { petId: dummyPet, policyId: dummyChild },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/emergency-vets`,
        handler: listVetsRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "POST",
        url: `/api/v1/pets/${dummyPet}/emergency-vets`,
        handler: createVetRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/emergency-vets/${dummyChild}`,
        handler: getVetRoute as unknown as RouteHandler,
        params: { petId: dummyPet, vetId: dummyChild },
      },
      {
        method: "PATCH",
        url: `/api/v1/pets/${dummyPet}/emergency-vets/${dummyChild}`,
        handler: patchVetRoute as unknown as RouteHandler,
        params: { petId: dummyPet, vetId: dummyChild },
      },
      {
        method: "DELETE",
        url: `/api/v1/pets/${dummyPet}/emergency-vets/${dummyChild}`,
        handler: deleteVetRoute as unknown as RouteHandler,
        params: { petId: dummyPet, vetId: dummyChild },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/handling-instructions`,
        handler: getHandlingRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "PUT",
        url: `/api/v1/pets/${dummyPet}/handling-instructions`,
        handler: putHandlingRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "DELETE",
        url: `/api/v1/pets/${dummyPet}/handling-instructions`,
        handler: deleteHandlingRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/files`,
        handler: listFilesRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "POST",
        url: `/api/v1/pets/${dummyPet}/files`,
        handler: uploadFileRoute as unknown as RouteHandler,
        params: { petId: dummyPet },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/files/${dummyChild}`,
        handler: getFileRoute as unknown as RouteHandler,
        params: { petId: dummyPet, fileId: dummyChild },
      },
      {
        method: "PATCH",
        url: `/api/v1/pets/${dummyPet}/files/${dummyChild}`,
        handler: patchFileRoute as unknown as RouteHandler,
        params: { petId: dummyPet, fileId: dummyChild },
      },
      {
        method: "DELETE",
        url: `/api/v1/pets/${dummyPet}/files/${dummyChild}`,
        handler: deleteFileRoute as unknown as RouteHandler,
        params: { petId: dummyPet, fileId: dummyChild },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/files/${dummyChild}/content`,
        handler: contentRoute as unknown as RouteHandler,
        params: { petId: dummyPet, fileId: dummyChild },
      },
      {
        method: "GET",
        url: `/api/v1/pets/${dummyPet}/files/${dummyChild}/thumbnail`,
        handler: thumbnailRoute as unknown as RouteHandler,
        params: { petId: dummyPet, fileId: dummyChild },
      },
    ];

    for (const testCase of cases) {
      const result = await callJson(
        testCase.handler,
        testCase.method,
        testCase.url,
        null,
        undefined,
        testCase.params,
      );
      expect(result.status, `${testCase.method} ${testCase.url}`).toBe(401);
      expect(result.json.error.code).toBe("unauthorized");
      expect(result.headers.get("x-request-id")).toBeTruthy();
    }
  });

  it("enforces read/write scopes and rejects property-scoped tokens", async () => {
    const readList = await callJson(
      listPetsRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets",
      readToken,
    );
    expect(readList.status).toBe(200);

    const readCreate = await callJson(
      createPetRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/pets",
      readToken,
      { name: "Read only", species: "dog" },
    );
    expect(readCreate.status).toBe(403);
    expect(readCreate.json.error.code).toBe("insufficient_scope");

    const propertyRead = await callJson(
      listPetsRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets",
      propertyToken,
    );
    expect(propertyRead.status).toBe(403);
    expect(propertyRead.json.error.message).toMatch(/account-wide token/);

    const propertyWrite = await callJson(
      createPetRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/pets",
      propertyToken,
      { name: "Scoped", species: "cat" },
    );
    expect(propertyWrite.status).toBe(403);
    expect(propertyWrite.json.error.code).toBe("forbidden");

    const writeCreate = await createPetViaRoute({ name: "Write Token Pet", species: "dog" });
    expect(writeCreate.status).toBe(201);

    const writeList = await callJson(
      listPetsRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets",
      writeToken,
    );
    expect(writeList.status).toBe(200);
  });

  it("requires read:pet_vaccination for vaccination reminders", async () => {
    const petOnly = (
      await createTokenKey(regular.actor, {
        name: "pets-reminders-pet-only",
        scopes: ["read:pet"],
      })
    ).token;
    const vaccinationReader = (
      await createTokenKey(regular.actor, {
        name: "pets-reminders-vaccination",
        scopes: ["read:pet_vaccination"],
      })
    ).token;

    const denied = await callJson(
      remindersRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets/reminders",
      petOnly,
    );
    expect(denied.status).toBe(403);
    expect(denied.json.error.code).toBe("insufficient_scope");
    expect(denied.json.error.missing_scopes).toEqual(["read:pet_vaccination"]);

    const allowed = await callJson(
      remindersRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets/reminders",
      vaccinationReader,
    );
    expect(allowed.status).toBe(200);
  });
});

describe("pets CRUD, validation, and sensitive field exposure", () => {
  it("creates, lists summaries without sensitive fields, reads detail, updates, and archives", async () => {
    const created = await createPetViaRoute({
      name: "Biscuit",
      species: "dog",
      breed: "  Border Collie  ",
      sex: "male",
      birthDate: "2020-07-15",
      birthDateIsEstimated: true,
      microchipNumber: "CHIP-ABC-12345",
      colorMarkings: "Black and white",
    });
    expect(created.status).toBe(201);
    const pet = created.json.pet;
    expect(pet.name).toBe("Biscuit");
    expect(pet.breed).toBe("Border Collie");
    expect(pet.microchipNumber).toBe("CHIP-ABC-12345");
    expect(pet.birthDateIsEstimated).toBe(true);
    expect(pet.age.years).toBeGreaterThanOrEqual(5);
    expect(pet.currentWeight).toBeNull();
    expect(pet.primaryPhoto).toBeNull();
    expect(pet.counts).toEqual({
      weightEntries: 0,
      healthRecords: 0,
      vaccinations: 0,
      insurancePolicies: 0,
      emergencyVets: 0,
      files: 0,
    });

    const duplicate = await createPetViaRoute({
      name: "Second",
      species: "dog",
      microchipNumber: "CHIP-ABC-12345",
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.json.error.code).toBe("conflict");

    const list = await callJson(
      listPetsRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets?q=CHIP-ABC-12345",
      writeToken,
    );
    expect(list.status).toBe(200);
    expect(list.json.total).toBe(1);
    const summary = list.json.pets[0];
    expect(Object.keys(summary).sort()).toEqual(
      [
        "age",
        "archivedAt",
        "birthDate",
        "birthDateIsEstimated",
        "breed",
        "createdAt",
        "id",
        "name",
        "primaryPhoto",
        "sex",
        "species",
        "updatedAt",
      ].sort(),
    );
    expect(summary.microchipNumber).toBeUndefined();
    expect(JSON.stringify(list.json)).not.toContain("CHIP-ABC-12345");

    const filtered = await callJson(
      listPetsRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets?species=DOG&q=Biscuit",
      writeToken,
    );
    expect(filtered.json.total).toBe(1);

    const detail = await callJson(
      getPetRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${pet.id}`,
      readToken,
      undefined,
      { petId: pet.id },
    );
    expect(detail.status).toBe(200);
    expect(detail.json.pet.microchipNumber).toBe("CHIP-ABC-12345");
    expect(detail.json.pet.colorMarkings).toBe("Black and white");

    const invalidSex = await callJson(
      createPetRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/pets",
      writeToken,
      { name: "Bad", species: "dog", sex: "other" },
    );
    expect(invalidSex.status).toBe(400);
    expect(invalidSex.json.error.code).toBe("validation_error");
    expect(invalidSex.json.error.issues.sex).toBeTruthy();

    const futureBirth = await callJson(
      createPetRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/pets",
      writeToken,
      { name: "Future", species: "dog", birthDate: "2999-01-01" },
    );
    expect(futureBirth.status).toBe(400);
    expect(futureBirth.json.error.issues.birthDate).toBeTruthy();

    const emptyPatch = await callJson(
      patchPetRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${pet.id}`,
      writeToken,
      {},
      { petId: pet.id },
    );
    expect(emptyPatch.status).toBe(400);
    expect(emptyPatch.json.error.message).toBe("Nothing to update.");

    const updated = await callJson(
      patchPetRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${pet.id}`,
      writeToken,
      { name: "Biscuit II", colorMarkings: null },
      { petId: pet.id },
    );
    expect(updated.status).toBe(200);
    expect(updated.json.pet.name).toBe("Biscuit II");
    expect(updated.json.pet.colorMarkings).toBeNull();

    const archived = await callJson(
      deletePetRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${pet.id}`,
      writeToken,
      undefined,
      { petId: pet.id },
    );
    expect(archived.status).toBe(200);
    expect(archived.json).toEqual({ ok: true });

    const listAfterArchive = await callJson(
      listPetsRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets?q=Biscuit",
      writeToken,
    );
    expect(listAfterArchive.json.total).toBe(0);
    const listWithArchived = await callJson(
      listPetsRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets?q=Biscuit&includeArchived=true",
      writeToken,
    );
    expect(listWithArchived.json.total).toBe(1);

    const detailArchived = await callJson(
      getPetRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${pet.id}`,
      writeToken,
      undefined,
      { petId: pet.id },
    );
    expect(detailArchived.status).toBe(200);
    expect(detailArchived.json.pet.archivedAt).toBeTruthy();

    const weightOnArchived = await callJson(
      createWeightRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${pet.id}/weights`,
      writeToken,
      { measuredOn: "2026-01-01", value: 10, unit: "kg" },
      { petId: pet.id },
    );
    expect(weightOnArchived.status).toBe(409);
    expect(weightOnArchived.json.error.message).toBe("This pet is archived. It's read-only.");

    const archivedAgain = await callJson(
      deletePetRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${pet.id}`,
      writeToken,
      undefined,
      { petId: pet.id },
    );
    expect(archivedAgain.status).toBe(200);

    const missing = await callJson(
      getPetRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${randomUUID()}`,
      writeToken,
      undefined,
      { petId: randomUUID() },
    );
    expect(missing.status).toBe(404);
  });
});

describe("weight log", () => {
  let petId: string;

  beforeAll(async () => {
    const created = await createPetViaRoute({ name: "Weight Pet", species: "cat" });
    petId = created.json.pet.id;
  });

  it("validates, updates currentWeight, filters, orders, and archives", async () => {
    const invalidValue = await callJson(
      createWeightRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/weights`,
      writeToken,
      { measuredOn: "2026-01-01", value: 0, unit: "kg" },
      { petId },
    );
    expect(invalidValue.status).toBe(400);
    expect(invalidValue.json.error.issues.value).toBeTruthy();

    const tooPrecise = await callJson(
      createWeightRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/weights`,
      writeToken,
      { measuredOn: "2026-01-01", value: 1.2345, unit: "kg" },
      { petId },
    );
    expect(tooPrecise.status).toBe(400);
    expect(tooPrecise.json.error.issues.value).toBeTruthy();

    const invalidUnit = await callJson(
      createWeightRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/weights`,
      writeToken,
      { measuredOn: "2026-01-01", value: 5, unit: "stone" },
      { petId },
    );
    expect(invalidUnit.status).toBe(400);
    expect(invalidUnit.json.error.issues.unit).toBeTruthy();

    const future = await callJson(
      createWeightRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/weights`,
      writeToken,
      { measuredOn: "2999-01-01", value: 5, unit: "kg" },
      { petId },
    );
    expect(future.status).toBe(400);
    expect(future.json.error.issues.measuredOn).toBeTruthy();

    const first = await callJson(
      createWeightRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/weights`,
      writeToken,
      { measuredOn: "2026-01-01", value: 10, unit: "kg" },
      { petId },
    );
    expect(first.status).toBe(201);
    expect(first.json.weight.value).toBe(10);
    expect(first.json.weight.normalizedGrams).toBe(10000);

    const second = await callJson(
      createWeightRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/weights`,
      writeToken,
      { measuredOn: "2026-02-01", value: 1, unit: "oz", notes: "  " },
      { petId },
    );
    expect(second.status).toBe(201);
    expect(second.json.weight.normalizedGrams).toBe(28.35);
    expect(second.json.weight.notes).toBeNull();

    const petDetail = await callJson(
      getPetRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}`,
      writeToken,
      undefined,
      { petId },
    );
    expect(petDetail.json.pet.currentWeight.id).toBe(second.json.weight.id);

    const list = await callJson(
      listWeightsRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/weights`,
      writeToken,
      undefined,
      { petId },
    );
    expect(list.status).toBe(200);
    expect(list.json.total).toBe(2);
    expect(list.json.weights[0].id).toBe(second.json.weight.id);
    expect(list.json.currentWeight.id).toBe(second.json.weight.id);

    const asc = await callJson(
      listWeightsRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/weights?order=asc&from=2026-01-01&to=2026-01-31`,
      writeToken,
      undefined,
      { petId },
    );
    expect(asc.json.total).toBe(1);
    expect(asc.json.weights[0].id).toBe(first.json.weight.id);

    const badLimit = await callJson(
      listWeightsRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/weights?limit=500`,
      writeToken,
      undefined,
      { petId },
    );
    expect(badLimit.status).toBe(400);
    expect(badLimit.json.error.issues.limit).toBeTruthy();

    const emptyPatch = await callJson(
      patchWeightRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/weights/${first.json.weight.id}`,
      writeToken,
      {},
      { petId, weightId: first.json.weight.id },
    );
    expect(emptyPatch.status).toBe(400);
    expect(emptyPatch.json.error.message).toBe("Nothing to update.");

    const patched = await callJson(
      patchWeightRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/weights/${first.json.weight.id}`,
      writeToken,
      { value: 4.5, unit: "lb" },
      { petId, weightId: first.json.weight.id },
    );
    expect(patched.status).toBe(200);
    expect(patched.json.weight.normalizedGrams).toBe(2041.166);

    const archived = await callJson(
      deleteWeightRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/weights/${second.json.weight.id}`,
      writeToken,
      undefined,
      { petId, weightId: second.json.weight.id },
    );
    expect(archived.status).toBe(200);

    const detailAfterArchive = await callJson(
      getPetRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}`,
      writeToken,
      undefined,
      { petId },
    );
    expect(detailAfterArchive.json.pet.currentWeight.id).toBe(first.json.weight.id);

    const patchArchived = await callJson(
      patchWeightRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/weights/${second.json.weight.id}`,
      writeToken,
      { notes: "Nope" },
      { petId, weightId: second.json.weight.id },
    );
    expect(patchArchived.status).toBe(409);

    const missingWeight = await callJson(
      getWeightRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/weights/${randomUUID()}`,
      writeToken,
      undefined,
      { petId, weightId: randomUUID() },
    );
    expect(missingWeight.status).toBe(404);
  });
});

describe("health records and vaccinations", () => {
  let petId: string;

  beforeAll(async () => {
    const created = await createPetViaRoute({ name: "Health Pet", species: "rabbit" });
    petId = created.json.pet.id;
  });

  it("validates and manages health records", async () => {
    const invalid = await callJson(
      createHealthRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/health-records`,
      writeToken,
      { procedureType: "teleport", performedOn: "2026-01-01" },
      { petId },
    );
    expect(invalid.status).toBe(400);
    expect(invalid.json.error.issues.procedureType).toBeTruthy();

    const future = await callJson(
      createHealthRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/health-records`,
      writeToken,
      { procedureType: "checkup", performedOn: "2999-01-01" },
      { petId },
    );
    expect(future.status).toBe(400);
    expect(future.json.error.issues.performedOn).toBeTruthy();

    const created = await callJson(
      createHealthRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/health-records`,
      writeToken,
      {
        procedureType: "checkup",
        procedureName: "Annual wellness",
        performedOn: "2026-01-10",
        vetName: "Dr. Fern",
        clinicName: "Meadow Clinic",
        notes: "All good",
      },
      { petId },
    );
    expect(created.status).toBe(201);
    const record = created.json.healthRecord;
    expect(record.fileCount).toBe(0);

    const list = await callJson(
      listHealthRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/health-records?procedureType=checkup&from=2026-01-01&to=2026-01-31`,
      writeToken,
      undefined,
      { petId },
    );
    expect(list.status).toBe(200);
    expect(list.json.total).toBe(1);
    expect(list.json.healthRecords[0].files).toBeUndefined();

    const badFilter = await callJson(
      listHealthRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/health-records?procedureType=nope`,
      writeToken,
      undefined,
      { petId },
    );
    expect(badFilter.status).toBe(400);
    expect(badFilter.json.error.issues.procedureType).toBeTruthy();

    const detail = await callJson(
      getHealthRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/health-records/${record.id}`,
      writeToken,
      undefined,
      { petId, recordId: record.id },
    );
    expect(detail.status).toBe(200);
    expect(detail.json.files).toEqual([]);

    const patched = await callJson(
      patchHealthRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/health-records/${record.id}`,
      writeToken,
      { notes: "Updated note" },
      { petId, recordId: record.id },
    );
    expect(patched.status).toBe(200);
    expect(patched.json.healthRecord.notes).toBe("Updated note");

    const emptyPatch = await callJson(
      patchHealthRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/health-records/${record.id}`,
      writeToken,
      {},
      { petId, recordId: record.id },
    );
    expect(emptyPatch.status).toBe(400);
    expect(emptyPatch.json.error.message).toBe("Nothing to update.");

    const archived = await callJson(
      deleteHealthRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/health-records/${record.id}`,
      writeToken,
      undefined,
      { petId, recordId: record.id },
    );
    expect(archived.status).toBe(200);
    const listAfter = await callJson(
      listHealthRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/health-records`,
      writeToken,
      undefined,
      { petId },
    );
    expect(listAfter.json.total).toBe(0);
    const listArchived = await callJson(
      listHealthRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/health-records?includeArchived=true`,
      writeToken,
      undefined,
      { petId },
    );
    expect(listArchived.json.total).toBe(1);
  });

  it("validates vaccinations, derives status, and filters reminders", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const addDays = (days: number) => {
      const date = new Date(`${today}T00:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() + days);
      return date.toISOString().slice(0, 10);
    };

    const noDates = await callJson(
      createVaccinationRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/vaccinations`,
      writeToken,
      { vaccineName: "Rabies" },
      { petId },
    );
    expect(noDates.status).toBe(400);
    expect(noDates.json.error.issues.dueOn).toBeTruthy();

    const backwards = await callJson(
      createVaccinationRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/vaccinations`,
      writeToken,
      { vaccineName: "Rabies", administeredOn: today, dueOn: addDays(-5) },
      { petId },
    );
    expect(backwards.status).toBe(400);
    expect(backwards.json.error.issues.dueOn).toBeTruthy();

    const futureAdmin = await callJson(
      createVaccinationRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/vaccinations`,
      writeToken,
      { vaccineName: "Rabies", administeredOn: addDays(1) },
      { petId },
    );
    expect(futureAdmin.status).toBe(400);
    expect(futureAdmin.json.error.issues.administeredOn).toBeTruthy();

    const overdue = await callJson(
      createVaccinationRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/vaccinations`,
      writeToken,
      { vaccineName: "Rabies", administeredOn: addDays(-400), dueOn: addDays(-10) },
      { petId },
    );
    expect(overdue.status).toBe(201);
    expect(overdue.json.vaccination.status).toBe("overdue");
    expect(overdue.json.vaccination.daysUntilDue).toBe(-10);

    const dueSoon = await callJson(
      createVaccinationRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/vaccinations`,
      writeToken,
      { vaccineName: "DHPP", dueOn: addDays(5) },
      { petId },
    );
    expect(dueSoon.status).toBe(201);
    expect(dueSoon.json.vaccination.status).toBe("due_soon");
    expect(dueSoon.json.vaccination.daysUntilDue).toBe(5);

    const ok = await callJson(
      createVaccinationRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/vaccinations`,
      writeToken,
      { vaccineName: "Leptospirosis", dueOn: addDays(200) },
      { petId },
    );
    expect(ok.json.vaccination.status).toBe("ok");

    const overdueList = await callJson(
      listVaccinationsRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/vaccinations?status=overdue`,
      writeToken,
      undefined,
      { petId },
    );
    expect(overdueList.json.total).toBe(1);

    const upcomingList = await callJson(
      listVaccinationsRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/vaccinations?status=upcoming&withinDays=30`,
      writeToken,
      undefined,
      { petId },
    );
    expect(upcomingList.json.total).toBe(1);
    expect(upcomingList.json.vaccinations[0].vaccineName).toBe("DHPP");

    const badWithin = await callJson(
      listVaccinationsRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/vaccinations?withinDays=0`,
      writeToken,
      undefined,
      { petId },
    );
    expect(badWithin.status).toBe(400);
    expect(badWithin.json.error.issues.withinDays).toBeTruthy();

    const reminders = await callJson(
      remindersRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets/reminders",
      writeToken,
    );
    expect(reminders.status).toBe(200);
    const petReminders = reminders.json.reminders.filter(
      (row: { petId: string }) => row.petId === petId,
    );
    expect(petReminders.map((row: { status: string }) => row.status)).toEqual([
      "overdue",
      "due_soon",
    ]);

    const tightReminders = await callJson(
      remindersRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets/reminders?withinDays=1",
      writeToken,
    );
    const tightForPet = tightReminders.json.reminders.filter(
      (row: { petId: string }) => row.petId === petId,
    );
    expect(tightForPet.map((row: { status: string }) => row.status)).toEqual(["overdue"]);

    const removeDates = await callJson(
      patchVaccinationRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/vaccinations/${dueSoon.json.vaccination.id}`,
      writeToken,
      { dueOn: null },
      { petId, vaccinationId: dueSoon.json.vaccination.id },
    );
    expect(removeDates.status).toBe(400);
    expect(removeDates.json.error.issues.dueOn).toBeTruthy();

    const clearedDue = await callJson(
      patchVaccinationRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/vaccinations/${dueSoon.json.vaccination.id}`,
      writeToken,
      { dueOn: null, administeredOn: addDays(-2) },
      { petId, vaccinationId: dueSoon.json.vaccination.id },
    );
    expect(clearedDue.status).toBe(200);
    expect(clearedDue.json.vaccination.status).toBe("ok");

    const archived = await callJson(
      deleteVaccinationRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/vaccinations/${ok.json.vaccination.id}`,
      writeToken,
      undefined,
      { petId, vaccinationId: ok.json.vaccination.id },
    );
    expect(archived.status).toBe(200);
    const archivedGet = await callJson(
      getVaccinationRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/vaccinations/${ok.json.vaccination.id}`,
      writeToken,
      undefined,
      { petId, vaccinationId: ok.json.vaccination.id },
    );
    expect(archivedGet.status).toBe(200);
    expect(archivedGet.json.vaccination.archivedAt).toBeTruthy();
  });
});

describe("insurance, emergency vets, handling instructions", () => {
  let petId: string;

  beforeAll(async () => {
    const created = await createPetViaRoute({ name: "Contact Pet", species: "dog" });
    petId = created.json.pet.id;
  });

  it("maintains one primary insurance policy across create, update, and archive", async () => {
    const first = await callJson(
      createInsuranceRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/insurance`,
      writeToken,
      { provider: "Safe Paws", policyNumber: "POL-1" },
      { petId },
    );
    expect(first.status).toBe(201);
    expect(first.json.insurancePolicy.isPrimary).toBe(true);

    const second = await callJson(
      createInsuranceRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/insurance`,
      writeToken,
      { provider: "Second Co", policyNumber: "POL-2", isPrimary: false },
      { petId },
    );
    expect(second.json.insurancePolicy.isPrimary).toBe(false);

    const promoted = await callJson(
      patchInsuranceRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/insurance/${second.json.insurancePolicy.id}`,
      writeToken,
      { isPrimary: true },
      { petId, policyId: second.json.insurancePolicy.id },
    );
    expect(promoted.status).toBe(200);
    expect(promoted.json.insurancePolicy.isPrimary).toBe(true);

    const firstAfter = await callJson(
      getInsuranceRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/insurance/${first.json.insurancePolicy.id}`,
      writeToken,
      undefined,
      { petId, policyId: first.json.insurancePolicy.id },
    );
    expect(firstAfter.json.insurancePolicy.isPrimary).toBe(false);

    const demoted = await callJson(
      patchInsuranceRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/insurance/${second.json.insurancePolicy.id}`,
      writeToken,
      { isPrimary: false },
      { petId, policyId: second.json.insurancePolicy.id },
    );
    expect(demoted.json.insurancePolicy.isPrimary).toBe(false);
    const firstPromoted = await callJson(
      getInsuranceRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/insurance/${first.json.insurancePolicy.id}`,
      writeToken,
      undefined,
      { petId, policyId: first.json.insurancePolicy.id },
    );
    expect(firstPromoted.json.insurancePolicy.isPrimary).toBe(true);

    const archived = await callJson(
      deleteInsuranceRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/insurance/${first.json.insurancePolicy.id}`,
      writeToken,
      undefined,
      { petId, policyId: first.json.insurancePolicy.id },
    );
    expect(archived.status).toBe(200);
    const secondAfterArchive = await callJson(
      getInsuranceRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/insurance/${second.json.insurancePolicy.id}`,
      writeToken,
      undefined,
      { petId, policyId: second.json.insurancePolicy.id },
    );
    expect(secondAfterArchive.json.insurancePolicy.isPrimary).toBe(true);

    const list = await callJson(
      listInsuranceRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/insurance`,
      writeToken,
      undefined,
      { petId },
    );
    expect(list.json.total).toBe(1);
    const invalid = await callJson(
      createInsuranceRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/insurance`,
      writeToken,
      { provider: "", policyNumber: "P1" },
      { petId },
    );
    expect(invalid.status).toBe(400);
    expect(invalid.json.error.issues.provider).toBeTruthy();
  });

  it("maintains one primary emergency vet and validates contacts", async () => {
    const first = await callJson(
      createVetRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/emergency-vets`,
      writeToken,
      { clinicName: "Night Owl ER", phone: "555-0100" },
      { petId },
    );
    expect(first.status).toBe(201);
    expect(first.json.emergencyVet.isPrimary).toBe(true);

    const second = await callJson(
      createVetRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/emergency-vets`,
      writeToken,
      { clinicName: "Second ER", phone: "555-0200", isPrimary: true },
      { petId },
    );
    expect(second.json.emergencyVet.isPrimary).toBe(true);
    const firstAfter = await callJson(
      getVetRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/emergency-vets/${first.json.emergencyVet.id}`,
      writeToken,
      undefined,
      { petId, vetId: first.json.emergencyVet.id },
    );
    expect(firstAfter.json.emergencyVet.isPrimary).toBe(false);

    const archived = await callJson(
      deleteVetRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/emergency-vets/${second.json.emergencyVet.id}`,
      writeToken,
      undefined,
      { petId, vetId: second.json.emergencyVet.id },
    );
    expect(archived.status).toBe(200);
    const firstPromoted = await callJson(
      getVetRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/emergency-vets/${first.json.emergencyVet.id}`,
      writeToken,
      undefined,
      { petId, vetId: first.json.emergencyVet.id },
    );
    expect(firstPromoted.json.emergencyVet.isPrimary).toBe(true);

    const invalid = await callJson(
      createVetRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/emergency-vets`,
      writeToken,
      { clinicName: "Clinic", phone: "" },
      { petId },
    );
    expect(invalid.status).toBe(400);
    expect(invalid.json.error.issues.phone).toBeTruthy();

    const list = await callJson(
      listVetsRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/emergency-vets`,
      writeToken,
      undefined,
      { petId },
    );
    expect(list.json.total).toBe(1);
  });

  it("replaces handling instructions with null normalization and archives them", async () => {
    const empty = await callJson(
      getHandlingRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/handling-instructions`,
      writeToken,
      undefined,
      { petId },
    );
    expect(empty.status).toBe(200);
    expect(empty.json.handlingInstructions).toBeNull();

    const put = await callJson(
      putHandlingRoute as unknown as RouteHandler,
      "PUT",
      `/api/v1/pets/${petId}/handling-instructions`,
      writeToken,
      {
        careNotes: "Warm bed by the window",
        feedingInstructions: "Two scoops twice a day",
        ownerContactEmail: "  Owner@Example.com ",
        backupContactPhone: "555-0300",
        behaviorWarnings: "   ",
      },
      { petId },
    );
    expect(put.status).toBe(200);
    expect(put.json.handlingInstructions.careNotes).toBe("Warm bed by the window");
    expect(put.json.handlingInstructions.ownerContactEmail).toBe("owner@example.com");
    expect(put.json.handlingInstructions.behaviorWarnings).toBeNull();
    expect(put.json.handlingInstructions.medicationInstructions).toBeNull();

    const replaced = await callJson(
      putHandlingRoute as unknown as RouteHandler,
      "PUT",
      `/api/v1/pets/${petId}/handling-instructions`,
      writeToken,
      { careNotes: "Only this remains" },
      { petId },
    );
    expect(replaced.status).toBe(200);
    expect(replaced.json.handlingInstructions.id).toBe(put.json.handlingInstructions.id);
    expect(replaced.json.handlingInstructions.feedingInstructions).toBeNull();
    expect(replaced.json.handlingInstructions.ownerContactEmail).toBeNull();

    const badEmail = await callJson(
      putHandlingRoute as unknown as RouteHandler,
      "PUT",
      `/api/v1/pets/${petId}/handling-instructions`,
      writeToken,
      { ownerContactEmail: "not-an-email" },
      { petId },
    );
    expect(badEmail.status).toBe(400);
    expect(badEmail.json.error.issues.ownerContactEmail).toBeTruthy();

    const archived = await callJson(
      deleteHandlingRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/handling-instructions`,
      writeToken,
      undefined,
      { petId },
    );
    expect(archived.status).toBe(200);
    const after = await callJson(
      getHandlingRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/handling-instructions`,
      writeToken,
      undefined,
      { petId },
    );
    expect(after.json.handlingInstructions).toBeNull();
    const archivedAgain = await callJson(
      deleteHandlingRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/handling-instructions`,
      writeToken,
      undefined,
      { petId },
    );
    expect(archivedAgain.status).toBe(200);
  });
});

describe("purge and audit trail", () => {
  it("allows only admins to purge, deletes children and blobs, and audits field names only", async () => {
    const created = await createPetViaRoute({
      name: "Purge Pet",
      species: "dog",
      microchipNumber: "CHIP-PURGE-98765",
    });
    const petId = created.json.pet.id;

    const weight = await callJson(
      createWeightRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/weights`,
      writeToken,
      { measuredOn: "2026-01-01", value: 8, unit: "kg" },
      { petId },
    );
    const record = await callJson(
      createHealthRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/health-records`,
      writeToken,
      { procedureType: "surgery", performedOn: "2026-01-02", notes: "Secret surgery note" },
      { petId },
    );
    const form = new FormData();
    form.append("kind", "medical_record");
    form.append("healthRecordId", record.json.healthRecord.id);
    form.append("caption", "Private document");
    form.append("file", new File([new Uint8Array(Buffer.from("secret pdf"))], "scan.pdf", { type: "application/pdf" }));
    const upload = await uploadFileRoute(
      new Request(`http://localhost/api/v1/pets/${petId}/files`, {
        method: "POST",
        headers: { authorization: `Bearer ${writeToken}` },
        body: form,
      }),
      { params: Promise.resolve({ petId }) },
    );
    expect(upload.status).toBe(201);
    const uploaded = (await upload.json()) as { file: { id: string } };
    const storedRow = await db
      .select({ storageKey: petFiles.storageKey })
      .from(petFiles)
      .where(eq(petFiles.id, uploaded.file.id));

    const nonAdminPurge = await callJson(
      deletePetRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}?purge=true`,
      writeToken,
      undefined,
      { petId },
    );
    expect(nonAdminPurge.status).toBe(403);
    expect(nonAdminPurge.json.error.code).toBe("forbidden");

    const adminPurge = await callJson(
      deletePetRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}?purge=true`,
      adminToken,
      undefined,
      { petId },
    );
    expect(adminPurge.status).toBe(200);
    expect(adminPurge.json).toEqual({ ok: true });

    const petRow = await db.select().from(pets).where(eq(pets.id, petId));
    expect(petRow).toHaveLength(0);
    const weightRows = await db
      .select()
      .from(petWeightEntries)
      .where(eq(petWeightEntries.id, weight.json.weight.id));
    expect(weightRows).toHaveLength(0);
    const recordRows = await db
      .select()
      .from(petHealthRecords)
      .where(eq(petHealthRecords.id, record.json.healthRecord.id));
    expect(recordRows).toHaveLength(0);
    const fileRows = await db.select().from(petFiles).where(eq(petFiles.petId, petId));
    expect(fileRows).toHaveLength(0);
    const { storedFileExists } = await import("@/server/storage/files");
    expect(await storedFileExists(storedRow[0]!.storageKey)).toBe(false);

    const audits = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, petId));
    expect(audits.some((event) => event.action === "pet.purge")).toBe(true);
    expect(audits.every((event) => event.propertyId === null)).toBe(true);
    for (const event of audits) {
      const diff = event.diff as { fields?: unknown };
      expect(Object.keys(diff)).toEqual(["fields"]);
      expect(Array.isArray(diff.fields)).toBe(true);
    }
    const allPetAudits = await db
      .select()
      .from(auditEvents)
      .where(inArray(auditEvents.actorId, [regular.id, admin.id]));
    const petAudits = allPetAudits.filter((event) => event.action.startsWith("pet"));
    expect(petAudits.length).toBeGreaterThan(0);
    for (const event of petAudits) {
      expect(event.propertyId).toBeNull();
      expect(JSON.stringify(event.diff)).not.toContain("CHIP-PURGE-98765");
      expect(JSON.stringify(event.diff)).not.toContain("Secret surgery note");
      expect(JSON.stringify(event.diff)).not.toContain("scan.pdf");
      expect(JSON.stringify(event.diff)).not.toContain("Private document");
    }
  });
});
