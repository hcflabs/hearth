import { isSitterSafeField } from "./sensitivity";

/**
 * Redacted sitter handoff: the only pet data that may leave the household via
 * the handoff flow. Every value is copied through `allowed`/`optionalAllowed`,
 * which enforce the shared sensitivity allowlist (`sitter-safe` only).
 */
export interface SitterHandoff {
  pet: {
    name: string;
    species: string;
    breed: string | null;
  };
  care: {
    careNotes: string | null;
    feedingInstructions: string | null;
    medicationInstructions: string | null;
    behaviorWarnings: string | null;
    sitterContactRules: string | null;
  };
  ownerContact: {
    name: string | null;
    phone: string | null;
    email: string | null;
    backupName: string | null;
    backupPhone: string | null;
  };
  emergencyVet: {
    clinicName: string;
    addressLine1: string | null;
    addressLine2: string | null;
    city: string | null;
    region: string | null;
    postalCode: string | null;
    country: string | null;
    phone: string;
    hours: string | null;
    directions: string | null;
  } | null;
  generatedAt: string;
}

export interface SitterHandoffInput {
  pet: {
    name: string;
    species: string;
    breed: string | null;
  };
  handlingInstructions: {
    careNotes: string | null;
    feedingInstructions: string | null;
    medicationInstructions: string | null;
    behaviorWarnings: string | null;
    sitterContactRules: string | null;
    ownerContactName: string | null;
    ownerContactPhone: string | null;
    ownerContactEmail: string | null;
    backupContactName: string | null;
    backupContactPhone: string | null;
  } | null;
  emergencyVet: {
    clinicName: string;
    addressLine1: string | null;
    addressLine2: string | null;
    city: string | null;
    region: string | null;
    postalCode: string | null;
    country: string | null;
    phone: string;
    hours: string | null;
    directions: string | null;
  } | null;
  generatedAt: string;
}

/**
 * Manifest keys the handoff builder is allowed to read. Every entry must be
 * tagged `sitter-safe` in the shared sensitivity registry; the unit test suite
 * asserts this list is a subset of the `sitter-safe` allowlist.
 */
export const SITTER_HANDOFF_SOURCE_KEYS = [
  "pet.name",
  "pet.species",
  "pet.breed",
  "handlingInstructions.careNotes",
  "handlingInstructions.feedingInstructions",
  "handlingInstructions.medicationInstructions",
  "handlingInstructions.behaviorWarnings",
  "handlingInstructions.sitterContactRules",
  "handlingInstructions.ownerContactName",
  "handlingInstructions.ownerContactPhone",
  "handlingInstructions.ownerContactEmail",
  "handlingInstructions.backupContactName",
  "handlingInstructions.backupContactPhone",
  "emergencyVet.clinicName",
  "emergencyVet.addressLine1",
  "emergencyVet.addressLine2",
  "emergencyVet.city",
  "emergencyVet.region",
  "emergencyVet.postalCode",
  "emergencyVet.country",
  "emergencyVet.phone",
  "emergencyVet.hours",
  "emergencyVet.directions",
  "handoff.generatedAt",
] as const;

function allowed<T>(key: string, value: T): T {
  if (!isSitterSafeField(key)) {
    throw new Error(`Sitter handoff field "${key}" is not tagged sitter-safe.`);
  }
  return value;
}

function optionalAllowed(key: string, value: string | null | undefined): string | null {
  return allowed(key, value ?? null);
}

export function buildSitterHandoff(input: SitterHandoffInput): SitterHandoff {
  const instructions = input.handlingInstructions;
  const vet = input.emergencyVet;

  return {
    pet: {
      name: allowed("pet.name", input.pet.name),
      species: allowed("pet.species", input.pet.species),
      breed: optionalAllowed("pet.breed", input.pet.breed),
    },
    care: {
      careNotes: optionalAllowed(
        "handlingInstructions.careNotes",
        instructions?.careNotes,
      ),
      feedingInstructions: optionalAllowed(
        "handlingInstructions.feedingInstructions",
        instructions?.feedingInstructions,
      ),
      medicationInstructions: optionalAllowed(
        "handlingInstructions.medicationInstructions",
        instructions?.medicationInstructions,
      ),
      behaviorWarnings: optionalAllowed(
        "handlingInstructions.behaviorWarnings",
        instructions?.behaviorWarnings,
      ),
      sitterContactRules: optionalAllowed(
        "handlingInstructions.sitterContactRules",
        instructions?.sitterContactRules,
      ),
    },
    ownerContact: {
      name: optionalAllowed(
        "handlingInstructions.ownerContactName",
        instructions?.ownerContactName,
      ),
      phone: optionalAllowed(
        "handlingInstructions.ownerContactPhone",
        instructions?.ownerContactPhone,
      ),
      email: optionalAllowed(
        "handlingInstructions.ownerContactEmail",
        instructions?.ownerContactEmail,
      ),
      backupName: optionalAllowed(
        "handlingInstructions.backupContactName",
        instructions?.backupContactName,
      ),
      backupPhone: optionalAllowed(
        "handlingInstructions.backupContactPhone",
        instructions?.backupContactPhone,
      ),
    },
    emergencyVet: vet
      ? {
          clinicName: allowed("emergencyVet.clinicName", vet.clinicName),
          addressLine1: optionalAllowed("emergencyVet.addressLine1", vet.addressLine1),
          addressLine2: optionalAllowed("emergencyVet.addressLine2", vet.addressLine2),
          city: optionalAllowed("emergencyVet.city", vet.city),
          region: optionalAllowed("emergencyVet.region", vet.region),
          postalCode: optionalAllowed("emergencyVet.postalCode", vet.postalCode),
          country: optionalAllowed("emergencyVet.country", vet.country),
          phone: allowed("emergencyVet.phone", vet.phone),
          hours: optionalAllowed("emergencyVet.hours", vet.hours),
          directions: optionalAllowed("emergencyVet.directions", vet.directions),
        }
      : null,
    generatedAt: allowed("handoff.generatedAt", input.generatedAt),
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function displayValue(value: string | null): string {
  if (value === null || value.trim().length === 0) return "Not provided";
  return value;
}

function textLine(label: string, value: string | null): string {
  return `${label}: ${displayValue(value)}`;
}

function htmlRow(label: string, value: string | null): string {
  const text = displayValue(value);
  const body =
    text === "Not provided"
      ? '<span class="muted">Not provided</span>'
      : escapeHtml(text);
  return `<div class="row"><dt>${escapeHtml(label)}</dt><dd>${body}</dd></div>`;
}

function htmlSection(title: string, rows: string[]): string {
  return `<section><h2>${escapeHtml(title)}</h2><dl>${rows.join("")}</dl></section>`;
}

export function renderSitterHandoffHtml(handoff: SitterHandoff): string {
  const vetRows = handoff.emergencyVet
    ? [
        htmlRow("Clinic", handoff.emergencyVet.clinicName),
        htmlRow("Address line 1", handoff.emergencyVet.addressLine1),
        htmlRow("Address line 2", handoff.emergencyVet.addressLine2),
        htmlRow("City", handoff.emergencyVet.city),
        htmlRow("Region", handoff.emergencyVet.region),
        htmlRow("Postal code", handoff.emergencyVet.postalCode),
        htmlRow("Country", handoff.emergencyVet.country),
        htmlRow("Phone", handoff.emergencyVet.phone),
        htmlRow("Hours", handoff.emergencyVet.hours),
        htmlRow("Directions", handoff.emergencyVet.directions),
      ]
    : [htmlRow("Emergency vet", null)];

  const title = `Pet care instructions for ${handoff.pet.name}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 18mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: #fffdf8; color: #2f241c; font-family: Georgia, "Times New Roman", serif; line-height: 1.55; }
  main { max-width: 720px; margin: 0 auto; }
  header { border-bottom: 2px solid #c9b49a; margin-bottom: 20px; padding-bottom: 12px; }
  h1 { margin: 0 0 4px; font-size: 24px; }
  header p { margin: 0; color: #6b5a48; font-size: 13px; }
  h2 { margin: 22px 0 8px; color: #6b4f3a; font-size: 15px; letter-spacing: 0.08em; text-transform: uppercase; }
  dl { display: grid; gap: 8px; margin: 0; }
  .row { padding: 8px 10px; border: 1px solid #e6dccd; border-radius: 8px; background: #fff; }
  dt { color: #7a6a5a; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; }
  dd { margin: 2px 0 0; font-size: 14px; white-space: pre-wrap; }
  .muted { color: #8a7a6a; font-style: italic; }
  footer { margin-top: 24px; color: #7a6a5a; font-size: 12px; }
  @media print {
    body { padding: 0; background: #fff; }
    main { max-width: none; }
    .row { break-inside: avoid; }
  }
</style>
</head>
<body>
<main>
<header>
<h1>${escapeHtml(title)}</h1>
<p>Generated ${escapeHtml(handoff.generatedAt)}. Share only with trusted care providers.</p>
</header>
${htmlSection("Pet", [
    htmlRow("Name", handoff.pet.name),
    htmlRow("Species", handoff.pet.species),
    htmlRow("Breed", handoff.pet.breed),
  ])}
${htmlSection("Care instructions", [
    htmlRow("Care notes", handoff.care.careNotes),
    htmlRow("Feeding instructions", handoff.care.feedingInstructions),
    htmlRow("Medication instructions", handoff.care.medicationInstructions),
    htmlRow("Behavior warnings", handoff.care.behaviorWarnings),
    htmlRow("Sitter contact rules", handoff.care.sitterContactRules),
  ])}
${htmlSection("Owner contact", [
    htmlRow("Name", handoff.ownerContact.name),
    htmlRow("Phone", handoff.ownerContact.phone),
    htmlRow("Email", handoff.ownerContact.email),
    htmlRow("Backup name", handoff.ownerContact.backupName),
    htmlRow("Backup phone", handoff.ownerContact.backupPhone),
  ])}
${htmlSection("Emergency vet", vetRows)}
<footer>Generated by Hearth pet care. No household medical or insurance details are included.</footer>
</main>
</body>
</html>
`;
}

export function renderSitterHandoffText(handoff: SitterHandoff): string {
  const lines: string[] = [
    `Pet care instructions for ${handoff.pet.name}`,
    "",
    "Pet",
    textLine("Name", handoff.pet.name),
    textLine("Species", handoff.pet.species),
    textLine("Breed", handoff.pet.breed),
    "",
    "Care instructions",
    textLine("Care notes", handoff.care.careNotes),
    textLine("Feeding instructions", handoff.care.feedingInstructions),
    textLine("Medication instructions", handoff.care.medicationInstructions),
    textLine("Behavior warnings", handoff.care.behaviorWarnings),
    textLine("Sitter contact rules", handoff.care.sitterContactRules),
    "",
    "Owner contact",
    textLine("Name", handoff.ownerContact.name),
    textLine("Phone", handoff.ownerContact.phone),
    textLine("Email", handoff.ownerContact.email),
    textLine("Backup name", handoff.ownerContact.backupName),
    textLine("Backup phone", handoff.ownerContact.backupPhone),
    "",
    "Emergency vet",
  ];

  if (handoff.emergencyVet) {
    const vet = handoff.emergencyVet;
    lines.push(
      textLine("Clinic", vet.clinicName),
      textLine("Address line 1", vet.addressLine1),
      textLine("Address line 2", vet.addressLine2),
      textLine("City", vet.city),
      textLine("Region", vet.region),
      textLine("Postal code", vet.postalCode),
      textLine("Country", vet.country),
      textLine("Phone", vet.phone),
      textLine("Hours", vet.hours),
      textLine("Directions", vet.directions),
    );
  } else {
    lines.push(textLine("Emergency vet", null));
  }

  lines.push("", `Generated ${handoff.generatedAt}.`);

  return `${lines.join("\n")}\n`;
}

/** Deterministic ASCII filename token derived only for download/mail headers. */
export function sitterHandoffSlug(petName: string): string {
  return (
    petName
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "pet"
  );
}

export function sitterHandoffFileName(
  handoff: Pick<SitterHandoff, "pet" | "generatedAt">,
  format: "html" | "txt",
): string {
  const date = handoff.generatedAt.slice(0, 10);
  return `${sitterHandoffSlug(handoff.pet.name)}-sitter-handoff-${date}.${format}`;
}

/** Strips CR/LF and collapses whitespace for safe header/subject values. */
export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}
