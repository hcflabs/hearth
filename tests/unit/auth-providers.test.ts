import { describe, expect, it } from "vitest";
import { buildSocialProviders } from "@/server/auth";
import { loadConfig } from "@/server/config";

const baseEnv = {
  DATABASE_URL: "postgresql://x/y",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("buildSocialProviders", () => {
  it("returns no providers when nothing is configured", () => {
    const config = loadConfig(baseEnv);
    expect(buildSocialProviders(config)).toEqual({});
  });

  it("enables Google only when both client id and secret exist", () => {
    const partial = loadConfig({ ...baseEnv, GOOGLE_CLIENT_ID: "id" });
    expect(buildSocialProviders(partial)).toEqual({});

    const complete = loadConfig({
      ...baseEnv,
      GOOGLE_CLIENT_ID: "id",
      GOOGLE_CLIENT_SECRET: "secret",
    });
    expect(buildSocialProviders(complete)).toEqual({
      google: { clientId: "id", clientSecret: "secret" },
    });
  });

  it("enables GitHub only when both client id and secret exist", () => {
    const complete = loadConfig({
      ...baseEnv,
      GITHUB_CLIENT_ID: "gh-id",
      GITHUB_CLIENT_SECRET: "gh-secret",
    });
    expect(buildSocialProviders(complete)).toEqual({
      github: { clientId: "gh-id", clientSecret: "gh-secret" },
    });
  });

  it("requires the Microsoft tenant id in addition to client credentials", () => {
    const partial = loadConfig({
      ...baseEnv,
      MICROSOFT_CLIENT_ID: "ms-id",
      MICROSOFT_CLIENT_SECRET: "ms-secret",
    });
    expect(buildSocialProviders(partial)).toEqual({});

    const complete = loadConfig({
      ...baseEnv,
      MICROSOFT_CLIENT_ID: "ms-id",
      MICROSOFT_CLIENT_SECRET: "ms-secret",
      MICROSOFT_TENANT_ID: "tenant-1",
    });
    expect(buildSocialProviders(complete)).toEqual({
      microsoft: { clientId: "ms-id", clientSecret: "ms-secret", tenantId: "tenant-1" },
    });
  });
});
