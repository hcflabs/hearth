import { describe, expect, it } from "vitest";
import { classifyChangedFiles, diffChangedFiles, WORKFLOW_KEYS } from "../../scripts/ci-changes.mjs";

describe("ci-changes classification", () => {
  it("skips every workflow job for documentation-only changes", () => {
    const flags = classifyChangedFiles([
      "docs/development.md",
      "docs/screenshots/home.png",
      "README.md",
      "LICENSE",
    ]);
    for (const key of WORKFLOW_KEYS) expect(flags[key]).toBe(false);
  });

  it("runs code, release, image and pages jobs for source changes", () => {
    const flags = classifyChangedFiles(["src/app/page.tsx"]);
    expect(flags).toEqual({ ci: true, chart: false, release: true, image: true, pages: true });
  });

  it("runs chart and release jobs for chart values changes", () => {
    const flags = classifyChangedFiles(["charts/hearth/values.yaml"]);
    expect(flags).toEqual({ ci: false, chart: true, release: true, image: false, pages: false });
  });

  it("runs image builds for Chart.yaml bumps and chart CI for chart test scripts", () => {
    expect(classifyChangedFiles(["charts/hearth/Chart.yaml"])).toMatchObject({
      chart: true,
      release: true,
      image: true,
    });
    expect(classifyChangedFiles(["scripts/chart-test.mjs"])).toMatchObject({
      chart: true,
      release: true,
    });
  });

  it("runs CI for workflow and docker changes", () => {
    expect(classifyChangedFiles([".github/workflows/ci.yml"]).ci).toBe(true);
    expect(classifyChangedFiles(["Dockerfile"]).ci).toBe(true);
    expect(classifyChangedFiles(["docker-compose.yml"]).ci).toBe(true);
  });
});

describe("ci-changes diff detection", () => {
  it("returns null on workflow_dispatch so all jobs run", () => {
    expect(diffChangedFiles({ eventName: "workflow_dispatch" })).toBeNull();
  });

  it("diffs against origin/<base> for pull requests", () => {
    const calls: string[][] = [];
    const files = diffChangedFiles(
      { eventName: "pull_request", baseRef: "main" },
      (args) => {
        calls.push(args);
        return "src/app/page.tsx\n.dev/null\nREADME.md\n";
      },
    );
    expect(files).toEqual(["src/app/page.tsx", ".dev/null", "README.md"]);
    expect(calls).toContainEqual(["diff", "--name-only", "origin/main...HEAD"]);
  });

  it("diffs against the previous SHA for branch pushes", () => {
    const calls: string[][] = [];
    const files = diffChangedFiles(
      { eventName: "push", beforeSha: "abc123" },
      (args) => {
        calls.push(args);
        return "charts/hearth/values.yaml\n";
      },
    );
    expect(files).toEqual(["charts/hearth/values.yaml"]);
    expect(calls).toEqual([["diff", "--name-only", "abc123", "HEAD"]]);
  });

  it("falls back to HEAD~1 for new refs/tags with a zero before SHA", () => {
    const calls: string[][] = [];
    diffChangedFiles({ eventName: "push", beforeSha: "0000000000000000000000000000000000000000" }, (args) => {
      calls.push(args);
      return "docs/a.md\n";
    });
    expect(calls).toEqual([["diff", "--name-only", "HEAD~1", "HEAD"]]);
  });

  it("returns null when the fallback diff is unavailable", () => {
    const files = diffChangedFiles({ eventName: "push", beforeSha: "0000000" }, () => {
      throw new Error("unknown revision");
    });
    expect(files).toBeNull();
  });
});
