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
import { getPropertyBySlug } from "@/server/services/properties";
import { getItem } from "@/server/services/inventory/items";
import { getProjectAccess } from "@/server/services/projects";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";

const ACTION = { userId: "user-1", isAdmin: false };
const PROPERTY = { id: "property-1", slug: "maple-house" };
const ITEM_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const BYPASS_HEADER = "x-hearth-detail-status-bypass";
const NOT_FOUND_HTML = "<!doctype html><h1>404: This page could not be found.</h1>";

function documentRequest(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    headers: { accept: "text/html", ...headers },
  });
}

function htmlResponse(body = NOT_FOUND_HTML, status = 200) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isNextPassThrough(response: Response): boolean {
  return response.headers.get("x-middleware-next") === "1";
}

describe("detail route 404 proxy", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.mocked(getActor).mockReset();
    vi.mocked(getPropertyBySlug).mockReset();
    vi.mocked(getItem).mockReset();
    vi.mocked(getProjectAccess).mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns 404 status with the page's in-app not-found document for an inaccessible item", async () => {
    vi.mocked(getActor).mockResolvedValue(ACTION);
    vi.mocked(getPropertyBySlug).mockResolvedValue(PROPERTY as never);
    vi.mocked(getItem).mockRejectedValue(new NotFoundError("We couldn't find that item."));
    fetchMock.mockResolvedValue(htmlResponse());

    const request = documentRequest(`/p/maple-house/inventory/items/${ITEM_ID}`, {
      cookie: "session=abc",
      "accept-language": "en-US",
    });
    const response = await proxy(request);

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toContain("no-store");
    await expect(response.text()).resolves.toBe(NOT_FOUND_HTML);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe(
      `http://localhost:3000/p/maple-house/inventory/items/${ITEM_ID}`,
    );
    const forwarded = new Headers(init.headers);
    expect(forwarded.get(BYPASS_HEADER)).toBe("1");
    expect(forwarded.get("cookie")).toBe("session=abc");
    expect(forwarded.get("accept-language")).toBe("en-US");
  });

  it("returns 404 when the property is missing or inaccessible", async () => {
    vi.mocked(getActor).mockResolvedValue(ACTION);
    vi.mocked(getPropertyBySlug).mockRejectedValue(new ForbiddenError());
    fetchMock.mockResolvedValue(htmlResponse());

    const response = await proxy(
      documentRequest(`/p/lake-cabin/projects/${PROJECT_ID}`),
    );

    expect(response.status).toBe(404);
    expect(getProjectAccess).not.toHaveBeenCalled();
  });

  it("returns 404 when the item belongs to a different property than the URL slug", async () => {
    vi.mocked(getActor).mockResolvedValue(ACTION);
    vi.mocked(getPropertyBySlug).mockResolvedValue(PROPERTY as never);
    vi.mocked(getItem).mockResolvedValue({ id: ITEM_ID, propertyId: "property-2" } as never);
    fetchMock.mockResolvedValue(htmlResponse());

    const response = await proxy(
      documentRequest(`/p/maple-house/inventory/items/${ITEM_ID}`),
    );

    expect(response.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns 404 for a missing or inaccessible project", async () => {
    vi.mocked(getActor).mockResolvedValue(ACTION);
    vi.mocked(getPropertyBySlug).mockResolvedValue(PROPERTY as never);
    vi.mocked(getProjectAccess).mockRejectedValue(new ForbiddenError());
    fetchMock.mockResolvedValue(htmlResponse());

    const response = await proxy(
      documentRequest(`/p/maple-house/projects/${PROJECT_ID}`),
    );

    expect(response.status).toBe(404);
  });

  it("passes through accessible item and project detail pages", async () => {
    vi.mocked(getActor).mockResolvedValue(ACTION);
    vi.mocked(getPropertyBySlug).mockResolvedValue(PROPERTY as never);
    vi.mocked(getItem).mockResolvedValue({ id: ITEM_ID, propertyId: PROPERTY.id } as never);
    vi.mocked(getProjectAccess).mockResolvedValue({
      id: PROJECT_ID,
      propertyId: PROPERTY.id,
    } as never);

    const itemResponse = await proxy(
      documentRequest(`/p/maple-house/inventory/items/${ITEM_ID}`),
    );
    expect(isNextPassThrough(itemResponse)).toBe(true);
    expect(itemResponse.status).toBe(200);

    const projectResponse = await proxy(
      documentRequest(`/p/maple-house/projects/${PROJECT_ID}`),
    );
    expect(isNextPassThrough(projectResponse)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips client-side RSC/fetch requests so only document navigations change status", async () => {
    const response = await proxy(
      documentRequest(`/p/maple-house/inventory/items/${ITEM_ID}`, {
        accept: "*/*",
        "sec-fetch-dest": "empty",
      }),
    );

    expect(isNextPassThrough(response)).toBe(true);
    expect(getActor).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats requests without Fetch Metadata (curl, monitoring) as document requests", async () => {
    vi.mocked(getActor).mockResolvedValue(ACTION);
    vi.mocked(getPropertyBySlug).mockResolvedValue(PROPERTY as never);
    vi.mocked(getItem).mockRejectedValue(new NotFoundError());
    fetchMock.mockResolvedValue(htmlResponse());

    const request = new NextRequest(
      new URL(`/p/maple-house/inventory/items/${ITEM_ID}`, "http://localhost:3000"),
    );
    const response = await proxy(request);

    expect(response.status).toBe(404);
  });

  it("ignores the create routes", async () => {
    for (const path of [
      "/p/maple-house/inventory/items/new",
      "/p/maple-house/projects/new",
    ]) {
      const response = await proxy(documentRequest(path));
      expect(isNextPassThrough(response)).toBe(true);
    }
    expect(getActor).not.toHaveBeenCalled();
  });

  it("passes through unauthenticated requests so the page can redirect to login", async () => {
    vi.mocked(getActor).mockResolvedValue(null);

    const response = await proxy(
      documentRequest(`/p/maple-house/inventory/items/${ITEM_ID}`),
    );

    expect(isNextPassThrough(response)).toBe(true);
    expect(getPropertyBySlug).not.toHaveBeenCalled();
  });

  it("skips its own bypass re-fetch", async () => {
    const response = await proxy(
      documentRequest(`/p/maple-house/inventory/items/${ITEM_ID}`, {
        [BYPASS_HEADER]: "1",
      }),
    );

    expect(isNextPassThrough(response)).toBe(true);
    expect(getActor).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("only handles GET and HEAD document requests", async () => {
    const response = await proxy(
      new NextRequest(
        new URL(`/p/maple-house/inventory/items/${ITEM_ID}`, "http://localhost:3000"),
        { method: "POST", headers: { accept: "text/html" } },
      ),
    );

    expect(isNextPassThrough(response)).toBe(true);
    expect(getActor).not.toHaveBeenCalled();
  });

  it("ignores paths outside item and project detail routes", async () => {
    const response = await proxy(documentRequest("/inventory"));

    expect(isNextPassThrough(response)).toBe(true);
    expect(getActor).not.toHaveBeenCalled();
  });

  it("falls back to the not-found route when the internal render fails", async () => {
    vi.mocked(getActor).mockResolvedValue(ACTION);
    vi.mocked(getPropertyBySlug).mockResolvedValue(PROPERTY as never);
    vi.mocked(getItem).mockRejectedValue(new NotFoundError());
    fetchMock.mockRejectedValue(new Error("connection refused"));

    const response = await proxy(
      documentRequest(`/p/maple-house/inventory/items/${ITEM_ID}`),
    );

    expect(response.headers.get("x-middleware-rewrite")).toContain("/_not-found");
  });

  it("falls back to the not-found route when the internal render is not HTML", async () => {
    vi.mocked(getActor).mockResolvedValue(ACTION);
    vi.mocked(getPropertyBySlug).mockResolvedValue(PROPERTY as never);
    vi.mocked(getItem).mockRejectedValue(new NotFoundError());
    fetchMock.mockResolvedValue(
      new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
    );

    const response = await proxy(
      documentRequest(`/p/maple-house/inventory/items/${ITEM_ID}`),
    );

    expect(response.headers.get("x-middleware-rewrite")).toContain("/_not-found");
  });

  it("rethrows unexpected lookup errors", async () => {
    vi.mocked(getActor).mockResolvedValue(ACTION);
    vi.mocked(getPropertyBySlug).mockResolvedValue(PROPERTY as never);
    vi.mocked(getItem).mockRejectedValue(new Error("database offline"));

    await expect(
      proxy(documentRequest(`/p/maple-house/inventory/items/${ITEM_ID}`)),
    ).rejects.toThrow("database offline");
  });
});
