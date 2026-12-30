import { describe, expect, it } from "vitest";
import { loadConfig } from "@/server/config";

const base = {
  DATABASE_URL: "postgresql://hearth:***@localhost:5432/hearth",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("loadConfig", () => {
  it("applies defaults", () => {
    const c = loadConfig(base);
    expect(c.PORT).toBe(3000);
    expect(c.ALLOW_SIGNUP).toBe(false);
    expect(c.DEFAULT_CURRENCY).toBe("USD");
    expect(c.MAX_UPLOAD_MB).toBe(25);
  });
  it("rejects a short auth secret", () => {
    expect(() => loadConfig({ ...base, BETTER_AUTH_SECRET: "short" })).toThrow();
  });
  it("requires DATABASE_URL", () => {
    const { DATABASE_URL: _drop, ...rest } = base;
    void _drop;
    expect(() => loadConfig(rest)).toThrow();
  });
  it("parses boolean flags from strings", () => {
    expect(loadConfig({ ...base, ALLOW_SIGNUP: "true" }).ALLOW_SIGNUP).toBe(true);
    expect(loadConfig({ ...base, ALLOW_SIGNUP: "false" }).ALLOW_SIGNUP).toBe(false);
    expect(() => loadConfig({ ...base, ALLOW_SIGNUP: "yes" })).toThrow();
  });
  it("rejects invalid urls and currency codes", () => {
    expect(() => loadConfig({ ...base, BETTER_AUTH_URL: "not-a-url" })).toThrow();
    expect(() => loadConfig({ ...base, DEFAULT_CURRENCY: "usd" })).toThrow();
  });
});
