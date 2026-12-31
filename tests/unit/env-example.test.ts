import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { configKeys } from "@/server/config";

it("documents every config key in .env.example", () => {
  const example = readFileSync(".env.example", "utf8");
  for (const key of configKeys) expect(example).toContain(`${key}=`);
});

it("does not ship a real-looking secret in .env.example", () => {
  const example = readFileSync(".env.example", "utf8");
  expect(example).not.toMatch(/^BETTER_AUTH_SECRET=[0-9a-f]{32,}$/m);
  expect(example).toContain("BETTER_AUTH_SECRET=replace-");
});
