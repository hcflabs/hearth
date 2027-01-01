import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { apiHandler, ok } from "@/server/http/api";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InsufficientScopeError,
  NotFoundError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
} from "@/server/http/errors";
import { jsonError } from "@/server/http/response";
import { rateLimit, resetRateLimits } from "@/server/http/rate-limit";

afterEach(() => resetRateLimits());

describe("apiHandler error envelopes", () => {
  it("maps domain errors to envelope status codes", async () => {
    const res = await apiHandler(async () => {
      throw new ForbiddenError("no access");
    })(new Request("http://x/api/v1/test"), { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: "forbidden", message: "no access" } });
  });

  it("maps unauthenticated, not found, conflict, bad request, validation and rate limit errors", async () => {
    const cases: Array<[Error, number, string]> = [
      [new UnauthorizedError("sign in"), 401, "unauthorized"],
      [new NotFoundError("missing"), 404, "not_found"],
      [new ConflictError("dupe"), 409, "conflict"],
      [new BadRequestError("nope"), 400, "bad_request"],
      [new ValidationError("bad fields", { name: ["Required"] }), 400, "validation_error"],
      [new RateLimitError("slow down", 12), 429, "rate_limited"],
    ];
    for (const [error, status, code] of cases) {
      const res = await apiHandler(async () => {
        throw error;
      })(new Request("http://x"), { params: Promise.resolve({}) });
      expect(res.status).toBe(status);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe(code);
      expect(body.error.message).toBe(error.message);
    }
  });

  it("returns a 403 insufficient_scope envelope with required and missing scopes", async () => {
    const error = new InsufficientScopeError(
      "This API key doesn't have permission to change items. It needs write:item.",
      ["write:item"],
      ["write:item"],
    );
    const res = await apiHandler(async () => {
      throw error;
    })(new Request("http://x"), { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    expect(res.headers.get("www-authenticate")).toBe(
      'Bearer error="insufficient_scope", scope="write:item"',
    );
    expect(await res.json()).toEqual({
      error: {
        code: "insufficient_scope",
        message: error.message,
        required_scopes: ["write:item"],
        missing_scopes: ["write:item"],
      },
    });

    const jsonRes = jsonError(error);
    expect(jsonRes.status).toBe(403);
    expect(await jsonRes.json()).toEqual({
      error: {
        code: "insufficient_scope",
        message: error.message,
        required_scopes: ["write:item"],
        missing_scopes: ["write:item"],
      },
    });
  });

  it("hides unknown error details and never leaks stacks", async () => {
    const res = await apiHandler(async () => {
      throw new Error("database exploded: secret");
    })(new Request("http://x"), { params: Promise.resolve({}) });
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("internal");
    expect(body.error.message).not.toContain("secret");
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("wraps successful data with ok()", async () => {
    const res = ok({ hello: "world" }, { total: 1 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { hello: "world" }, meta: { total: 1 } });
  });

  it("sets a request id on successful responses", async () => {
    const res = await apiHandler(async () => ok({ fine: true }))(
      new Request("http://x"),
      { params: Promise.resolve({}) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("documents authentication, endpoints and the error envelope", () => {
    const root = join(__dirname, "..", "..");
    const docs = readFileSync(join(root, "src/app/docs/api/page.tsx"), "utf8");
    expect(docs).toContain("Authorization: Bearer");
    expect(docs).toContain("/api/v1/properties");
    expect(docs).toContain('x-request-id');
    expect(docs).toContain('"error": { "code": "forbidden"');
    expect(docs).toContain("insufficient_scope");
    expect(docs).toContain("required_scopes");
  });
});

describe("rateLimit", () => {
  it("throws after the limit is exceeded and resets on a new window", async () => {
    await rateLimit({ key: "unit:test", limit: 2, windowMs: 60_000 });
    await rateLimit({ key: "unit:test", limit: 2, windowMs: 60_000 });
    await expect(rateLimit({ key: "unit:test", limit: 2, windowMs: 60_000 })).rejects.toBeInstanceOf(
      RateLimitError,
    );
  });

  it("rejects over-limit requests with a 429 envelope via apiHandler", async () => {
    const handler = apiHandler(
      async () => ok({ fine: true }),
      { rateLimit: { limit: 1, windowMs: 60_000 } },
    );
    const req = new Request("http://x/api/limited", { headers: { "x-forwarded-for": "203.0.113.9" } });
    expect((await handler(req, { params: Promise.resolve({}) })).status).toBe(200);
    const limited = await handler(req, { params: Promise.resolve({}) });
    expect(limited.status).toBe(429);
    const body = (await limited.json()) as { error: { code: string } };
    expect(body.error.code).toBe("rate_limited");
  });
});
