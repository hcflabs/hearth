import {
  DEMO_ADMIN,
  DEMO_DATASET_IDS,
  DEMO_ITEM_IDS,
  DEMO_METRIC_IDS,
  DEMO_PROPERTIES,
  DEMO_PROJECT_IDS,
  DEMO_SESSION_ID,
} from "@/demo/constants";
import { handlePetsApi } from "@/demo/pets";
import { handleRoomsApi } from "@/demo/rooms";

type Json = Record<string, unknown>;

const DEMO_SIDEBAR_KEY = "hearth-demo-sidebar-layout";
const DEMO_SIDEBAR_ORDER = [
  "overview",
  "inventory",
  "projects",
  "rooms",
  "pets",
  "sitting-instructions",
  "metrics",
  "datasets",
  "booklets",
];

function readDemoSidebar(): Json {
  try {
    const raw = sessionStorage.getItem(DEMO_SIDEBAR_KEY);
    if (!raw) return { version: 1, pinned: [], order: DEMO_SIDEBAR_ORDER, hidden: [] };
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed as Json;
  } catch {
    // Fall through to the default layout.
  }
  return { version: 1, pinned: [], order: DEMO_SIDEBAR_ORDER, hidden: [] };
}

function jsonResponse(body: unknown, status = 200, contentType = "application/json"): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": contentType, "x-request-id": "demo-request" },
  });
}

function basePath(): string {
  return process.env.NEXT_PUBLIC_BASE_PATH ?? "";
}

function stripBasePath(pathname: string): string {
  const base = basePath();
  if (!base) return pathname;
  if (pathname === base) return "/";
  if (pathname.startsWith(`${base}/`)) return pathname.slice(base.length);
  return pathname;
}

function slugForPropertyId(propertyId: string): string {
  return DEMO_PROPERTIES.find((property) => property.id === propertyId)?.slug ?? DEMO_PROPERTIES[0].slug;
}

function idForProperty(propertyId: string, map: Record<string, string[]>, index = 0): string {
  const slug = slugForPropertyId(propertyId);
  return (map[slug] ?? map[DEMO_PROPERTIES[0].slug])?.[index] ?? "";
}

function demoUser() {
  const now = new Date().toISOString();
  return {
    id: DEMO_ADMIN.id,
    name: DEMO_ADMIN.name,
    email: DEMO_ADMIN.email,
    emailVerified: true,
    role: "admin",
    createdAt: now,
    updatedAt: now,
  };
}

function demoSession() {
  const now = new Date().toISOString();
  return {
    id: DEMO_SESSION_ID,
    userId: DEMO_ADMIN.id,
    token: "demo-session-token",
    expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
    ipAddress: "203.0.113.10",
    userAgent: "Hearth demo browser",
    createdAt: now,
    updatedAt: now,
  };
}

function labelQrDataUrl(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" fill="#fbf7f0"/><g fill="#3f2d23"><rect x="14" y="14" width="28" height="28"/><rect x="78" y="14" width="28" height="28"/><rect x="14" y="78" width="28" height="28"/><rect x="22" y="22" width="12" height="12" fill="#fbf7f0"/><rect x="86" y="22" width="12" height="12" fill="#fbf7f0"/><rect x="22" y="86" width="12" height="12" fill="#fbf7f0"/><rect x="52" y="16" width="8" height="8"/><rect x="52" y="32" width="8" height="8"/><rect x="66" y="46" width="8" height="8"/><rect x="48" y="58" width="8" height="8"/><rect x="64" y="66" width="8" height="8"/><rect x="82" y="58" width="8" height="8"/><rect x="92" y="72" width="8" height="8"/><rect x="52" y="86" width="8" height="8"/><rect x="68" y="96" width="8" height="8"/></g></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function demoExport(path: string, search: string): Response {
  const isCsv = path.includes("/csv/") || search.includes("format=csv");
  if (isCsv) {
    const moduleName = path.split("/csv/")[1]?.split("/")[0] ?? "export";
    return jsonResponse(
      `id,name,quantity,note\nwc-demo-1,Cordless hammer drill,1,Demo ${moduleName} row\nwc-demo-2,Cast iron skillet,1,Demo ${moduleName} row\n`,
      200,
      "text/csv; charset=utf-8",
    );
  }
  return jsonResponse(
    {
      schemaVersion: 1,
      demo: true,
      propertyId: path.split("/api/v1/export/")[1]?.split("/")[0] ?? DEMO_PROPERTIES[0].id,
      note: "Sample backup from the Hearth static demo.",
      exportedAt: new Date().toISOString(),
    },
    200,
    "application/json",
  );
}

async function routeApi(method: string, path: string, search: string, body: Json): Promise<Response> {
  // Better Auth client endpoints.
  if (path === "/api/auth/get-session") {
    return jsonResponse({ user: demoUser(), session: demoSession() });
  }
  if (path.startsWith("/api/auth/")) {
    if (path === "/api/auth/sign-out") return jsonResponse({ success: true });
    if (path === "/api/auth/list-sessions") return jsonResponse([demoSession()]);
    if (path === "/api/auth/change-password") return jsonResponse({ status: true });
    // sign-in/sign-up and social redirects return a usable session envelope.
    return jsonResponse({ token: "demo-session-token", user: demoUser(), session: demoSession(), status: true });
  }

  // Pets (household-level, no property scope).
  const petsResponse = handlePetsApi(method, path, search, body);
  if (petsResponse) return petsResponse;

  // Room design catalog and its project-link picker source.
  const roomsResponse = handleRoomsApi(method, path, search, body);
  if (roomsResponse) return roomsResponse;

  // Exports (also intercepted for anchor clicks by installDemoRuntime).
  if (path.startsWith("/api/v1/export/")) {
    return demoExport(path, search);
  }
  if (/\/api\/v1\/properties\/[^/]+\/reports\/insurance$/.test(path)) {
    return demoExport(path, search);
  }

  // Account and profile.
  if (path === "/api/v1/account/profile") {
    return jsonResponse({ profile: { ...demoUser(), name: typeof body.name === "string" ? body.name : DEMO_ADMIN.name } });
  }
  // Sidebar layout. The static demo keeps it in sessionStorage so changes
  // last until reload.
  if (path === "/api/v1/account/sidebar") {
    const stored = readDemoSidebar();
    if (method === "DELETE") {
      sessionStorage.removeItem(DEMO_SIDEBAR_KEY);
      return jsonResponse({ layout: { version: 1, pinned: [], order: DEMO_SIDEBAR_ORDER, hidden: [] } });
    }
    if (method === "PUT") {
      sessionStorage.setItem(DEMO_SIDEBAR_KEY, JSON.stringify(body));
      return jsonResponse({ layout: body });
    }
    return jsonResponse({ layout: stored });
  }
  if (path.startsWith("/api/v1/account/sessions")) {
    return jsonResponse({ sessions: [demoSession()] });
  }

  // Attachments.
  if (path === "/api/v1/attachments") {
    if (method === "GET") return jsonResponse({ attachments: [] });
    return jsonResponse({ attachment: { id: "84000000-0000-4000-8000-000000000001" }, attachments: [] });
  }
  if (path.startsWith("/api/v1/attachments/")) {
    return jsonResponse({ attachment: { id: path.split("/")[4] } });
  }

  // Imports.
  if (path.startsWith("/api/v1/import/")) {
    if (typeof body.previewToken === "string") {
      return jsonResponse({ data: { inserted: 1, updated: 0, skipped: 0 } });
    }
    return jsonResponse({
      data: {
        counts: { total: 1, valid: 1, invalid: 0 },
        errors: [],
        preview: [{ row: 1, valid: true }],
        previewToken: "demo-preview-token",
      },
    });
  }

  // Item label.
  if (/\/api\/v1\/items\/[^/]+\/label$/.test(path)) {
    const itemId = path.split("/")[4] ?? "";
    const slug = DEMO_PROPERTIES.find((p) => (DEMO_ITEM_IDS[p.slug] ?? []).includes(itemId))?.slug ?? DEMO_PROPERTIES[0].slug;
    return jsonResponse({
      label: {
        itemId,
        assetTag: "WC-0001",
        url: `${window.location.origin}${basePath()}/p/${slug}/inventory/items/${itemId}/`,
        qrDataUrl: labelQrDataUrl(),
      },
    });
  }

  // API tokens.
  if (path === "/api/v1/tokens" && method === "POST") {
    return jsonResponse({ token: "hrth_demo_7f3c9a2e1b4d6f8a0c2e4b6d8f0a2c4e", name: body.name ?? "Demo key" });
  }
  if (path.startsWith("/api/v1/tokens")) {
    return jsonResponse({ ok: true });
  }

  // Invitations.
  if (/\/api\/v1\/properties\/[^/]+\/invitations$/.test(path) && method === "POST") {
    return jsonResponse({
      invitation: {
        id: "83000000-0000-4000-8000-000000000001",
        email: body.email ?? "guest@hearth.demo",
        role: body.role ?? "editor",
        status: "pending",
        expiresAt: new Date(Date.now() + 5 * 86400000).toISOString(),
        createdAt: new Date().toISOString(),
      },
      token: "demo-invite-token",
      url: `${basePath()}/invite/demo-invite-token/`,
    });
  }
  if (path.startsWith("/api/v1/invitations/")) {
    return jsonResponse({ invitation: { id: "83000000-0000-4000-8000-000000000001", status: "accepted" }, ok: true });
  }

  // Properties.
  if (path === "/api/v1/properties" && method === "POST") {
    return jsonResponse({ property: { id: DEMO_PROPERTIES[0].id, slug: DEMO_PROPERTIES[0].slug } });
  }
  if (/\/api\/v1\/properties\/[^/]+$/.test(path) && (method === "PATCH" || method === "PUT")) {
    return jsonResponse({ property: { id: path.split("/")[4], ...body } });
  }

  // Inventory items and their nested resources.
  if (/\/api\/v1\/properties\/[^/]+\/items$/.test(path) && method === "POST") {
    const propertyId = path.split("/")[4] ?? "";
    return jsonResponse({ item: { id: idForProperty(propertyId, DEMO_ITEM_IDS, 0) } });
  }
  if (/\/api\/v1\/properties\/[^/]+\/items\/bulk$/.test(path)) {
    return jsonResponse({ updated: 1, archived: 0, ok: true });
  }
  if (path.startsWith("/api/v1/items/")) {
    const itemId = path.split("/")[4] ?? "";
    return jsonResponse({ item: { id: itemId }, ok: true });
  }

  // Projects, tasks, expenses.
  if (/\/api\/v1\/properties\/[^/]+\/projects$/.test(path) && method === "POST") {
    const propertyId = path.split("/")[4] ?? "";
    return jsonResponse({ project: { id: idForProperty(propertyId, DEMO_PROJECT_IDS, 0) } });
  }
  if (/\/api\/v1\/projects\/[^/]+\/tasks$/.test(path) && method === "POST") {
    return jsonResponse({ task: { id: "51000000-0000-4000-8000-000000000002" } });
  }
  if (path.startsWith("/api/v1/tasks/")) {
    return jsonResponse({ task: { id: path.split("/")[4] }, ok: true });
  }
  if (/\/api\/v1\/projects\/[^/]+\/expenses$/.test(path) && method === "POST") {
    return jsonResponse({ expense: { id: "52000000-0000-4000-8000-000000000001" } });
  }
  if (path.startsWith("/api/v1/projects/")) {
    return jsonResponse({ project: { id: path.split("/")[4] }, ok: true });
  }

  // Metrics and readings.
  if (/\/api\/v1\/properties\/[^/]+\/metrics$/.test(path) && method === "POST") {
    const propertyId = path.split("/")[4] ?? "";
    return jsonResponse({ metric: { id: idForProperty(propertyId, DEMO_METRIC_IDS, 0) } });
  }
  if (/\/api\/v1\/metrics\/[^/]+\/readings$/.test(path) && method === "POST") {
    return jsonResponse({ reading: { id: "61000000-0000-4000-8000-000000000001" } });
  }
  if (path.startsWith("/api/v1/metrics/")) {
    return jsonResponse({ metric: { id: path.split("/")[4] }, ok: true });
  }

  // Datasets, columns and rows.
  if (/\/api\/v1\/properties\/[^/]+\/datasets$/.test(path) && method === "POST") {
    const propertyId = path.split("/")[4] ?? "";
    return jsonResponse({ dataset: { id: idForProperty(propertyId, DEMO_DATASET_IDS, 0) } });
  }
  if (path.startsWith("/api/v1/datasets/")) {
    if (/\/rows$/.test(path)) {
      return jsonResponse({ row: { id: "71000000-0000-4000-8000-000000000001" } });
    }
    return jsonResponse({ dataset: { id: path.split("/")[4] }, ok: true });
  }

  // Admin users and everything else: accept and report success.
  if (path.startsWith("/api/v1/admin/users")) {
    return jsonResponse({ user: { id: path.split("/")[5] ?? DEMO_ADMIN.id, role: body.role ?? "user" }, ok: true });
  }

  return jsonResponse({ ok: true, status: true });
}

async function readRequestBody(input: RequestInfo | URL, init?: RequestInit): Promise<Json> {
  const raw = init?.body;
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as Json) : {};
    } catch {
      return {};
    }
  }
  if (raw instanceof FormData) {
    const result: Json = {};
    const file = raw.get("file");
    if (file instanceof File) {
      result.file = { name: file.name, type: file.type, size: file.size };
    }
    for (const key of ["kind", "healthRecordId", "caption", "isPrimary", "category"]) {
      const value = raw.get(key);
      if (typeof value === "string") result[key] = value;
    }
    return result;
  }
  if (input instanceof Request && input.body) {
    try {
      const text = await input.clone().text();
      const parsed: unknown = JSON.parse(text);
      return parsed && typeof parsed === "object" ? (parsed as Json) : {};
    } catch {
      return {};
    }
  }
  return {};
}

function triggerBlobDownload(anchor: HTMLAnchorElement, href: string): void {
  void (async () => {
    const url = new URL(href, window.location.href);
    const response = await routeApi("GET", url.pathname, url.search, {});
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const isCsv = url.pathname.includes("/csv/") || url.search.includes("format=csv");
    const fileName = isCsv
      ? `${url.pathname.split("/").filter(Boolean).slice(-2, -1)[0] ?? "hearth"}-demo.csv`
      : "hearth-demo-backup.json";
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(objectUrl);
  })();
}

let installed = false;

/** Installs the browser-side API shim and anchor download handler once. */
export function installDemoRuntime(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const requestUrl =
      typeof input === "string" || input instanceof URL ? new URL(input, window.location.href) : new URL(input.url, window.location.href);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const path = stripBasePath(requestUrl.pathname);
    if (!path.startsWith("/api/")) {
      return nativeFetch(input, init);
    }
    const body = await readRequestBody(input, init);
    return routeApi(method, path, requestUrl.search, body);
  };

  // Export/report links are plain anchors that point at API routes. In the
  // static demo there is no server, so intercept them and hand back a sample
  // file generated in the browser.
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (!url.pathname.startsWith("/api/")) return;
      event.preventDefault();
      event.stopPropagation();
      triggerBlobDownload(anchor, anchor.href);
    },
    true,
  );
}
