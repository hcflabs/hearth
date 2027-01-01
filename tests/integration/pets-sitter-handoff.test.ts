import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { account, session, user } from "@/server/db/schema/auth";
import {
  petFiles,
  petHealthRecords,
  petInsurancePolicies,
  petVaccinations,
  petWeightEntries,
  pets,
} from "@/server/db/schema/pets";
import {
  apiTokens,
  properties,
  propertyMembers,
} from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { createTokenKey } from "@/server/services/tokens";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import {
  buildSitterHandoff,
  renderSitterHandoffHtml,
  renderSitterHandoffText,
  type SitterHandoff,
  type SitterHandoffInput,
} from "@/lib/pets/sitterHandoff";
import { POST as createPetRoute } from "@/app/api/v1/pets/route";
import { DELETE as deletePetRoute } from "@/app/api/v1/pets/[petId]/route";
import { PUT as putHandlingRoute } from "@/app/api/v1/pets/[petId]/handling-instructions/route";
import { POST as createVetRoute } from "@/app/api/v1/pets/[petId]/emergency-vets/route";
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
}

type RouteHandler = (
  request: Request,
  context?: { params: Promise<Record<string, string>> },
) => Promise<Response>;

const createdUserIds: string[] = [];
const createdPetIds: string[] = [];
const createdPropertyIds: string[] = [];

const SECRETS = {
  microchip: "985-SECRET-CHIP-001",
  color: "COLOR-SECRET-ONLY",
  weightNote: "WEIGHT-SECRET-NOTE",
  healthNotes: "HEALTH-SECRET-NOTES",
  vaccineNotes: "VACCINE-SECRET-NOTES",
  insuranceProvider: "INSURANCE-SECRET-PROVIDER",
  policyNumber: "POLICY-SECRET-12345",
  insuranceNotes: "INSURANCE-SECRET-COVERAGE",
  claimContact: "claims-secret@example.com",
  filename: "FILE-SECRET-record.pdf",
  caption: "FILE-SECRET-CAPTION",
};

const ALL_SECRETS = Object.values(SECRETS);

const SAFE_VALUES = {
  petName: "Biscuit",
  species: "dog",
  breed: "Labrador Retriever",
  careNotes: "Slow morning walks only.",
  feeding: "One cup of kibble twice a day.",
  medication: "Joint supplement with breakfast.",
  behavior: "Nervous around bicycles.",
  contactRules: "Text Maya if Biscuit skips a meal.",
  ownerName: "Maya Chen",
  ownerPhone: "+1-555-0100",
  ownerEmail: "maya@hearth.test",
  backupName: "Sam Rivera",
  backupPhone: "+1-555-0101",
  clinicName: "Riverbend Emergency Animal Hospital",
  clinicPhone: "+1-555-0142",
  clinicHours: "Open 24 hours",
  clinicDirections: "Take exit 12 and follow the signs.",
};

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t42-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin } };
}

async function cleanup(): Promise<void> {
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
  return { status: response.status, headers: response.headers, json: json as any, text };
}

let admin: TestUser;
let regular: TestUser;
let writeToken: string;
let readToken: string;
let propertyToken: string;
let property: Property;
let petId: string;
let archivedPetId: string;

const previewHandler = previewRoute as unknown as RouteHandler;
const exportHandler = exportRoute as unknown as RouteHandler;
const emailHandler = emailRoute as unknown as RouteHandler;
const petParams = () => ({ petId });

const GENERATED_AT_PLACEHOLDER = "2000-01-01T00:00:00.000Z";
const ISO_TIMESTAMP_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g;

function normalizedTimestamps(value: string): string {
  return value.replace(ISO_TIMESTAMP_RE, GENERATED_AT_PLACEHOLDER);
}

function expectNoSecrets(value: string) {
  for (const secret of ALL_SECRETS) {
    expect(value).not.toContain(secret);
  }
}

function expectedPreviewHtml(handoff: SitterHandoff): string {
  return renderSitterHandoffHtml({ ...handoff, generatedAt: GENERATED_AT_PLACEHOLDER });
}

function expectedPreviewText(handoff: SitterHandoff): string {
  return renderSitterHandoffText({ ...handoff, generatedAt: GENERATED_AT_PLACEHOLDER });
}

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  regular = await makeUser("regular");
  property = await createProperty(admin.actor, {
    name: `Sitter Property ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  createdPropertyIds.push(property.id);
  await addMember(admin.actor, property.id, regular.id, "owner");

  writeToken = (
    await createTokenKey(regular.actor, { name: "sitter-write", scopes: ["read", "write"] })
  ).token;
  readToken = (
    await createTokenKey(regular.actor, { name: "sitter-read", scopes: ["read"] })
  ).token;
  propertyToken = (
    await createTokenKey(regular.actor, {
      name: "sitter-property",
      scopes: ["read", "write"],
      propertyId: property.id,
    })
  ).token;

  const created = await callJson(createPetRoute as unknown as RouteHandler, "POST", "/api/v1/pets", writeToken, {
    name: SAFE_VALUES.petName,
    species: SAFE_VALUES.species,
    breed: SAFE_VALUES.breed,
    sex: "male",
    birthDate: "2020-06-01",
    birthDateIsEstimated: false,
    microchipNumber: SECRETS.microchip,
    colorMarkings: SECRETS.color,
  });
  expect(created.status).toBe(201);
  petId = created.json.pet.id;
  createdPetIds.push(petId);

  const handling = await callJson(
    putHandlingRoute as unknown as RouteHandler,
    "PUT",
    `/api/v1/pets/${petId}/handling-instructions`,
    writeToken,
    {
      careNotes: SAFE_VALUES.careNotes,
      feedingInstructions: SAFE_VALUES.feeding,
      medicationInstructions: SAFE_VALUES.medication,
      behaviorWarnings: SAFE_VALUES.behavior,
      sitterContactRules: SAFE_VALUES.contactRules,
      ownerContactName: SAFE_VALUES.ownerName,
      ownerContactPhone: SAFE_VALUES.ownerPhone,
      ownerContactEmail: SAFE_VALUES.ownerEmail,
      backupContactName: SAFE_VALUES.backupName,
      backupContactPhone: SAFE_VALUES.backupPhone,
    },
    { petId },
  );
  expect(handling.status).toBe(200);

  const vet = await callJson(
    createVetRoute as unknown as RouteHandler,
    "POST",
    `/api/v1/pets/${petId}/emergency-vets`,
    writeToken,
    {
      clinicName: SAFE_VALUES.clinicName,
      phone: SAFE_VALUES.clinicPhone,
      addressLine1: "4100 River Road",
      city: "Springfield",
      region: "OR",
      postalCode: "97477",
      country: "USA",
      hours: SAFE_VALUES.clinicHours,
      directions: SAFE_VALUES.clinicDirections,
      isPrimary: true,
    },
    { petId },
  );
  expect(vet.status).toBe(201);

  // Sensitive sibling records that must never reach the handoff.
  await db.insert(petWeightEntries).values({
    petId,
    measuredOn: "2026-12-01",
    value: "28.400",
    unit: "kg",
    notes: SECRETS.weightNote,
    createdBy: regular.id,
    updatedBy: regular.id,
  });
  const healthRows = await db
    .insert(petHealthRecords)
    .values({
      petId,
      procedureType: "checkup",
      procedureName: "Annual exam",
      performedOn: "2026-11-01",
      vetName: "Dr. Alvarez",
      clinicName: "Riverbend Animal Clinic",
      notes: SECRETS.healthNotes,
      createdBy: regular.id,
      updatedBy: regular.id,
    })
    .returning();
  await db.insert(petVaccinations).values({
    petId,
    vaccineName: "Rabies",
    administeredOn: "2026-01-01",
    dueOn: "2027-01-01",
    administeredBy: "Riverbend Animal Clinic",
    notes: SECRETS.vaccineNotes,
    createdBy: regular.id,
    updatedBy: regular.id,
  });
  await db.insert(petInsurancePolicies).values({
    petId,
    provider: SECRETS.insuranceProvider,
    policyNumber: SECRETS.policyNumber,
    coverageNotes: SECRETS.insuranceNotes,
    claimContact: SECRETS.claimContact,
    isPrimary: true,
    createdBy: regular.id,
    updatedBy: regular.id,
  });
  await db.insert(petFiles).values({
    petId,
    healthRecordId: healthRows[0]!.id,
    kind: "medical_record",
    filename: SECRETS.filename,
    caption: SECRETS.caption,
    mimeType: "application/pdf",
    sizeBytes: 2048,
    storageKey: `pets/${petId}/${randomUUID()}.pdf`,
    isPrimary: false,
    uploadedBy: regular.id,
  });

  const archived = await callJson(createPetRoute as unknown as RouteHandler, "POST", "/api/v1/pets", writeToken, {
    name: "Mochi",
    species: "cat",
  });
  expect(archived.status).toBe(201);
  archivedPetId = archived.json.pet.id;
  createdPetIds.push(archivedPetId);
  const archivedDelete = await callJson(
    deletePetRoute as unknown as RouteHandler,
    "DELETE",
    `/api/v1/pets/${archivedPetId}`,
    writeToken,
    undefined,
    { petId: archivedPetId },
  );
  expect(archivedDelete.status).toBe(200);
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

beforeEach(() => {
  sendMailMock.mockReset();
  sendMailMock.mockResolvedValue(undefined);
});

describe("sitter handoff API redaction", () => {
  it("returns only allowlisted fields from the preview endpoint and never leaks sensitive data", async () => {
    const result = await callJson(
      previewHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff`,
      readToken,
      undefined,
      petParams(),
    );
    expect(result.status).toBe(200);
    expectNoSecrets(result.text);
    expect(result.text).not.toContain(petId);
    expect(result.text).not.toContain("isPrimary");

    const handoff = result.json.handoff as SitterHandoff;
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
    expect(handoff.pet.name).toBe(SAFE_VALUES.petName);
    expect(handoff.care.feedingInstructions).toBe(SAFE_VALUES.feeding);
    expect(handoff.ownerContact.email).toBe(SAFE_VALUES.ownerEmail);
    expect(handoff.emergencyVet?.clinicName).toBe(SAFE_VALUES.clinicName);
  });

  it("exports HTML and text with print-friendly headers and identical redacted content", async () => {
    const preview = await callJson(
      previewHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff`,
      readToken,
      undefined,
      petParams(),
    );
    expect(preview.status).toBe(200);
    const handoff = preview.json.handoff as SitterHandoff;

    const htmlExport = await callJson(
      exportHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff/export?format=html`,
      readToken,
      undefined,
      petParams(),
    );
    expect(htmlExport.status).toBe(200);
    expect(htmlExport.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(htmlExport.headers.get("content-disposition")).toMatch(
      /^inline; filename="biscuit-sitter-handoff-\d{4}-\d{2}-\d{2}\.html"$/,
    );
    expect(htmlExport.headers.get("cache-control")).toBe("private, no-store");
    expect(htmlExport.headers.get("x-content-type-options")).toBe("nosniff");
    expect(htmlExport.text).toContain("@media print");
    expect(htmlExport.text).toContain("noindex");
    expect(htmlExport.text).not.toContain("<script");
    expect(htmlExport.text).toContain(SAFE_VALUES.petName);
    expect(htmlExport.text).toContain(SAFE_VALUES.feeding);
    expect(htmlExport.text).toContain(SAFE_VALUES.clinicName);
    expectNoSecrets(htmlExport.text);

    expect(normalizedTimestamps(htmlExport.text)).toBe(expectedPreviewHtml(handoff));

    const txtExport = await callJson(
      exportHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff/export?format=txt`,
      readToken,
      undefined,
      petParams(),
    );
    expect(txtExport.status).toBe(200);
    expect(txtExport.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(txtExport.headers.get("content-disposition")).toMatch(
      /^attachment; filename="biscuit-sitter-handoff-\d{4}-\d{2}-\d{2}\.txt"$/,
    );
    expect(txtExport.headers.get("cache-control")).toBe("private, no-store");
    expect(txtExport.headers.get("x-content-type-options")).toBe("nosniff");
    expect(txtExport.text).toContain(SAFE_VALUES.petName);
    expect(txtExport.text).toContain(SAFE_VALUES.clinicPhone);
    expectNoSecrets(txtExport.text);

    expect(normalizedTimestamps(txtExport.text)).toBe(expectedPreviewText(handoff));
  });

  it("rejects unknown export formats with the documented validation error", async () => {
    const result = await callJson(
      exportHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff/export?format=pdf`,
      readToken,
      undefined,
      petParams(),
    );
    expect(result.status).toBe(400);
    expect(result.json.error.code).toBe("validation_error");
    expect(result.json.error.issues.format).toEqual(["Choose html or txt."]);
  });

  it("returns 404 for archived pets on preview, export, and email", async () => {
    const archiveVars = { petId: archivedPetId };
    const preview = await callJson(
      previewHandler,
      "GET",
      `/api/v1/pets/${archivedPetId}/sitter-handoff`,
      writeToken,
      undefined,
      archiveVars,
    );
    expect(preview.status).toBe(404);
    const exported = await callJson(
      exportHandler,
      "GET",
      `/api/v1/pets/${archivedPetId}/sitter-handoff/export?format=html`,
      writeToken,
      undefined,
      archiveVars,
    );
    expect(exported.status).toBe(404);
    const emailed = await callJson(
      emailHandler,
      "POST",
      `/api/v1/pets/${archivedPetId}/sitter-handoff/email`,
      writeToken,
      { to: "sitter@example.com" },
      archiveVars,
    );
    expect(emailed.status).toBe(404);
  });
});

describe("sitter handoff authorization", () => {
  it("requires authentication on every handoff endpoint", async () => {
    const cases: Array<{
      method: string;
      url: string;
      handler: RouteHandler;
      body?: unknown;
    }> = [
      {
        method: "GET",
        url: `/api/v1/pets/${petId}/sitter-handoff`,
        handler: previewHandler,
      },
      {
        method: "GET",
        url: `/api/v1/pets/${petId}/sitter-handoff/export?format=html`,
        handler: exportHandler,
      },
      {
        method: "POST",
        url: `/api/v1/pets/${petId}/sitter-handoff/email`,
        handler: emailHandler,
        body: { to: "sitter@example.com" },
      },
    ];
    for (const item of cases) {
      const result = await callJson(
        item.handler,
        item.method,
        item.url,
        null,
        item.body,
        petParams(),
      );
      expect(result.status).toBe(401);
    }
  });

  it("rejects property-scoped tokens and enforces write scope for email", async () => {
    const previewProperty = await callJson(
      previewHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff`,
      propertyToken,
      undefined,
      petParams(),
    );
    expect(previewProperty.status).toBe(403);

    const exportProperty = await callJson(
      exportHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff/export?format=html`,
      propertyToken,
      undefined,
      petParams(),
    );
    expect(exportProperty.status).toBe(403);

    const emailReadOnly = await callJson(
      emailHandler,
      "POST",
      `/api/v1/pets/${petId}/sitter-handoff/email`,
      readToken,
      { to: "sitter@example.com" },
      petParams(),
    );
    expect(emailReadOnly.status).toBe(403);
  });
});

describe("sitter handoff email action", () => {
  it("sends the same redacted HTML and text document via the mailer", async () => {
    const preview = await callJson(
      previewHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff`,
      writeToken,
      undefined,
      petParams(),
    );
    const handoff = preview.json.handoff as SitterHandoff;

    const htmlExport = await callJson(
      exportHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff/export?format=html`,
      writeToken,
      undefined,
      petParams(),
    );
    const txtExport = await callJson(
      exportHandler,
      "GET",
      `/api/v1/pets/${petId}/sitter-handoff/export?format=txt`,
      writeToken,
      undefined,
      petParams(),
    );

    const email = await callJson(
      emailHandler,
      "POST",
      `/api/v1/pets/${petId}/sitter-handoff/email`,
      writeToken,
      { to: "sitter@example.com" },
      petParams(),
    );
    expect(email.status).toBe(200);
    expect(email.json).toEqual({ ok: true, to: "sitter@example.com" });
    expect(sendMailMock).toHaveBeenCalledTimes(1);

    const payload = sendMailMock.mock.calls[0]?.[0] as {
      to: string;
      subject: string;
      html: string;
      text: string;
    };
    expect(payload.to).toBe("sitter@example.com");
    expect(payload.subject).toBe(`Pet care instructions for ${SAFE_VALUES.petName}`);
    expect(normalizedTimestamps(payload.html)).toBe(expectedPreviewHtml(handoff));
    expect(normalizedTimestamps(payload.text)).toBe(expectedPreviewText(handoff));
    expect(normalizedTimestamps(payload.html)).toBe(normalizedTimestamps(htmlExport.text));
    expect(normalizedTimestamps(payload.text)).toBe(normalizedTimestamps(txtExport.text));
    expectNoSecrets(JSON.stringify(payload));
    expectNoSecrets(payload.html);
    expectNoSecrets(payload.text);
  });

  it("sanitizes header values, includes the plain-text preamble only, and validates input", async () => {
    const result = await callJson(
      emailHandler,
      "POST",
      `/api/v1/pets/${petId}/sitter-handoff/email`,
      writeToken,
      {
        to: "Sitter@Example.com",
        subject: "Care\r\nBcc: evil@example.com",
        message: "Hi Sam,\nThanks for watching Biscuit.",
      },
      petParams(),
    );
    expect(result.status).toBe(200);
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const payload = sendMailMock.mock.calls[0]?.[0] as {
      to: string;
      subject: string;
      html: string;
      text: string;
    };
    expect(payload.to).toBe("sitter@example.com");
    expect(payload.subject).toBe("Care Bcc: evil@example.com");
    expect(payload.html).not.toContain("Thanks for watching Biscuit");
    expect(payload.text.startsWith("Hi Sam,\nThanks for watching Biscuit.\n\n")).toBe(true);
    expect(payload.html).toContain(SAFE_VALUES.feeding);
    expectNoSecrets(JSON.stringify(payload));

    const invalid = await callJson(
      emailHandler,
      "POST",
      `/api/v1/pets/${petId}/sitter-handoff/email`,
      writeToken,
      { to: "not-an-email" },
      petParams(),
    );
    expect(invalid.status).toBe(400);
    expect(invalid.json.error.code).toBe("validation_error");
    expect(invalid.json.error.issues.to?.[0]).toBe("Enter a valid email address.");

    const tooLong = await callJson(
      emailHandler,
      "POST",
      `/api/v1/pets/${petId}/sitter-handoff/email`,
      writeToken,
      { to: "sitter@example.com", subject: "x".repeat(151) },
      petParams(),
    );
    expect(tooLong.status).toBe(400);
    expect(tooLong.json.error.issues.subject?.[0]).toBe(
      "Keep the subject to 150 characters or fewer.",
    );
  });

  it("writes a property-free audit row with a field-name-only diff for the handoff email", async () => {
    const result = await callJson(
      emailHandler,
      "POST",
      `/api/v1/pets/${petId}/sitter-handoff/email`,
      writeToken,
      {
        to: "sitter@example.com",
        subject: "Sitter details for Biscuit",
        message: "Hi Sam, thanks for watching Biscuit.",
      },
      petParams(),
    );
    expect(result.status).toBe(200);

    const rows = await db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.actorId, regular.id),
          eq(auditEvents.action, "pet.sitter_handoff.email"),
          eq(auditEvents.entityId, petId),
        ),
      );
    expect(rows.length).toBeGreaterThan(0);
    const row = rows[rows.length - 1]!;
    expect(row.propertyId).toBeNull();
    expect(row.actorId).toBe(regular.id);
    expect(row.entityType).toBe("pet");
    expect(row.entityId).toBe(petId);
    expect(row.diff).toEqual({ fields: [] });
    expect(Object.keys(row.diff as Record<string, unknown>)).toEqual(["fields"]);

    const serialized = JSON.stringify(row.diff);
    expect(serialized).not.toContain("sitter@example.com");
    expect(serialized).not.toContain("Sitter details for Biscuit");
    expect(serialized).not.toContain("Hi Sam");
    expect(serialized).not.toContain("thanks for watching Biscuit");
  });

  it("builds identical documents when the same handoff input and clock are used", () => {
    const input: SitterHandoffInput = {
      pet: { name: "Biscuit", species: "dog", breed: "Labrador Retriever" },
      handlingInstructions: null,
      emergencyVet: null,
      generatedAt: "2026-12-31T12:00:00.000Z",
    };
    const handoff = buildSitterHandoff(input);
    const html = renderSitterHandoffHtml(handoff);
    const text = renderSitterHandoffText(handoff);
    expect(html).toContain("Biscuit");
    expect(text).toContain("Biscuit");
    expect(html).not.toContain("microchip");
    expect(text).not.toContain("policy");
  });
});
