import type {
  DesignEntry,
  DesignEntryWriteInput,
  ProjectLinkWriteInput,
  ProjectOption,
  RoomDetail,
  RoomMediaCategory,
  RoomMediaView,
  RoomProjectLinkView,
  RoomSummary,
  RoomType,
  RoomWriteInput,
  SelectableRoomsResponse,
} from "./types";

export class RoomsApiError extends Error {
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
    this.name = "RoomsApiError";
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
    throw new RoomsApiError(
      0,
      "We couldn't reach Hearth just now. Check your connection and try again.",
    );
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
    throw new RoomsApiError(response.status, message, envelope.error?.code ?? null, issues);
  }

  return body as T;
}

function jsonRequest(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body) };
}

// --- Rooms -------------------------------------------------------------------

export interface RoomListParams {
  search?: string;
  roomType?: RoomType | "";
  includeArchived?: boolean;
}

/** A catalog card: room fields plus the first cover photo and item counts. */
export interface RoomCatalogCard extends RoomSummary {
  coverUrl: string | null;
  counts: {
    entries: number;
    inspiration: number;
    other: number;
    links: number;
  };
}

export async function listRooms(
  propertyId: string,
  params: RoomListParams = {},
): Promise<RoomSummary[]> {
  const query = queryString({
    search: params.search,
    roomType: params.roomType || undefined,
    includeArchived: params.includeArchived ? "true" : undefined,
  });
  const body = await requestJson<{ rooms: RoomSummary[] }>(
    `/api/v1/properties/${encodeURIComponent(propertyId)}/rooms${query}`,
  );
  return body.rooms ?? [];
}

/**
 * Loads catalog cards for a house. Room details supply the cover photo and
 * counts; a detail that fails to load degrades to a photo-less card instead of
 * hiding the room.
 */
export async function listRoomCards(
  propertyId: string,
  params: RoomListParams = {},
): Promise<RoomCatalogCard[]> {
  const rooms = await listRooms(propertyId, params);
  const details = await Promise.all(
    rooms.map(async (room) => {
      try {
        return await getRoom(room.id);
      } catch {
        return null;
      }
    }),
  );
  return rooms.map((room, index) => {
    const detail = details[index];
    const cover = detail?.inspirationPhotos[0] ?? detail?.otherPhotos[0] ?? null;
    return {
      ...room,
      coverUrl: cover ? (cover.thumbnailUrl ?? cover.contentUrl) : null,
      counts: {
        entries: detail?.designEntries.length ?? 0,
        inspiration: detail?.inspirationPhotos.length ?? 0,
        other: detail?.otherPhotos.length ?? 0,
        links: detail?.projectLinks.length ?? 0,
      },
    };
  });
}

export async function getRoom(roomId: string): Promise<RoomDetail> {
  const body = await requestJson<{ room: RoomDetail }>(
    `/api/v1/rooms/${encodeURIComponent(roomId)}`,
  );
  return body.room;
}

export async function createRoom(propertyId: string, input: RoomWriteInput): Promise<RoomSummary> {
  const body = await requestJson<{ room: RoomSummary }>(
    `/api/v1/properties/${encodeURIComponent(propertyId)}/rooms`,
    jsonRequest("POST", input),
  );
  return body.room;
}

export async function updateRoom(
  roomId: string,
  input: Partial<RoomWriteInput>,
): Promise<RoomSummary> {
  const body = await requestJson<{ room: RoomSummary }>(
    `/api/v1/rooms/${encodeURIComponent(roomId)}`,
    jsonRequest("PATCH", input),
  );
  return body.room;
}

export async function archiveRoom(roomId: string): Promise<void> {
  await requestJson<{ ok: true }>(`/api/v1/rooms/${encodeURIComponent(roomId)}`, {
    method: "DELETE",
  });
}

// --- Design entries ----------------------------------------------------------

export async function createDesignEntry(
  roomId: string,
  input: DesignEntryWriteInput,
): Promise<DesignEntry> {
  const body = await requestJson<{ designEntry: DesignEntry }>(
    `/api/v1/rooms/${encodeURIComponent(roomId)}/design-entries`,
    jsonRequest("POST", input),
  );
  return body.designEntry;
}

export async function updateDesignEntry(
  entryId: string,
  input: Partial<DesignEntryWriteInput>,
): Promise<DesignEntry> {
  const body = await requestJson<{ designEntry: DesignEntry }>(
    `/api/v1/design-entries/${encodeURIComponent(entryId)}`,
    jsonRequest("PATCH", input),
  );
  return body.designEntry;
}

export async function archiveDesignEntry(entryId: string): Promise<void> {
  await requestJson<{ ok: true }>(`/api/v1/design-entries/${encodeURIComponent(entryId)}`, {
    method: "DELETE",
  });
}

// --- Photos ------------------------------------------------------------------

export async function uploadRoomMedia(
  roomId: string,
  input: { file: File; category: RoomMediaCategory; caption?: string | null },
): Promise<RoomMediaView> {
  const form = new FormData();
  form.append("file", input.file);
  form.append("category", input.category);
  if (input.caption) form.append("caption", input.caption);
  const body = await requestJson<{ media: RoomMediaView }>(
    `/api/v1/rooms/${encodeURIComponent(roomId)}/media`,
    { method: "POST", body: form },
  );
  return body.media;
}

export async function updateRoomMedia(
  roomId: string,
  mediaId: string,
  input: { caption: string | null },
): Promise<RoomMediaView> {
  const body = await requestJson<{ media: RoomMediaView }>(
    `/api/v1/rooms/${encodeURIComponent(roomId)}/media/${encodeURIComponent(mediaId)}`,
    jsonRequest("PATCH", input),
  );
  return body.media;
}

export async function deleteRoomMedia(roomId: string, mediaId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    `/api/v1/rooms/${encodeURIComponent(roomId)}/media/${encodeURIComponent(mediaId)}`,
    { method: "DELETE" },
  );
}

// --- Project links -----------------------------------------------------------

export async function createRoomProjectLink(
  roomId: string,
  input: ProjectLinkWriteInput,
): Promise<RoomProjectLinkView> {
  const body = await requestJson<{ projectLink: RoomProjectLinkView }>(
    `/api/v1/rooms/${encodeURIComponent(roomId)}/projects`,
    jsonRequest("POST", input),
  );
  return body.projectLink;
}

export async function deleteRoomProjectLink(roomId: string, linkId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    `/api/v1/rooms/${encodeURIComponent(roomId)}/projects/${encodeURIComponent(linkId)}`,
    { method: "DELETE" },
  );
}

/** Internal-project picker source for a house. */
export async function listPropertyProjects(propertyId: string): Promise<ProjectOption[]> {
  const body = await requestJson<{ projects?: Array<{ id: string; name: string; status: string }> }>(
    `/api/v1/properties/${encodeURIComponent(propertyId)}/projects${queryString({})}`,
  );
  return (body.projects ?? []).map((project) => ({
    id: project.id,
    name: project.name,
    status: project.status,
  }));
}

/** Inventory room picker source: every active room in accessible houses. */
export async function listSelectableRooms(
  params: { propertyId?: string; search?: string } = {},
): Promise<SelectableRoomsResponse> {
  const query = queryString({ propertyId: params.propertyId, search: params.search });
  return requestJson<SelectableRoomsResponse>(`/api/v1/rooms/selectable${query}`);
}

export function describeRoomsError(error: unknown): string {
  if (error instanceof RoomsApiError) {
    const firstIssue = Object.values(error.issues).flat().find(Boolean);
    if (firstIssue && firstIssue !== error.message) return `${error.message} ${firstIssue}`;
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "That didn't work. Try again in a moment.";
}

export function issueFor(error: unknown, field: string): string | undefined {
  if (!(error instanceof RoomsApiError)) return undefined;
  return error.issues[field]?.[0] ?? error.issues[field.split(".")[0]]?.[0];
}
