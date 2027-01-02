import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const workflow = (name: string) => readFileSync(resolve(ROOT, ".github/workflows", name), "utf8");

function triggerBlock(source: string): string {
  const start = source.indexOf("\non:");
  const end = source.indexOf("\njobs:", start);
  return start === -1 || end === -1 ? "" : source.slice(start, end);
}

describe("workflow trigger invariants", () => {
  const files = [
    "ci.yml",
    "chart-ci.yaml",
    "release.yaml",
    "hearth-image.yml",
    "deploy-pages.yml",
  ];

  it("never uses workflow-level path filters, so runs always report terminal statuses", () => {
    for (const file of files) {
      const triggers = triggerBlock(workflow(file));
      expect(triggers, `${file} should have an on: block`).not.toBe("");
      expect(triggers, `${file} must not filter triggers with paths`).not.toMatch(
        /^\s+paths(?:-ignore)?:/m,
      );
    }
  });

  it("pins the CI workflow push trigger to main so feature branch pushes do not duplicate runs", () => {
    const triggers = triggerBlock(workflow("ci.yml"));
    expect(triggers).toMatch(/push:\s*\n\s+branches:\s*\[main\]/);
    expect(triggers).toMatch(/pull_request:\s*\n\s+branches:\s*\[main\]/);
  });

  it("classifies changed files in every workflow before gating heavy jobs", () => {
    for (const file of files) {
      const source = workflow(file);
      expect(source, `${file} must use scripts/ci-changes.mjs`).toContain("scripts/ci-changes.mjs");
      expect(source, `${file} must define a changes job`).toMatch(/^\s+changes:\s*$/m);
    }
  });

  it("gates required status-check jobs with a terminal skipped/success condition", () => {
    expect(workflow("ci.yml")).toMatch(
      /quality:\s*\n\s+needs: changes\s*\n\s+if: needs\.changes\.outputs\.ci == 'true'/,
    );
    expect(workflow("chart-ci.yaml")).toMatch(
      /chart-ci:\s*\n\s+name: chart-ci\s*\n\s+needs: changes\s*\n\s+if: needs\.changes\.outputs\.chart == 'true'/,
    );
    expect(workflow("release.yaml")).toMatch(
      /validate:\s*\n\s+name: chart lint \+ template \+ kubeconform\s*\n\s+needs: changes\s*\n\s+if: needs\.changes\.outputs\.release == 'true'/,
    );
  });

  it("keeps the required chart-ci job running the fail-fast chart validation", () => {
    expect(workflow("chart-ci.yaml")).toContain("run: make chart-test");
  });
});

describe("chart snapshot workflow guardrails", () => {
  it("documents the update-golden workflow and exposes package scripts for it", () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
    expect(pkg.scripts["chart:test"]).toBe("node scripts/chart-test.mjs");
    expect(pkg.scripts["chart:update-golden"]).toBe("node scripts/chart-test.mjs --update-golden");

    const chartReadme = readFileSync(resolve(ROOT, "charts/hearth/README.md"), "utf8");
    expect(chartReadme).toContain("--update-golden");
    expect(chartReadme).toContain("charts/hearth/tests/__snapshot__");

    const releaseDocs = readFileSync(resolve(ROOT, "docs/release-automation.md"), "utf8");
    expect(releaseDocs).toContain("--update-golden");
  });
});
