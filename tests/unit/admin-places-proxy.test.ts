import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/auth/actor", () => ({
  getActor: vi.fn(),
}));

vi.mock("@/server/services/properties", () => ({
  getPropertyBySlug: vi.fn(),
}));

vi.mock("@/server/services/inventory/items", () => ({
  getItem: vi.fn(),
}));

vi.mock("@/server/services/projects", () => ({
  getProjectAccess: vi.fn(),
}));

import { proxy } from "@/proxy";
import { getActor } from "@/server/auth/actor";

const NON_ADMIN = { userId: "user-1", isAdmin: false };
const ADMIN = { userId: "admin-1", isAdmin: true };
const PLACE_ID = "11111111-1111-4111-8111-111111111111";
const BYPASS_HEADER = "x-hearth-detail-status-bypass";
const FORBIDDEN_HTML = "<!doctype html><h1>Only admins can manage places</h1>";

function documentRequest(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    headers: { accept: "text/html", ...headers },
  });
}

function htmlResponse(body = FORBIDDEN_HTML, status = 200) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isNextPassThrough(response: Response): boolean {
  return response.headers.get("x-middleware-next") === "1";
}

describe("admin places 403 proxy", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.mocked(getActor).mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns 403 with the in-shell panel for a signed-in non-admin on /admin/places", async () => {
    vi.mocked(getActor).mockResolvedValue(NON_ADMIN);
    fetchMock.mockResolvedValue(htmlResponse());

    const request = documentRequest("/admin/places", {
      cookie: "session=abc",
      "accept-language": "en-US",
    });
    const response = await proxy(request);
    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toContain("no-store");
    await expect(response.text()).resolves.toBe(FORBIDDEN_HTML);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe("http://localhost:3000/admin/places");
    const forwarded = new Headers(init.headers);
    expect(forwarded.get(BYPASS_HEADER)).toBe("1");
    expect(forwarded.get("cookie")).toBe("session=abc");
    expect(forwarded.get("accept-language")).toBe("en-US");
  });

  it("returns 403 for a non-admin on a place settings page", async () => {
    vi.mocked(getActor).mockResolvedValue(NON_ADMIN);
    fetchMock.mockResolvedValue(htmlResponse());

    const response = await proxy(documentRequest(`/admin/places/${PLACE_ID}`));
    expect(response.status).toBe(403);
    const [url] = fetchMock.mock.calls[0] as [URL];
    expect(String(url)).toBe(`http://localhost:3000/admin/places/${PLACE_ID}`);
  });

  it("passes admins through without a re-fetch", async () => {
    vi.mocked(getActor).mockResolvedValue(ADMIN);

    const response = await proxy(documentRequest("/admin/places"));
    expect(isNextPassThrough(response)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes signed-out requests through so the page can redirect to login", async () => {
    vi.mocked(getActor).mockResolvedValue(null);

    const response = await proxy(documentRequest("/admin/places"));
    expect(isNextPassThrough(response)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips client-side RSC/fetch requests", async () => {
    const response = await proxy(
      documentRequest("/admin/places", { "sec-fetch-dest": "empty" }),
    );
    expect(isNextPassThrough(response)).toBe(true);
    expect(getActor).not.toHaveBeenCalled();
  });

  it("skips its own bypass re-fetch", async () => {
    const response = await proxy(
      documentRequest("/admin/places", { [BYPASS_HEADER]: "1" }),
    );
    expect(isNextPassThrough(response)).toBe(true);
    expect(getActor).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still answers 403 when the internal render fails", async () => {
    vi.mocked(getActor).mockResolvedValue(NON_ADMIN);
    fetchMock.mockRejectedValue(new Error("connection refused"));

    const response = await proxy(documentRequest("/admin/places"));
    expect(response.status).toBe(403);
  });

  it("still answers 403 when the internal render is not HTML", async () => {
    vi.mocked(getActor).mockResolvedValue(NON_ADMIN);
    fetchMock.mockResolvedValue(
      new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
    );

    const response = await proxy(documentRequest("/admin/places"));
    expect(response.status).toBe(403);
  });

  it("leaves other admin routes to their own page checks", async () => {
    const response = await proxy(documentRequest("/admin/users"));
    expect(isNextPassThrough(response)).toBe(true);
    expect(getActor).not.toHaveBeenCalled();
  });
});