import { NextResponse, type NextRequest } from "next/server";
import { getActor } from "@/server/auth/actor";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { getPropertyBySlug } from "@/server/services/properties";
import { getItem } from "@/server/services/inventory/items";
import { getProjectAccess } from "@/server/services/projects";

/**
 * Item and project detail pages render with Cache Components, which sends the
 * prerendered shell with a `200` status before the page can throw `notFound()`.
 * To answer document requests with a real `404` status for missing or
 * inaccessible items and projects, the same existence and access checks run
 * here, before rendering starts.
 *
 * The page-level `notFound()` checks stay in place as defense in depth. When a
 * document request fails these checks, the request is re-fetched once with a
 * bypass header so the page still renders its regular in-app not-found UI
 * (inside the app shell), and that HTML is returned with a `404` status.
 * Client-side (RSC) navigations are left alone: they do not carry a visible
 * HTTP status, and the page already renders the same not-found UI for them.
 */

const ITEM_DETAIL_PATH = /^\/p\/([^/]+)\/inventory\/items\/([^/]+)\/?$/;
const PROJECT_DETAIL_PATH = /^\/p\/([^/]+)\/projects\/([^/]+)\/?$/;
const ADMIN_PLACES_PATH = /^\/admin\/places(?:\/.*)?$/;
const BYPASS_HEADER = "x-hearth-detail-status-bypass";

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * True for requests that load a document (browser navigation, curl,
 * monitoring probes) and false for RSC/fetch requests. Proxy cannot see the
 * stripped `rsc` header, so this relies on Fetch Metadata: client-side Next.js
 * fetches send `Sec-Fetch-Dest: empty`, while navigations send `document`.
 * Non-browser clients send no Fetch Metadata and are treated as document
 * requests so status-code monitoring sees the real status.
 */
function isDocumentRequest(request: NextRequest): boolean {
  const destination = request.headers.get("sec-fetch-dest");
  if (!destination) return true;
  return destination !== "empty";
}

/**
 * Renders the regular page through one internal request and returns its
 * in-app document with the given status. Rewriting to a static error route
 * would drop the app shell around the in-app UI.
 */
async function statusResponse(request: NextRequest, status: 404 | 403): Promise<Response> {
  const headers = new Headers({
    accept: "text/html,application/xhtml+xml",
    [BYPASS_HEADER]: "1",
  });
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const language = request.headers.get("accept-language");
  if (language) headers.set("accept-language", language);

  try {
    const upstream = await fetch(
      new URL(request.nextUrl.pathname + request.nextUrl.search, request.nextUrl.origin),
      { method: "GET", headers, redirect: "manual", cache: "no-store" },
    );
    const contentType = upstream.headers.get("content-type") ?? "";
    if (upstream.ok && contentType.includes("text/html") && upstream.body) {
      const responseHeaders = new Headers({
        "content-type": contentType,
        "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate",
      });
      for (const setCookie of upstream.headers.getSetCookie()) {
        responseHeaders.append("set-cookie", setCookie);
      }
      return new Response(upstream.body, { status, headers: responseHeaders });
    }
  } catch {
    // Fall through to the fallback below.
  }

  if (status === 403) {
    return new Response(
      "<!doctype html><html><body><h1>Only admins can manage places</h1><p><a href=\"/\">Back to Overview</a></p></body></html>",
      {
        status: 403,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate",
        },
      },
    );
  }

  const url = request.nextUrl.clone();
  url.pathname = "/_not-found";
  url.search = "";
  return NextResponse.rewrite(url);
}

function notFoundResponse(request: NextRequest): Promise<Response> {
  return statusResponse(request, 404);
}

function isNotFound(error: unknown): boolean {
  return error instanceof NotFoundError || error instanceof ForbiddenError;
}

export async function proxy(request: NextRequest): Promise<Response> {
  if (request.headers.get(BYPASS_HEADER) === "1") return NextResponse.next();
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();
  if (!isDocumentRequest(request)) return NextResponse.next();

  const { pathname } = request.nextUrl;

  // Places configuration is app-admin only. Answer document requests from
  // signed-in non-admins with a real 403 carrying the in-shell panel; the
  // page-level check renders the same panel for client-side navigations.
  if (ADMIN_PLACES_PATH.test(pathname)) {
    const placesActor = await getActor(request);
    if (placesActor && !placesActor.isAdmin) return statusResponse(request, 403);
    return NextResponse.next();
  }

  const itemMatch = ITEM_DETAIL_PATH.exec(pathname);
  const projectMatch = itemMatch ? null : PROJECT_DETAIL_PATH.exec(pathname);
  const match = itemMatch ?? projectMatch;
  if (!match) return NextResponse.next();

  const [, rawSlug, rawId] = match;
  const propertySlug = decodeSegment(rawSlug);
  const entityId = decodeSegment(rawId);
  if (entityId === "new") return NextResponse.next();

  const actor = await getActor(request);
  if (!actor) return NextResponse.next();

  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch (error) {
    if (isNotFound(error)) return notFoundResponse(request);
    throw error;
  }

  try {
    if (itemMatch) {
      const item = await getItem(actor, entityId);
      if (item.propertyId !== property.id) return notFoundResponse(request);
    } else {
      const project = await getProjectAccess(actor, entityId);
      if (project.propertyId !== property.id) return notFoundResponse(request);
    }
  } catch (error) {
    if (isNotFound(error)) return notFoundResponse(request);
    throw error;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/p/:propertySlug/inventory/items/:itemId",
    "/p/:propertySlug/projects/:projectId",
    "/admin/places",
    "/admin/places/:path*",
  ],
};
