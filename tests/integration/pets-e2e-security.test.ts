import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import { petFiles, pets } from "@/server/db/schema/pets";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { createTokenKey } from "@/server/services/tokens";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { readStoredFile } from "@/server/storage/files";
import { addDaysDateOnly } from "@/lib/pets/vaccinations";
import { utcTodayDateOnly } from "@/lib/pets/age";
import { navHref, visibleNav } from "@/components/nav";
import {
  buildSitterHandoff,
  renderSitterHandoffHtml,
  renderSitterHandoffText,
  type SitterHandoff,
} from "@/lib/pets/sitterHandoff";
import { GET as listPetsRoute, POST as createPetRoute } from "@/app/api/v1/pets/route";
import {
  DELETE as deletePetRoute,
  GET as getPetRoute,
} from "@/app/api/v1/pets/[petId]/route";
import { GET as remindersRoute } from "@/app/api/v1/pets/reminders/route";
import { POST as createWeightRoute } from "@/app/api/v1/pets/[petId]/weights/route";
import { POST as createHealthRoute } from "@/app/api/v1/pets/[petId]/health-records/route";
import { GET as getHealthRoute } from "@/app/api/v1/pets/[petId]/health-records/[recordId]/route";
import {
  POST as uploadFileRoute,
  GET as listFilesRoute,
} from "@/app/api/v1/pets/[petId]/files/route";
import {
  DELETE as deleteFileRoute,
  GET as getFileRoute,
  PATCH as patchFileRoute,
} from "@/app/api/v1/pets/[petId]/files/[fileId]/route";
import { GET as contentRoute } from "@/app/api/v1/pets/[petId]/files/[fileId]/content/route";
import { GET as thumbnailRoute } from "@/app/api/v1/pets/[petId]/files/[fileId]/thumbnail/route";
import { POST as createVaccinationRoute } from "@/app/api/v1/pets/[petId]/vaccinations/route";
import { POST as createInsuranceRoute } from "@/app/api/v1/pets/[petId]/insurance/route";
import { POST as createVetRoute } from "@/app/api/v1/pets/[petId]/emergency-vets/route";
import { DELETE as deleteVetRoute } from "@/app/api/v1/pets/[petId]/emergency-vets/[vetId]/route";
import {
  DELETE as deleteHandlingRoute,
  PUT as putHandlingRoute,
} from "@/app/api/v1/pets/[petId]/handling-instructions/route";
import { GET as previewRoute } from "@/app/api/v1/pets/[petId]/sitter-handoff/route";
import { GET as exportRoute } from "@/app/api/v1/pets/[petId]/sitter-handoff/export/route";
import { POST as emailRoute } from "@/app/api/v1/pets/[petId]/sitter-handoff/email/route";

const { sendMailMock } = vi.hoisted(() => ({ sendMailMock: vi.fn() }));

vi.mock("@/server/mail", () => ({
  sendMail: sendMailMock,
}));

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
const fixtureDir = path.join(process.cwd(), "tests", "fixtures");

const GENERATED_AT_PLACEHOLDER = "2000-01-01T00:00:00.000Z";
const ISO_TIMESTAMP_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g;

function normalizedTimestamps(value: string): string {
  return value.replace(ISO_TIMESTAMP_RE, GENERATED_AT_PLACEHOLDER);
}

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `te2e-${label}-${randomUUID()}`;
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
      await rm(path.resolve(config.UPLOAD_DIR, "pets", petId), {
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

async function upload(
  targetPetId: string,
  token: string | null,
  fields: Record<string, string>,
  file: File | null,
) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  if (file) form.append("file", file);
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const request = new Request(`http://localhost/api/v1/pets/${targetPetId}/files`, {
    method: "POST",
    headers,
    body: form,
  });
  const response = await uploadFileRoute(request, {
    params: Promise.resolve({ petId: targetPetId }),
  });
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
let owner: TestUser;
let writeToken: string;
let readToken: string;
let propertyToken: string;
let property: Property;
let petId: string;
let otherPetId: string;
let weightId: string;
let healthRecordId: string;
let photoFileId: string;
let documentFileId: string;
let insurancePolicyId: string;
let vaccinationReminderId: string;
let gpsJpegBytes: Buffer;
let pdfBytes: Buffer;

const CANARIES: Record<string, string> = {
  microchip: "E2E-MICROCHIP-SECRET-001",
  color: "E2E-COLOR-PUBLIC-001",
  birthDate: "2019-02-03",
  healthProcedureName: "E2E-HEALTH-PROCEDURE-SECRET-001",
  healthVet: "E2E-HEALTH-VET-SECRET-001",
  healthClinic: "E2E-HEALTH-CLINIC-SECRET-001",
  healthNotes: "E2E-HEALTH-NOTES-SECRET-001",
  healthDate: "2026-11-02",
  vaccineDueSoonName: "E2E-VACCINE-DUE-SOON-SECRET-001",
  vaccineLaterName: "E2E-VACCINE-LATER-SECRET-001",
  vaccineAdministeredBy: "E2E-VACCINE-CLINIC-SECRET-001",
  vaccineNotes: "E2E-VACCINE-NOTES-SECRET-001",
  weightNote: "E2E-WEIGHT-NOTE-SECRET-001",
  weightDate: "2026-12-20",
  insuranceProvider: "E2E-INSURANCE-PROVIDER-SECRET-001",
  policyNumber: "E2E-POLICY-SECRET-001",
  coverageNotes: "E2E-COVERAGE-SECRET-001",
  claimContact: "E2E-CLAIM-SECRET-001",
  documentFileName: "E2E-FILENAME-SECRET-001.pdf",
  documentCaption: "E2E-CAPTION-SECRET-001",
  photoFileName: "E2E-PHOTO-SECRET-001.jpg",
  photoCaption: "E2E-PHOTO-CAPTION-SECRET-001",
  archivedHandlingCanary: "E2E-ARCHIVED-HANDLING-CANARY-001",
  archivedVetCanary: "E2E-ARCHIVED-VET-CANARY-001",
};

const SAFE = {
  petName: "Biscuit E2E",
  species: "dog",
  breed: "Labrador Retriever",
  careNotes: "Slow morning walks only.",
  feeding: "One cup of kibble twice a day.",
  medication: "Joint supplement with breakfast.",
  behavior: "Nervous around bicycles.",
  contactRules: "Text Maya if Biscuit skips a meal.",
  ownerName: "Maya Chen",
  ownerPhone: "+1-555-0100",
  ownerEmail: "maya.e2e@hearth.test",
  backupName: "Sam Rivera",
  backupPhone: "+1-555-0101",
  clinicName: "Riverbend Emergency Animal Hospital",
  clinicPhone: "+1-555-0142",
  clinicHours: "Open 24 hours",
  clinicDirections: "Take exit 12 and follow the signs.",
};

const sensitiveValues = new Set<string>(Object.values(CANARIES));

function expectNoSensitiveValues(value: string, label: string) {
  for (const secret of sensitiveValues) {
    expect(value, `${label} leaked ${secret}`).not.toContain(secret);
  }
}

function expectExactHandoffKeys(handoff: SitterHandoff) {
  expect(Object.keys(handoff).sort()).toEqual([
    "care",
    "emergencyVet",
    "generatedAt",
    "ownerContact",
    "pet",
  ]);
  expect(Object.keys(handoff.pet).sort()).toEqual(["breed", "name", "species"]);
  expect(Object.keys(handoff.care).sort()).toEqual([
    "behaviorWarnings",
    "careNotes",
    "feedingInstructions",
    "medicationInstructions",
    "sitterContactRules",
  ]);
  expect(Object.keys(handoff.ownerContact).sort()).toEqual([
    "backupName",
    "backupPhone",
    "email",
    "name",
    "phone",
  ]);
  expect(Object.keys(handoff.emergencyVet!).sort()).toEqual([
    "addressLine1",
    "addressLine2",
    "city",
    "clinicName",
    "country",
    "directions",
    "hours",
    "phone",
    "postalCode",
    "region",
  ]);
}

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  property = await createProperty(admin.actor, {
    name: `E2E Pet Property ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  createdPropertyIds.push(property.id);
  await addMember(admin.actor, property.id, owner.id, "owner");

  writeToken = (
    await createTokenKey(owner.actor, { name: "e2e-pets-write", scopes: ["read", "write"] })
  ).token;
  readToken = (
    await createTokenKey(owner.actor, { name: "e2e-pets-read", scopes: ["read"] })
  ).token;
  propertyToken = (
    await createTokenKey(owner.actor, {
      name: "e2e-pets-property",
      scopes: ["read", "write"],
      propertyId: property.id,
    })
  ).token;

  gpsJpegBytes = await readFile(path.join(fixtureDir, "gps-photo.jpg"));
  pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj\n<</Type/Catalog>>\nendobj\ntrailer\n<</Root 1 0 R>>\n%%EOF\n");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

beforeEach(() => {
  sendMailMock.mockReset();
  sendMailMock.mockResolvedValue(undefined);
});

describe("pet tracker end-to-end flow", () => {
  it("covers creating a pet, weight, health file/photo, vaccination reminder, insurance, emergency vet, and handling instructions", async () => {
    const today = utcTodayDateOnly();
    const administeredOn = addDaysDateOnly(today, -12);
    const dueSoonOn = addDaysDateOnly(today, 5);
    const laterDueOn = addDaysDateOnly(today, 200);
    const notificationDate = addDaysDateOnly(today, -2);
    const weightDate = addDaysDateOnly(today, -20);
    const healthDate = addDaysDateOnly(today, -30);

    // 1. Create a pet with sensitive metadata.
    const created = await callJson(createPetRoute as unknown as RouteHandler, "POST", "/api/v1/pets", writeToken, {
      name: SAFE.petName,
      species: SAFE.species,
      breed: SAFE.breed,
      sex: "female",
      birthDate: CANARIES.birthDate,
      birthDateIsEstimated: false,
      microchipNumber: CANARIES.microchip,
      colorMarkings: CANARIES.color,
    });
    expect(created.status).toBe(201);
    petId = created.json.pet.id;
    createdPetIds.push(petId);
    expect(created.json.pet.microchipNumber).toBe(CANARIES.microchip);
    expect(created.json.pet.currentWeight).toBeNull();

    // 2. Add two weight entries; latest non-archived drives currentWeight.
    const weight1 = await callJson(
      createWeightRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/weights`,
      writeToken,
      { measuredOn: weightDate, value: 28.4, unit: "kg", notes: CANARIES.weightNote },
      { petId },
    );
    expect(weight1.status).toBe(201);
    weightId = weight1.json.weight.id;
    const weight2 = await callJson(
      createWeightRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/weights`,
      writeToken,
      { measuredOn: notificationDate, value: 29.1, unit: "kg" },
      { petId },
    );
    expect(weight2.status).toBe(201);
    const petAfterWeight = await callJson(
      getPetRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}`,
      readToken,
      undefined,
      { petId },
    );
    expect(petAfterWeight.status).toBe(200);
    expect(petAfterWeight.json.pet.currentWeight.value).toBe(29.1);
    expect(petAfterWeight.json.pet.currentWeight.measuredOn).toBe(notificationDate);

    // 3. Create a health record and attach a health document and a photo.
    const health = await callJson(
      createHealthRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/health-records`,
      writeToken,
      {
        procedureType: "surgery",
        procedureName: CANARIES.healthProcedureName,
        performedOn: healthDate,
        vetName: CANARIES.healthVet,
        clinicName: CANARIES.healthClinic,
        notes: CANARIES.healthNotes,
      },
      { petId },
    );
    expect(health.status).toBe(201);
    healthRecordId = health.json.healthRecord.id;

    const uploadedPhoto = await upload(
      petId,
      writeToken,
      {
        kind: "photo",
        isPrimary: "true",
        caption: CANARIES.photoCaption,
      },
      new File([new Uint8Array(gpsJpegBytes)], `../../${CANARIES.photoFileName}`, {
        type: "image/jpeg",
      }),
    );
    expect(uploadedPhoto.status).toBe(201);
    photoFileId = uploadedPhoto.json.file.id;
    expect(uploadedPhoto.json.file.filename).toBe(CANARIES.photoFileName);
    expect(uploadedPhoto.json.file.caption).toBe(CANARIES.photoCaption);
    expect(uploadedPhoto.json.file.thumbnailUrl).toBe(
      `/api/v1/pets/${petId}/files/${photoFileId}/thumbnail`,
    );
    expect(uploadedPhoto.json.file.contentUrl).toBe(
      `/api/v1/pets/${petId}/files/${photoFileId}/content`,
    );
    expect(JSON.stringify(uploadedPhoto.json)).not.toContain("storageKey");

    const uploadedDocument = await upload(
      petId,
      writeToken,
      {
        kind: "medical_record",
        healthRecordId,
        caption: CANARIES.documentCaption,
      },
      new File([new Uint8Array(pdfBytes)], CANARIES.documentFileName, {
        type: "application/pdf",
      }),
    );
    expect(uploadedDocument.status).toBe(201);
    documentFileId = uploadedDocument.json.file.id;
    expect(uploadedDocument.json.file.healthRecordId).toBe(healthRecordId);

    const healthDetail = await callJson(
      getHealthRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/health-records/${healthRecordId}`,
      readToken,
      undefined,
      { petId, recordId: healthRecordId },
    );
    expect(healthDetail.status).toBe(200);
    expect(healthDetail.json.healthRecord.fileCount).toBe(1);
    expect(healthDetail.json.files.map((file: { id: string }) => file.id)).toEqual([documentFileId]);
    expect(Object.keys(healthDetail.json.files[0])).not.toContain("storageKey");
    expect(Object.keys(healthDetail.json.files[0])).not.toContain("thumbnailStorageKey");

    const photoRow = (await db.select().from(petFiles).where(eq(petFiles.id, photoFileId)))[0]!;
    const storedPhoto = await readStoredFile(photoRow.storageKey);
    const storedMeta = await sharp(storedPhoto).metadata();
    expect(storedMeta.exif).toBeUndefined();
    expect(photoRow.storageKey.startsWith(`pets/${petId}/`)).toBe(true);
    expect(photoRow.thumbnailStorageKey).toBeTruthy();

    // 4. Record a vaccination with a future due date and confirm reminder surfacing.
    const dueSoonVaccine = await callJson(
      createVaccinationRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/vaccinations`,
      writeToken,
      {
        vaccineName: CANARIES.vaccineDueSoonName,
        administeredOn,
        dueOn: dueSoonOn,
        administeredBy: CANARIES.vaccineAdministeredBy,
        notes: CANARIES.vaccineNotes,
      },
      { petId },
    );
    expect(dueSoonVaccine.status).toBe(201);
    vaccinationReminderId = dueSoonVaccine.json.vaccination.id;
    expect(dueSoonVaccine.json.vaccination.status).toBe("due_soon");
    expect(dueSoonVaccine.json.vaccination.daysUntilDue).toBe(5);

    const laterVaccine = await callJson(
      createVaccinationRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/vaccinations`,
      writeToken,
      {
        vaccineName: CANARIES.vaccineLaterName,
        administeredOn,
        dueOn: laterDueOn,
      },
      { petId },
    );
    expect(laterVaccine.status).toBe(201);
    expect(laterVaccine.json.vaccination.status).toBe("ok");

    const remindersDefault = await callJson(
      remindersRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets/reminders",
      readToken,
    );
    expect(remindersDefault.status).toBe(200);
    const matchingDefault = remindersDefault.json.reminders.find(
      (reminder: { vaccinationId: string }) => reminder.vaccinationId === vaccinationReminderId,
    );
    expect(matchingDefault).toMatchObject({
      petId,
      petName: SAFE.petName,
      vaccineName: CANARIES.vaccineDueSoonName,
      dueOn: dueSoonOn,
      daysUntilDue: 5,
      status: "due_soon",
    });
    expect(
      remindersDefault.json.reminders.some(
        (reminder: { vaccinationId: string }) =>
          reminder.vaccinationId === laterVaccine.json.vaccination.id,
      ),
    ).toBe(false);

    const remindersWide = await callJson(
      remindersRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets/reminders?withinDays=365",
      readToken,
    );
    expect(remindersWide.status).toBe(200);
    expect(
      remindersWide.json.reminders.some(
        (reminder: { vaccinationId: string }) =>
          reminder.vaccinationId === laterVaccine.json.vaccination.id,
      ),
    ).toBe(true);

    // 5. Save insurance and emergency vet info.
    const insurance = await callJson(
      createInsuranceRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/insurance`,
      writeToken,
      {
        provider: CANARIES.insuranceProvider,
        policyNumber: CANARIES.policyNumber,
        coverageNotes: CANARIES.coverageNotes,
        claimContact: CANARIES.claimContact,
        isPrimary: true,
      },
      { petId },
    );
    expect(insurance.status).toBe(201);
    insurancePolicyId = insurance.json.insurancePolicy.id;
    expect(insurance.json.insurancePolicy.policyNumber).toBe(CANARIES.policyNumber);

    const vet = await callJson(
      createVetRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/emergency-vets`,
      writeToken,
      {
        clinicName: SAFE.clinicName,
        phone: SAFE.clinicPhone,
        addressLine1: "4100 River Road",
        city: "Springfield",
        region: "OR",
        postalCode: "97477",
        country: "USA",
        hours: SAFE.clinicHours,
        directions: SAFE.clinicDirections,
        isPrimary: true,
      },
      { petId },
    );
    expect(vet.status).toBe(201);

    const secondaryVet = await callJson(
      createVetRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/emergency-vets`,
      writeToken,
      {
        clinicName: CANARIES.archivedVetCanary,
        phone: "+1-555-0199",
        isPrimary: false,
      },
      { petId },
    );
    expect(secondaryVet.status).toBe(201);
    const archivedVet = await callJson(
      deleteVetRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/emergency-vets/${secondaryVet.json.emergencyVet.id}`,
      writeToken,
      undefined,
      { petId, vetId: secondaryVet.json.emergencyVet.id },
    );
    expect(archivedVet.status).toBe(200);

    // 6. Save handling instructions, then replace them and ensure archived content is excluded.
    const oldHandling = await callJson(
      putHandlingRoute as unknown as RouteHandler,
      "PUT",
      `/api/v1/pets/${petId}/handling-instructions`,
      writeToken,
      { careNotes: CANARIES.archivedHandlingCanary },
      { petId },
    );
    expect(oldHandling.status).toBe(200);
    const archivedHandling = await callJson(
      deleteHandlingRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/handling-instructions`,
      writeToken,
      undefined,
      { petId },
    );
    expect(archivedHandling.status).toBe(200);

    const handling = await callJson(
      putHandlingRoute as unknown as RouteHandler,
      "PUT",
      `/api/v1/pets/${petId}/handling-instructions`,
      writeToken,
      {
        careNotes: SAFE.careNotes,
        feedingInstructions: SAFE.feeding,
        medicationInstructions: SAFE.medication,
        behaviorWarnings: SAFE.behavior,
        sitterContactRules: SAFE.contactRules,
        ownerContactName: SAFE.ownerName,
        ownerContactPhone: SAFE.ownerPhone,
        ownerContactEmail: SAFE.ownerEmail,
        backupContactName: SAFE.backupName,
        backupContactPhone: SAFE.backupPhone,
      },
      { petId },
    );
    expect(handling.status).toBe(200);
    expect(handling.json.handlingInstructions.feedingInstructions).toBe(SAFE.feeding);

    // Sensitive identifiers and owner auth email must not appear in exports either.
    sensitiveValues.add(petId);
    sensitiveValues.add(weightId);
    sensitiveValues.add(healthRecordId);
    sensitiveValues.add(photoFileId);
    sensitiveValues.add(documentFileId);
    sensitiveValues.add(insurancePolicyId);
    sensitiveValues.add(vaccinationReminderId);
    sensitiveValues.add(owner.id);
    sensitiveValues.add(owner.email);
    sensitiveValues.add(photoRow.storageKey);
    sensitiveValues.add(photoRow.thumbnailStorageKey!);
    sensitiveValues.add(dueSoonOn);
    sensitiveValues.add(laterDueOn);
    sensitiveValues.add(administeredOn);
    sensitiveValues.add(healthDate);
    sensitiveValues.add(weightDate);
    sensitiveValues.add(notificationDate);
    sensitiveValues.add(String(laterVaccine.json.vaccination.id));
    sensitiveValues.add(String(secondaryVet.json.emergencyVet.id));

    // 7. List summary has no sensitive fields; counts reflect all entities.
    const listed = await callJson(
      listPetsRoute as unknown as RouteHandler,
      "GET",
      "/api/v1/pets?q=E2E",
      readToken,
    );
    expect(listed.status).toBe(200);
    const summary = listed.json.pets.find((pet: { id: string }) => pet.id === petId);
    expect(summary).toBeTruthy();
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
    expect(JSON.stringify(listed.json)).not.toContain(CANARIES.microchip);

    const detail = await callJson(
      getPetRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}`,
      readToken,
      undefined,
      { petId },
    );
    expect(detail.status).toBe(200);
    expect(detail.json.pet.counts).toEqual({
      weightEntries: 2,
      healthRecords: 1,
      vaccinations: 2,
      insurancePolicies: 1,
      emergencyVets: 1,
      files: 2,
    });
  });

  it("keeps Pets top-level and tied to the household rather than a property", async () => {
    expect(visibleNav(false).find((item) => item.label === "Pets")?.href).toBe("/pets");
    expect(navHref("/pets", property.name)).toBe("/pets");
    expect(navHref("/pets", null, property.name)).toBe("/pets");

    // Pet schema has no property_id column.
    const petColumns = Object.keys(pets);
    expect(petColumns).toContain("id");
    expect(petColumns).not.toContain("propertyId");
    expect(petColumns).not.toContain("property_id");

    // Property-scoped tokens are rejected across pet read/write/export requests.
    const propertyCases: Array<Promise<{ status: number }>> = [
      callJson(listPetsRoute as unknown as RouteHandler, "GET", "/api/v1/pets", propertyToken),
      callJson(remindersRoute as unknown as RouteHandler, "GET", "/api/v1/pets/reminders", propertyToken),
      callJson(
        getPetRoute as unknown as RouteHandler,
        "GET",
        `/api/v1/pets/${petId}`,
        propertyToken,
        undefined,
        { petId },
      ),
      callJson(
        previewRoute as unknown as RouteHandler,
        "GET",
        `/api/v1/pets/${petId}/sitter-handoff`,
        propertyToken,
        undefined,
        { petId },
      ),
      callJson(
        exportRoute as unknown as RouteHandler,
        "GET",
        `/api/v1/pets/${petId}/sitter-handoff/export?format=html`,
        propertyToken,
        undefined,
        { petId },
      ),
      callJson(
        emailRoute as unknown as RouteHandler,
        "POST",
        `/api/v1/pets/${petId}/sitter-handoff/email`,
        propertyToken,
        { to: "sitter@example.com" },
        { petId },
      ),
    ];
    for (const result of await Promise.all(propertyCases)) {
      expect(result.status).toBe(403);
    }
  });

  it("does not leak any sensitive field through sitter preview, HTML/TXT export, print view, or email", async () => {
    const preview = await callJson(
      previewRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff`,
      readToken,
      undefined,
      { petId },
    );
    expect(preview.status).toBe(200);
    expectNoSensitiveValues(preview.text, "preview");
    expect(preview.text).not.toContain("isPrimary");
    expect(preview.text).not.toContain("storageKey");
    const handoff = preview.json.handoff as SitterHandoff;
    expectExactHandoffKeys(handoff);
    expect(handoff.pet).toEqual({
      name: SAFE.petName,
      species: SAFE.species,
      breed: SAFE.breed,
    });
    expect(handoff.care).toEqual({
      careNotes: SAFE.careNotes,
      feedingInstructions: SAFE.feeding,
      medicationInstructions: SAFE.medication,
      behaviorWarnings: SAFE.behavior,
      sitterContactRules: SAFE.contactRules,
    });
    expect(handoff.ownerContact).toEqual({
      name: SAFE.ownerName,
      phone: SAFE.ownerPhone,
      email: SAFE.ownerEmail,
      backupName: SAFE.backupName,
      backupPhone: SAFE.backupPhone,
    });
    expect(handoff.emergencyVet?.clinicName).toBe(SAFE.clinicName);
    expect(handoff.emergencyVet?.phone).toBe(SAFE.clinicPhone);
    expect(handoff.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(handoff.care.careNotes).not.toContain(CANARIES.archivedHandlingCanary);
    expect(handoff.emergencyVet?.clinicName).not.toBe(CANARIES.archivedVetCanary);

    const htmlExport = await callJson(
      exportRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff/export?format=html`,
      readToken,
      undefined,
      { petId },
    );
    expect(htmlExport.status).toBe(200);
    expect(htmlExport.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(htmlExport.headers.get("content-disposition")).toMatch(
      /^inline; filename="biscuit-e2e-sitter-handoff-\d{4}-\d{2}-\d{2}\.html"$/,
    );
    expect(htmlExport.headers.get("cache-control")).toBe("private, no-store");
    expect(htmlExport.headers.get("x-content-type-options")).toBe("nosniff");
    expect(htmlExport.text).toContain("@media print");
    expect(htmlExport.text).toContain("noindex");
    expect(htmlExport.text).not.toContain("<script");
    expectNoSensitiveValues(htmlExport.text, "html export");
    expect(normalizedTimestamps(htmlExport.text)).toBe(
      renderSitterHandoffHtml({ ...handoff, generatedAt: GENERATED_AT_PLACEHOLDER }),
    );

    const txtExport = await callJson(
      exportRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff/export?format=txt`,
      readToken,
      undefined,
      { petId },
    );
    expect(txtExport.status).toBe(200);
    expect(txtExport.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(txtExport.headers.get("content-disposition")).toMatch(
      /^attachment; filename="biscuit-e2e-sitter-handoff-\d{4}-\d{2}-\d{2}\.txt"$/,
    );
    expect(txtExport.headers.get("cache-control")).toBe("private, no-store");
    expect(txtExport.headers.get("x-content-type-options")).toBe("nosniff");
    expectNoSensitiveValues(txtExport.text, "txt export");
    expect(normalizedTimestamps(txtExport.text)).toBe(
      renderSitterHandoffText({ ...handoff, generatedAt: GENERATED_AT_PLACEHOLDER }),
    );

    // The client print preview renders the server handoff with the same shared renderer.
    const printHtml = renderSitterHandoffHtml(handoff);
    expect(printHtml).not.toContain("<script");
    expect(printHtml).toContain("@media print");
    expectNoSensitiveValues(printHtml, "print view");
    expect(normalizedTimestamps(printHtml)).toBe(normalizedTimestamps(htmlExport.text));

    const builtFromSource = buildSitterHandoff({
      pet: handoff.pet,
      handlingInstructions: {
        ...handoff.care,
        ownerContactName: handoff.ownerContact.name,
        ownerContactPhone: handoff.ownerContact.phone,
        ownerContactEmail: handoff.ownerContact.email,
        backupContactName: handoff.ownerContact.backupName,
        backupContactPhone: handoff.ownerContact.backupPhone,
      },
      emergencyVet: handoff.emergencyVet,
      generatedAt: handoff.generatedAt,
    });
    expect(builtFromSource).toEqual(handoff);

    const emailed = await callJson(
      emailRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${petId}/sitter-handoff/email`,
      writeToken,
      { to: "Sitter@Example.com", message: "Hi Sam, thanks for watching Biscuit." },
      { petId },
    );
    expect(emailed.status).toBe(200);
    expect(emailed.json).toEqual({ ok: true, to: "sitter@example.com" });
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const payload = sendMailMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(["html", "subject", "text", "to"]);
    expect(payload).not.toHaveProperty("attachments");
    expect(payload.to).toBe("sitter@example.com");
    expect(payload.subject).toBe(`Pet care instructions for ${SAFE.petName}`);
    expect(payload.html).not.toContain("Hi Sam, thanks for watching Biscuit.");
    expect(String(payload.text).startsWith("Hi Sam, thanks for watching Biscuit.\n\n")).toBe(true);
    expectNoSensitiveValues(JSON.stringify(payload), "email payload");
    expect(normalizedTimestamps(String(payload.html))).toBe(
      normalizedTimestamps(htmlExport.text),
    );
    expect(normalizedTimestamps(String(payload.text))).toBe(
      `Hi Sam, thanks for watching Biscuit.\n\n${normalizedTimestamps(txtExport.text)}`,
    );
  });

  it("enforces file upload access control, token scopes, archive rules, and cross-pet isolation", async () => {
    // The file list excludes internal storage keys and rejects property-scoped tokens.
    const readList = await callJson(
      listFilesRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/files`,
      readToken,
      undefined,
      { petId },
    );
    expect(readList.status).toBe(200);
    expect(readList.json.files.map((file: { id: string }) => file.id).sort()).toEqual(
      [photoFileId, documentFileId].sort(),
    );
    for (const file of readList.json.files) {
      expect(Object.keys(file)).not.toContain("storageKey");
      expect(Object.keys(file)).not.toContain("thumbnailStorageKey");
    }
    const propertyList = await callJson(
      listFilesRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${petId}/files`,
      propertyToken,
      undefined,
      { petId },
    );
    expect(propertyList.status).toBe(403);

    // Anonymous file reads are rejected.
    const anonymousContent = await contentRoute(
      new Request(`http://localhost/api/v1/pets/${petId}/files/${photoFileId}/content`),
      { params: Promise.resolve({ petId, fileId: photoFileId }) },
    );
    expect(anonymousContent.status).toBe(401);
    const anonymousThumb = await thumbnailRoute(
      new Request(`http://localhost/api/v1/pets/${petId}/files/${photoFileId}/thumbnail`),
      { params: Promise.resolve({ petId, fileId: photoFileId }) },
    );
    expect(anonymousThumb.status).toBe(401);

    // Read token can download; read token cannot upload, patch, or delete.
    const readContent = await contentRoute(
      new Request(`http://localhost/api/v1/pets/${petId}/files/${photoFileId}/content`, {
        headers: { authorization: `Bearer ${readToken}` },
      }),
      { params: Promise.resolve({ petId, fileId: photoFileId }) },
    );
    expect(readContent.status).toBe(200);
    expect(readContent.headers.get("cache-control")).toBe("private, no-store");
    expect(readContent.headers.get("x-content-type-options")).toBe("nosniff");
    expect(readContent.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(readContent.headers.get("content-type")).toBe("image/jpeg");
    const readBytes = Buffer.from(await readContent.arrayBuffer());
    const photoRow = (await db.select().from(petFiles).where(eq(petFiles.id, photoFileId)))[0]!;
    expect(readBytes.equals(await readStoredFile(photoRow.storageKey))).toBe(true);

    const readTokenUpload = await upload(
      petId,
      readToken,
      { kind: "document" },
      new File([new Uint8Array(pdfBytes)], "read-only.pdf", { type: "application/pdf" }),
    );
    expect(readTokenUpload.status).toBe(403);

    const readTokenPatch = await callJson(
      patchFileRoute as unknown as RouteHandler,
      "PATCH",
      `/api/v1/pets/${petId}/files/${photoFileId}`,
      readToken,
      { caption: "Nope" },
      { petId, fileId: photoFileId },
    );
    expect(readTokenPatch.status).toBe(403);

    const readTokenDelete = await callJson(
      deleteFileRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${petId}/files/${photoFileId}`,
      readToken,
      undefined,
      { petId, fileId: photoFileId },
    );
    expect(readTokenDelete.status).toBe(403);

    // Disallowed HTML and non-image photo uploads are rejected.
    const htmlUpload = await upload(
      petId,
      writeToken,
      { kind: "document" },
      new File([new Uint8Array(Buffer.from("<script>alert(1)</script>"))], "x.html", {
        type: "text/html",
      }),
    );
    expect(htmlUpload.status).toBe(400);
    expect(htmlUpload.json.error.issues.file).toBeTruthy();

    const photoPdf = await upload(
      petId,
      writeToken,
      { kind: "photo", isPrimary: "true" },
      new File([new Uint8Array(pdfBytes)], "x.pdf", { type: "application/pdf" }),
    );
    expect(photoPdf.status).toBe(400);
    expect(photoPdf.json.error.issues.file).toBeTruthy();

    // Cross-pet file URLs cannot read another pet's file.
    const otherPet = await callJson(
      createPetRoute as unknown as RouteHandler,
      "POST",
      "/api/v1/pets",
      writeToken,
      { name: "Other E2E Pet", species: "cat" },
    );
    expect(otherPet.status).toBe(201);
    otherPetId = otherPet.json.pet.id;
    createdPetIds.push(otherPetId);
    const otherPetGetFile = await callJson(
      getFileRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${otherPetId}/files/${documentFileId}`,
      readToken,
      undefined,
      { petId: otherPetId, fileId: documentFileId },
    );
    expect(otherPetGetFile.status).toBe(404);
    const otherPetContent = await contentRoute(
      new Request(`http://localhost/api/v1/pets/${otherPetId}/files/${documentFileId}/content`, {
        headers: { authorization: `Bearer ${readToken}` },
      }),
      { params: Promise.resolve({ petId: otherPetId, fileId: documentFileId }) },
    );
    expect(otherPetContent.status).toBe(404);

    // Writes to archived pets return 409; reads still work.
    const archivePet = await callJson(
      deletePetRoute as unknown as RouteHandler,
      "DELETE",
      `/api/v1/pets/${otherPetId}`,
      writeToken,
      undefined,
      { petId: otherPetId },
    );
    expect(archivePet.status).toBe(200);
    const uploadArchived = await upload(
      otherPetId,
      writeToken,
      { kind: "document" },
      new File([new Uint8Array(pdfBytes)], "archived.pdf", { type: "application/pdf" }),
    );
    expect(uploadArchived.status).toBe(409);
    expect(uploadArchived.json.error.message).toBe("This pet is archived. It's read-only.");

    // Archived pet handoff endpoints return 404.
    const archivedPreview = await callJson(
      previewRoute as unknown as RouteHandler,
      "GET",
      `/api/v1/pets/${otherPetId}/sitter-handoff`,
      readToken,
      undefined,
      { petId: otherPetId },
    );
    expect(archivedPreview.status).toBe(404);
    const archivedEmail = await callJson(
      emailRoute as unknown as RouteHandler,
      "POST",
      `/api/v1/pets/${otherPetId}/sitter-handoff/email`,
      writeToken,
      { to: "sitter@example.com" },
      { petId: otherPetId },
    );
    expect(archivedEmail.status).toBe(404);
  });

  it("records mutation audit rows with field-name-only diffs and no property scope", async () => {
    const events = await db
      .select()
      .from(auditEvents)
      .where(and(inArray(auditEvents.actorId, [owner.id, admin.id])));
    const petEvents = events.filter((event) =>
      [
        "pet",
        "pet_weight_entry",
        "pet_health_record",
        "pet_vaccination",
        "pet_insurance_policy",
        "pet_emergency_vet",
        "pet_handling_instructions",
        "pet_file",
      ].includes(event.entityType),
    );
    expect(petEvents.length).toBeGreaterThan(0);
    expect(petEvents.every((event) => event.propertyId === null)).toBe(true);
    expect(petEvents.some((event) => event.action === "pet.create")).toBe(true);
    for (const event of petEvents) {
      const diff = event.diff as { fields?: unknown };
      expect(Object.keys(diff)).toEqual(["fields"]);
      expect(Array.isArray(diff.fields)).toBe(true);
      expectNoSensitiveValues(JSON.stringify(diff), `audit ${event.action}`);
    }

    const handoffEmailEvents = petEvents.filter(
      (event) => event.action === "pet.sitter_handoff.email" && event.entityId === petId,
    );
    expect(handoffEmailEvents.length).toBeGreaterThan(0);
    for (const event of handoffEmailEvents) {
      expect(event.propertyId).toBeNull();
      expect(event.actorId).toBe(owner.id);
      expect(event.entityType).toBe("pet");
      expect(event.entityId).toBe(petId);
      expect(event.diff).toEqual({ fields: [] });
      const serialized = JSON.stringify(event.diff);
      expect(serialized).not.toContain("sitter@example.com");
      expect(serialized).not.toContain("Sitter@Example.com");
      expect(serialized).not.toContain(`Pet care instructions for ${SAFE.petName}`);
      expect(serialized).not.toContain("Hi Sam");
    }
  });
});
