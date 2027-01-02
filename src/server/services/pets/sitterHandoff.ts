import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { petEmergencyVets, petHandlingInstructions } from "@/server/db/schema/pets";
import type { Actor } from "@/server/auth/types";
import { NotFoundError } from "@/server/http/errors";
import {
  buildSitterHandoff,
  renderSitterHandoffHtml,
  renderSitterHandoffText,
  sanitizeHeaderValue,
  sitterHandoffFileName,
  type SitterHandoff,
} from "@/lib/pets/sitterHandoff";
import { sendMail } from "@/server/mail";
import { requirePetAccess } from "./authorization";
import { getPetRow, writePetAudit } from "./common";

export type SitterHandoffFormat = "html" | "txt";

async function loadActiveHandling(petId: string) {
  const rows = await db
    .select()
    .from(petHandlingInstructions)
    .where(
      and(
        eq(petHandlingInstructions.petId, petId),
        isNull(petHandlingInstructions.archivedAt),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function loadPrimaryEmergencyVet(petId: string) {
  const rows = await db
    .select()
    .from(petEmergencyVets)
    .where(
      and(
        eq(petEmergencyVets.petId, petId),
        eq(petEmergencyVets.isPrimary, true),
        isNull(petEmergencyVets.archivedAt),
      ),
    )
    .orderBy(asc(petEmergencyVets.createdAt), asc(petEmergencyVets.id))
    .limit(1);
  return rows[0] ?? null;
}

async function buildForPet(
  actor: Actor | null,
  petId: string,
  mode: "read" | "write",
): Promise<SitterHandoff> {
  requirePetAccess(actor, mode, "pet_handling");
  const pet = await getPetRow(petId);
  if (pet.archivedAt) {
    throw new NotFoundError("We couldn't find that pet.");
  }

  const handling = await loadActiveHandling(petId);
  const vet = await loadPrimaryEmergencyVet(petId);

  return buildSitterHandoff({
    pet: {
      name: pet.name,
      species: pet.species,
      breed: pet.breed,
    },
    handlingInstructions: handling
      ? {
          careNotes: handling.careNotes,
          feedingInstructions: handling.feedingInstructions,
          medicationInstructions: handling.medicationInstructions,
          behaviorWarnings: handling.behaviorWarnings,
          sitterContactRules: handling.sitterContactRules,
          ownerContactName: handling.ownerContactName,
          ownerContactPhone: handling.ownerContactPhone,
          ownerContactEmail: handling.ownerContactEmail,
          backupContactName: handling.backupContactName,
          backupContactPhone: handling.backupContactPhone,
        }
      : null,
    emergencyVet: vet
      ? {
          clinicName: vet.clinicName,
          addressLine1: vet.addressLine1,
          addressLine2: vet.addressLine2,
          city: vet.city,
          region: vet.region,
          postalCode: vet.postalCode,
          country: vet.country,
          phone: vet.phone,
          hours: vet.hours,
          directions: vet.directions,
        }
      : null,
    generatedAt: new Date().toISOString(),
  });
}

export async function getSitterHandoff(
  actor: Actor | null,
  petId: string,
): Promise<SitterHandoff> {
  return buildForPet(actor, petId, "read");
}

export interface SitterHandoffExport {
  body: string;
  contentType: string;
  dispositionType: "inline" | "attachment";
  filename: string;
}

export async function exportSitterHandoff(
  actor: Actor | null,
  petId: string,
  format: SitterHandoffFormat,
): Promise<SitterHandoffExport> {
  const handoff = await buildForPet(actor, petId, "read");
  const filename = sitterHandoffFileName(handoff, format);

  if (format === "html") {
    return {
      body: renderSitterHandoffHtml(handoff),
      contentType: "text/html; charset=utf-8",
      dispositionType: "inline",
      filename,
    };
  }

  return {
    body: renderSitterHandoffText(handoff),
    contentType: "text/plain; charset=utf-8",
    dispositionType: "attachment",
    filename,
  };
}

export interface EmailSitterHandoffInput {
  to: string;
  subject?: string;
  message?: string;
}

export async function emailSitterHandoff(
  actor: Actor | null,
  petId: string,
  input: EmailSitterHandoffInput,
): Promise<{ ok: true; to: string }> {
  const checked = requirePetAccess(actor, "write", "pet_handling");
  const handoff = await buildForPet(checked, petId, "write");
  const html = renderSitterHandoffHtml(handoff);
  const handoffText = renderSitterHandoffText(handoff);

  const message = input.message?.replace(/\r\n/g, "\n").trim();
  const text = message ? `${message}\n\n${handoffText}` : handoffText;

  const defaultSubject = `Pet care instructions for ${sanitizeHeaderValue(handoff.pet.name)}`;
  const customSubject = input.subject ? sanitizeHeaderValue(input.subject) : "";
  const subject = (customSubject.length > 0 ? customSubject : defaultSubject).slice(0, 150);

  await sendMail({ to: input.to, subject, html, text });
  await writePetAudit(checked, {
    action: "pet.sitter_handoff.email",
    entityType: "pet",
    entityId: petId,
    fields: [],
  });
  return { ok: true, to: input.to };
}
