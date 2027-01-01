import type {
  EmergencyVet,
  EmergencyVetListResponse,
  EmergencyVetWriteInput,
  HandlingInstructions,
  HandlingInstructionsResponse,
  HandlingInstructionsWriteInput,
  HealthRecord,
  HealthRecordListResponse,
  HealthRecordWriteInput,
  InsuranceListResponse,
  InsurancePolicy,
  InsuranceWriteInput,
  Pet,
  PetDetailResponse,
  PetFile,
  PetFileKind,
  PetFileListResponse,
  PetListResponse,
  PetSittingInstructionOverride,
  PetSittingInstructionOverrideResponse,
  PetSittingInstructionsResponse,
  PetSummary,
  PetWriteInput,
  SitterHandoff,
  SitterHandoffEmailInput,
  SitterHandoffEmailResponse,
  SitterHandoffResponse,
  SittingInstruction,
  SittingInstructionListResponse,
  SittingInstructionResponse,
  SittingInstructionWriteInput,
  Vaccination,
  VaccinationListResponse,
  VaccinationReminder,
  VaccinationWriteInput,
  WeightEntry,
  WeightListResponse,
  WeightWriteInput,
} from "./types";

export class PetsApiError extends Error {
  status: number;
  code: string | null;
  issues: Record<string, string[]>;

  constructor(
    status: number,
    message: string,
    code: string | null = null,
    issues: Record<string, string[]> = {},
  ) {
    super(message);
    this.name = "PetsApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

interface ErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    issues?: Record<string, string[]>;
    details?: Record<string, string[]>;
  };
}

function queryString(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body instanceof FormData || init?.body === undefined
          ? {}
          : { "Content-Type": "application/json" }),
        ...init?.headers,
      },
    });
  } catch {
    throw new PetsApiError(0, "We couldn't reach Hearth just now. Check your connection and try again.");
  }

  let body: unknown = null;
  try {
    const text = await response.text();
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  if (!response.ok) {
    const envelope = (body ?? {}) as ErrorEnvelope;
    const issues = envelope.error?.issues ?? envelope.error?.details ?? {};
    const message =
      envelope.error?.message ??
      (response.status === 404
        ? "We couldn't find that."
        : "That didn't work. Try again in a moment.");
    throw new PetsApiError(response.status, message, envelope.error?.code ?? null, issues);
  }

  return body as T;
}

function jsonRequest(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body) };
}

// --- Pets -------------------------------------------------------------------

export async function listPets(params: {
  q?: string;
  species?: string;
  includeArchived?: boolean;
  page?: number;
  limit?: number;
  sort?: string;
} = {}): Promise<PetListResponse> {
  const query = queryString({
    q: params.q,
    species: params.species,
    includeArchived: params.includeArchived ? "true" : undefined,
    page: params.page,
    limit: params.limit,
    sort: params.sort,
  });
  return requestJson<PetListResponse>(`/api/v1/pets${query}`);
}

export async function createPet(input: PetWriteInput): Promise<Pet> {
  const body = await requestJson<PetDetailResponse>("/api/v1/pets", jsonRequest("POST", input));
  return body.pet;
}

export async function getPet(petId: string): Promise<Pet> {
  const body = await requestJson<PetDetailResponse>(`/api/v1/pets/${encodeURIComponent(petId)}`);
  return body.pet;
}

export async function updatePet(petId: string, input: Partial<PetWriteInput>): Promise<Pet> {
  const body = await requestJson<PetDetailResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}`,
    jsonRequest("PATCH", input),
  );
  return body.pet;
}

export async function archivePet(petId: string, purge = false): Promise<void> {
  const query = purge ? "?purge=true" : "";
  await requestJson<{ ok: true }>(`/api/v1/pets/${encodeURIComponent(petId)}${query}`, { method: "DELETE" });
}

export async function listPetReminders(withinDays?: number): Promise<VaccinationReminder[]> {
  const query = queryString({ withinDays });
  const body = await requestJson<{ reminders: VaccinationReminder[] }>(`/api/v1/pets/reminders${query}`);
  return body.reminders;
}

export async function listPetsWithSummaries(params?: Parameters<typeof listPets>[0]): Promise<PetSummary[]> {
  const body = await listPets(params);
  return body.pets;
}

// --- Weight log -------------------------------------------------------------

export async function listWeights(
  petId: string,
  params: { from?: string; to?: string; order?: "asc" | "desc"; page?: number; limit?: number } = {},
): Promise<WeightListResponse> {
  const query = queryString({
    from: params.from,
    to: params.to,
    order: params.order,
    page: params.page,
    limit: params.limit ?? 100,
  });
  return requestJson<WeightListResponse>(`/api/v1/pets/${encodeURIComponent(petId)}/weights${query}`);
}

export async function createWeight(petId: string, input: WeightWriteInput): Promise<WeightEntry> {
  const body = await requestJson<{ weight: WeightEntry }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/weights`,
    jsonRequest("POST", input),
  );
  return body.weight;
}

export async function updateWeight(
  petId: string,
  weightId: string,
  input: Partial<WeightWriteInput>,
): Promise<WeightEntry> {
  const body = await requestJson<{ weight: WeightEntry }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/weights/${encodeURIComponent(weightId)}`,
    jsonRequest("PATCH", input),
  );
  return body.weight;
}

export async function archiveWeight(petId: string, weightId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/weights/${encodeURIComponent(weightId)}`,
    { method: "DELETE" },
  );
}

// --- Health records ---------------------------------------------------------

export async function listHealthRecords(
  petId: string,
  params: {
    from?: string;
    to?: string;
    procedureType?: string;
    includeArchived?: boolean;
    page?: number;
    limit?: number;
  } = {},
): Promise<HealthRecordListResponse> {
  const query = queryString({
    from: params.from,
    to: params.to,
    procedureType: params.procedureType,
    includeArchived: params.includeArchived ? "true" : undefined,
    page: params.page,
    limit: params.limit ?? 100,
  });
  return requestJson<HealthRecordListResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}/health-records${query}`,
  );
}

export async function createHealthRecord(
  petId: string,
  input: HealthRecordWriteInput,
): Promise<HealthRecord> {
  const body = await requestJson<{ healthRecord: HealthRecord }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/health-records`,
    jsonRequest("POST", input),
  );
  return body.healthRecord;
}

export async function updateHealthRecord(
  petId: string,
  recordId: string,
  input: Partial<HealthRecordWriteInput>,
): Promise<HealthRecord> {
  const body = await requestJson<{ healthRecord: HealthRecord }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/health-records/${encodeURIComponent(recordId)}`,
    jsonRequest("PATCH", input),
  );
  return body.healthRecord;
}

export async function archiveHealthRecord(petId: string, recordId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/health-records/${encodeURIComponent(recordId)}`,
    { method: "DELETE" },
  );
}

// --- Vaccinations -----------------------------------------------------------

export async function listVaccinations(
  petId: string,
  params: {
    status?: "all" | "upcoming" | "overdue";
    withinDays?: number;
    includeArchived?: boolean;
    page?: number;
    limit?: number;
  } = {},
): Promise<VaccinationListResponse> {
  const query = queryString({
    status: params.status,
    withinDays: params.withinDays,
    includeArchived: params.includeArchived ? "true" : undefined,
    page: params.page,
    limit: params.limit ?? 100,
  });
  return requestJson<VaccinationListResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}/vaccinations${query}`,
  );
}

export async function createVaccination(petId: string, input: VaccinationWriteInput): Promise<Vaccination> {
  const body = await requestJson<{ vaccination: Vaccination }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/vaccinations`,
    jsonRequest("POST", input),
  );
  return body.vaccination;
}

export async function updateVaccination(
  petId: string,
  vaccinationId: string,
  input: Partial<VaccinationWriteInput>,
): Promise<Vaccination> {
  const body = await requestJson<{ vaccination: Vaccination }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/vaccinations/${encodeURIComponent(vaccinationId)}`,
    jsonRequest("PATCH", input),
  );
  return body.vaccination;
}

export async function archiveVaccination(petId: string, vaccinationId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/vaccinations/${encodeURIComponent(vaccinationId)}`,
    { method: "DELETE" },
  );
}

// --- Insurance --------------------------------------------------------------

export async function listInsurance(
  petId: string,
  params: { includeArchived?: boolean; page?: number; limit?: number } = {},
): Promise<InsuranceListResponse> {
  const query = queryString({
    includeArchived: params.includeArchived ? "true" : undefined,
    page: params.page,
    limit: params.limit ?? 100,
  });
  return requestJson<InsuranceListResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}/insurance${query}`,
  );
}

export async function createInsurance(
  petId: string,
  input: InsuranceWriteInput,
): Promise<InsurancePolicy> {
  const body = await requestJson<{ insurancePolicy: InsurancePolicy }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/insurance`,
    jsonRequest("POST", input),
  );
  return body.insurancePolicy;
}

export async function updateInsurance(
  petId: string,
  policyId: string,
  input: Partial<InsuranceWriteInput>,
): Promise<InsurancePolicy> {
  const body = await requestJson<{ insurancePolicy: InsurancePolicy }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/insurance/${encodeURIComponent(policyId)}`,
    jsonRequest("PATCH", input),
  );
  return body.insurancePolicy;
}

export async function archiveInsurance(petId: string, policyId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/insurance/${encodeURIComponent(policyId)}`,
    { method: "DELETE" },
  );
}

// --- Emergency vets ---------------------------------------------------------

export async function listEmergencyVets(
  petId: string,
  params: { includeArchived?: boolean; page?: number; limit?: number } = {},
): Promise<EmergencyVetListResponse> {
  const query = queryString({
    includeArchived: params.includeArchived ? "true" : undefined,
    page: params.page,
    limit: params.limit ?? 100,
  });
  return requestJson<EmergencyVetListResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}/emergency-vets${query}`,
  );
}

export async function createEmergencyVet(
  petId: string,
  input: EmergencyVetWriteInput,
): Promise<EmergencyVet> {
  const body = await requestJson<{ emergencyVet: EmergencyVet }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/emergency-vets`,
    jsonRequest("POST", input),
  );
  return body.emergencyVet;
}

export async function updateEmergencyVet(
  petId: string,
  vetId: string,
  input: Partial<EmergencyVetWriteInput>,
): Promise<EmergencyVet> {
  const body = await requestJson<{ emergencyVet: EmergencyVet }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/emergency-vets/${encodeURIComponent(vetId)}`,
    jsonRequest("PATCH", input),
  );
  return body.emergencyVet;
}

export async function archiveEmergencyVet(petId: string, vetId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/emergency-vets/${encodeURIComponent(vetId)}`,
    { method: "DELETE" },
  );
}

// --- Handling instructions --------------------------------------------------

export async function getHandlingInstructions(
  petId: string,
): Promise<HandlingInstructions | null> {
  const body = await requestJson<HandlingInstructionsResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}/handling-instructions`,
  );
  return body.handlingInstructions;
}

export async function putHandlingInstructions(
  petId: string,
  input: HandlingInstructionsWriteInput,
): Promise<HandlingInstructions> {
  const body = await requestJson<{ handlingInstructions: HandlingInstructions }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/handling-instructions`,
    jsonRequest("PUT", input),
  );
  return body.handlingInstructions;
}

export async function archiveHandlingInstructions(petId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/handling-instructions`,
    { method: "DELETE" },
  );
}

// --- Sitter handoff ---------------------------------------------------------

export async function getSitterHandoff(petId: string): Promise<SitterHandoff> {
  const body = await requestJson<SitterHandoffResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}/sitter-handoff`,
  );
  return body.handoff;
}

// --- Global sitting instructions -------------------------------------------

export async function listSittingInstructions(
  params: {
    kind?: SittingInstruction["kind"];
    scope?: SittingInstruction["scope"];
    petId?: string;
    includeArchived?: boolean;
    page?: number;
    limit?: number;
  } = {},
): Promise<SittingInstructionListResponse> {
  const query = queryString({
    kind: params.kind,
    scope: params.scope,
    petId: params.petId,
    includeArchived: params.includeArchived ? "true" : undefined,
    page: params.page,
    limit: params.limit ?? 100,
  });
  return requestJson<SittingInstructionListResponse>(`/api/v1/sitting-instructions${query}`);
}

export async function createSittingInstruction(
  input: SittingInstructionWriteInput,
): Promise<SittingInstruction> {
  const body = await requestJson<SittingInstructionResponse>(
    "/api/v1/sitting-instructions",
    jsonRequest("POST", input),
  );
  return body.sittingInstruction;
}

export async function updateSittingInstruction(
  instructionId: string,
  input: Partial<SittingInstructionWriteInput>,
): Promise<SittingInstruction> {
  const body = await requestJson<SittingInstructionResponse>(
    `/api/v1/sitting-instructions/${encodeURIComponent(instructionId)}`,
    jsonRequest("PATCH", input),
  );
  return body.sittingInstruction;
}

export async function archiveSittingInstruction(instructionId: string, purge = false): Promise<void> {
  const query = purge ? "?purge=true" : "";
  await requestJson<{ ok: true }>(
    `/api/v1/sitting-instructions/${encodeURIComponent(instructionId)}${query}`,
    { method: "DELETE" },
  );
}

export async function getPetSittingInstructions(
  petId: string,
  kind?: SittingInstruction["kind"],
): Promise<PetSittingInstructionsResponse> {
  const query = queryString({ kind });
  return requestJson<PetSittingInstructionsResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}/sitting-instructions${query}`,
  );
}

export async function getPetSittingInstructionOverride(
  petId: string,
): Promise<PetSittingInstructionOverride | null> {
  const body = await requestJson<PetSittingInstructionOverrideResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}/sitting-instruction-override`,
  );
  return body.override;
}

export async function putPetSittingInstructionOverride(
  petId: string,
  content: string,
): Promise<PetSittingInstructionOverride> {
  const body = await requestJson<{ override: PetSittingInstructionOverride }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/sitting-instruction-override`,
    jsonRequest("PUT", { content }),
  );
  return body.override;
}

export async function archivePetSittingInstructionOverride(
  petId: string,
  purge = false,
): Promise<void> {
  const query = purge ? "?purge=true" : "";
  await requestJson<{ ok: true }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/sitting-instruction-override${query}`,
    { method: "DELETE" },
  );
}

export function sitterHandoffExportUrl(petId: string, format: "html" | "txt"): string {
  return `/api/v1/pets/${encodeURIComponent(petId)}/sitter-handoff/export?format=${format}`;
}

function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const match = /filename="([^"]+)"/i.exec(header) ?? /filename=([^;]+)/i.exec(header);
  const value = match?.[1]?.trim();
  return value ? value : null;
}

/**
 * Downloads the household sitting instructions PDF. Uses fetch so demo-mode
 * and real API responses share one code path and errors keep their message.
 */
export async function fetchSittingInstructionsPdf(): Promise<{ blob: Blob; filename: string }> {
  let response: Response;
  try {
    response = await fetch("/api/v1/sitting-instructions/export", {
      credentials: "same-origin",
      headers: { Accept: "application/pdf" },
    });
  } catch {
    throw new PetsApiError(0, "We couldn't reach Hearth just now. Check your connection and try again.");
  }

  if (!response.ok) {
    let body: unknown = null;
    try {
      const text = await response.text();
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    const envelope = (body ?? {}) as ErrorEnvelope;
    throw new PetsApiError(
      response.status,
      envelope.error?.message ?? "We couldn't prepare the PDF just now. Try again in a moment.",
      envelope.error?.code ?? null,
    );
  }

  return {
    blob: await response.blob(),
    filename: filenameFromDisposition(response.headers.get("content-disposition")) ?? "sitting-instructions.pdf",
  };
}

export async function emailSitterHandoff(
  petId: string,
  input: SitterHandoffEmailInput,
): Promise<SitterHandoffEmailResponse> {
  return requestJson<SitterHandoffEmailResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}/sitter-handoff/email`,
    jsonRequest("POST", input),
  );
}

// --- Files ------------------------------------------------------------------

export async function listFiles(
  petId: string,
  params: { healthRecordId?: string; kind?: PetFileKind; page?: number; limit?: number } = {},
): Promise<PetFileListResponse> {
  const query = queryString({
    healthRecordId: params.healthRecordId,
    kind: params.kind,
    page: params.page,
    limit: params.limit ?? 200,
  });
  return requestJson<PetFileListResponse>(
    `/api/v1/pets/${encodeURIComponent(petId)}/files${query}`,
  );
}

export async function uploadFile(
  petId: string,
  input: {
    file: File;
    kind: PetFileKind;
    healthRecordId?: string | null;
    caption?: string | null;
    isPrimary?: boolean;
  },
): Promise<PetFile> {
  const form = new FormData();
  form.set("file", input.file);
  form.set("kind", input.kind);
  if (input.healthRecordId) form.set("healthRecordId", input.healthRecordId);
  if (input.caption) form.set("caption", input.caption);
  if (input.isPrimary) form.set("isPrimary", "true");
  const body = await requestJson<{ file: PetFile }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/files`,
    { method: "POST", body: form },
  );
  return body.file;
}

export async function updateFile(
  petId: string,
  fileId: string,
  input: { caption?: string | null; isPrimary?: boolean },
): Promise<PetFile> {
  const body = await requestJson<{ file: PetFile }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/files/${encodeURIComponent(fileId)}`,
    jsonRequest("PATCH", input),
  );
  return body.file;
}

export async function deleteFile(petId: string, fileId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    `/api/v1/pets/${encodeURIComponent(petId)}/files/${encodeURIComponent(fileId)}`,
    { method: "DELETE" },
  );
}

export function describePetsError(error: unknown): string {
  if (error instanceof PetsApiError) {
    const firstIssue = Object.values(error.issues).flat().find(Boolean);
    if (firstIssue && firstIssue !== error.message) return `${error.message} ${firstIssue}`;
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "That didn't work. Try again in a moment.";
}

export function issueFor(error: unknown, field: string): string | undefined {
  if (!(error instanceof PetsApiError)) return undefined;
  return error.issues[field]?.[0] ?? error.issues[field.split(".")[0]]?.[0];
}
