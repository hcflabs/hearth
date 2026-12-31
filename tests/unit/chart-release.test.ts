import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildChangelog,
  bumpSemver,
  classifyCommit,
  commitLevel,
  maxLevel,
  parseSemver,
} from "../../scripts/chart-release.mjs";

const scriptPath = resolve(process.cwd(), "scripts/chart-release.mjs");
const tempDirs: string[] = [];

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function commitFiles(dir: string, message: string, files: Record<string, string>): string {
  for (const [path, content] of Object.entries(files)) {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", message]);
  return git(dir, ["rev-parse", "HEAD"]).trim();
}

function initRepo({ tag }: { tag: boolean } = { tag: true }): string {
  const dir = mkdtempSync(join(tmpdir(), "chart-release-test-"));
  tempDirs.push(dir);
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.name", "Chart Release Test"]);
  git(dir, ["config", "user.email", "chart-release@example.test"]);
  commitFiles(dir, "chore: bootstrap chart", {
    "README.md": "hearth\n",
    "charts/hearth/Chart.yaml": [
      "apiVersion: v2",
      "name: hearth",
      "description: test chart",
      "type: application",
      "version: 0.1.0",
      'appVersion: "0.1.0"',
      "",
    ].join("\n"),
  });
  if (tag) git(dir, ["tag", "-a", "chart-hearth-v0.1.0", "-m", "baseline"]);
  return dir;
}

function runCli(cwd: string, args: string[]): Record<string, unknown> {
  const stdout = execFileSync(process.execPath, [scriptPath, ...args, "--json"], {
    cwd,
    encoding: "utf8",
  });
  return JSON.parse(stdout);
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("chart-release version math", () => {
  it("bumps semver by level", () => {
    expect(bumpSemver("0.1.0", "patch")).toBe("0.1.1");
    expect(bumpSemver("0.1.0", "minor")).toBe("0.2.0");
    expect(bumpSemver("0.1.0", "major")).toBe("1.0.0");
    expect(bumpSemver("1.2.3", "none")).toBe("1.2.3");
    expect(parseSemver("v1.4.2")).toEqual({ major: 1, minor: 4, patch: 2 });
  });

  it("classifies conventional commits", () => {
    expect(classifyCommit("feat(chart): add ingress toggle")).toMatchObject({
      conventional: true,
      type: "feat",
      scope: "chart",
      breaking: false,
    });
    expect(classifyCommit("feat!: drop v1 values").breaking).toBe(true);
    expect(classifyCommit("fix: correct probe", "BREAKING CHANGE: renamed value")).toMatchObject({
      type: "fix",
      breaking: true,
    });
    expect(classifyCommit("update readme")).toMatchObject({ conventional: false, type: null });
  });

  it("maps commit types to bump levels", () => {
    expect(commitLevel(classifyCommit("feat: x"))).toBe("minor");
    expect(commitLevel(classifyCommit("fix: x"))).toBe("patch");
    expect(commitLevel(classifyCommit("perf: x"))).toBe("patch");
    expect(commitLevel(classifyCommit("chore: x"))).toBe("none");
    expect(commitLevel(classifyCommit("feat!: x"))).toBe("major");
    expect(commitLevel(classifyCommit("chore(chart): x"), { touchesChart: true })).toBe("patch");
    expect(commitLevel(classifyCommit("plain message"), { touchesChart: true })).toBe("patch");
    expect(commitLevel(classifyCommit("chore: x"), { releaseCommit: true })).toBe("none");
    expect(maxLevel(["none", "patch", "minor", "patch"])).toBe("minor");
  });

  it("builds release notes with and without a previous tag", () => {
    const commits = [
      { sha: "a".repeat(40), subject: "feat: add knob", body: "" },
      { sha: "b".repeat(40), subject: "fix: tidy", body: "" },
    ];
    const chart = { name: "hearth", version: "0.1.0" };
    const withTag = buildChangelog({
      chart,
      previousVersion: "0.1.0",
      previousTag: "chart-hearth-v0.1.0",
      version: "0.2.0",
      commits,
      baseUrl: "https://github.com/hcflabs/hearth",
    });
    expect(withTag).toContain("Production release: hearth chart v0.2.0");
    expect(withTag).toContain("### Features");
    expect(withTag).toContain("### Bug Fixes");
    expect(withTag).toContain(
      "**Full Changelog**: https://github.com/hcflabs/hearth/compare/chart-hearth-v0.1.0...chart-hearth-v0.2.0",
    );

    const initial = buildChangelog({
      chart,
      previousVersion: "0.1.0",
      previousTag: null,
      version: "0.2.0",
      commits,
      baseUrl: "https://github.com/hcflabs/hearth",
    });
    expect(initial).toContain(
      "**Compare**: https://github.com/hcflabs/hearth/releases/tag/chart-hearth-v0.2.0",
    );
    expect(initial).not.toContain("/compare/chart-hearth-v0.1.0");
  });
});

describe("chart-release CLI", () => {
  it("computes a minor bump for feat commits since the last tag", () => {
    const dir = initRepo();
    commitFiles(dir, "feat: add new value", { "README.md": "feature\n" });
    const result = runCli(dir, ["--dry-run"]);
    expect(result).toMatchObject({
      release: "true",
      bump: "minor",
      previous_version: "0.1.0",
      version: "0.2.0",
      tag: "chart-hearth-v0.2.0",
      chart_bumped: "false",
    });
  });

  it("computes a patch bump for fix commits", () => {
    const dir = initRepo();
    commitFiles(dir, "fix: correct selector", { "README.md": "fix\n" });
    expect(runCli(dir, ["--dry-run"])).toMatchObject({ bump: "patch", version: "0.1.1" });
  });

  it("computes a major bump for breaking changes", () => {
    const dir = initRepo();
    commitFiles(dir, "feat!: rename values schema", { "README.md": "breaking\n" });
    expect(runCli(dir, ["--dry-run"])).toMatchObject({ bump: "major", version: "1.0.0" });
  });

  it("honours BREAKING CHANGE footers", () => {
    const dir = initRepo();
    commitFiles(dir, "fix: tidy values\n\nBREAKING CHANGE: removed legacy key", {
      "README.md": "footer\n",
    });
    expect(runCli(dir, ["--dry-run"])).toMatchObject({ bump: "major", version: "1.0.0" });
  });

  it("skips release for chore-only commits outside charts", () => {
    const dir = initRepo();
    commitFiles(dir, "chore: refresh readme", { "README.md": "chore\n" });
    expect(runCli(dir, ["--dry-run"])).toMatchObject({
      release: "false",
      bump: "none",
      version: "",
      tag: "",
    });
  });

  it("bumps patch when a chore commit touches the chart", () => {
    const dir = initRepo();
    commitFiles(dir, "chore(chart): tweak notes", { "charts/hearth/templates/NOTES.txt": "hi\n" });
    expect(runCli(dir, ["--dry-run"])).toMatchObject({ bump: "patch", version: "0.1.1" });
  });

  it("writes the Chart.yaml bump and is idempotent when re-run after a push", () => {
    const dir = initRepo();
    commitFiles(dir, "feat: add deployment annotation", { "README.md": "feat\n" });
    const notesFile = join(dir, "release-notes.md");

    const first = runCli(dir, ["--write", "--notes-file", notesFile]);
    expect(first).toMatchObject({ release: "true", version: "0.2.0", chart_bumped: "true" });
    const chartYaml = readFileSync(join(dir, "charts/hearth/Chart.yaml"), "utf8");
    expect(chartYaml).toContain("version: 0.2.0");
    expect(chartYaml).toContain('appVersion: "0.2.0"');
    expect(existsSync(notesFile)).toBe(true);
    const notes = readFileSync(notesFile, "utf8");
    expect(notes).toContain("Production release: hearth chart v0.2.0");
    expect(notes).toContain("### Features");

    commitFiles(dir, "chore(release): chart-hearth-v0.2.0 [skip ci]", {
      "charts/hearth/Chart.yaml": chartYaml,
    });

    const second = runCli(dir, ["--write", "--notes-file", notesFile]);
    expect(second).toMatchObject({
      release: "true",
      version: "0.2.0",
      tag: "chart-hearth-v0.2.0",
      already_bumped: "true",
      chart_bumped: "false",
    });
  });

  it("handles the first release without a previous tag and stays idempotent", () => {
    const dir = initRepo({ tag: false });
    commitFiles(dir, "feat: add resources", { "README.md": "feat\n" });

    const first = runCli(dir, ["--dry-run"]);
    expect(first).toMatchObject({
      release: "true",
      bump: "minor",
      previous_version: "0.1.0",
      version: "0.2.0",
    });

    const written = runCli(dir, ["--write"]);
    expect(written).toMatchObject({ chart_bumped: "true", version: "0.2.0" });
    const chartYaml = readFileSync(join(dir, "charts/hearth/Chart.yaml"), "utf8");
    commitFiles(dir, "chore(release): chart-hearth-v0.2.0 [skip ci]", {
      "charts/hearth/Chart.yaml": chartYaml,
    });

    expect(runCli(dir, ["--write"])).toMatchObject({
      release: "true",
      version: "0.2.0",
      already_bumped: "true",
      chart_bumped: "false",
    });
  });

  it("reports no release once the bump commit is tagged", () => {
    const dir = initRepo();
    commitFiles(dir, "feat: add annotation", { "README.md": "feat\n" });
    runCli(dir, ["--write"]);
    const bumpSha = commitFiles(dir, "chore(release): chart-hearth-v0.2.0 [skip ci]", {
      "charts/hearth/Chart.yaml": readFileSync(join(dir, "charts/hearth/Chart.yaml"), "utf8"),
    });
    git(dir, ["tag", "-a", "chart-hearth-v0.2.0", "-m", "release", bumpSha]);
    expect(runCli(dir, ["--dry-run"])).toMatchObject({ release: "false", bump: "none" });
  });

  it("previews PR commits relative to --base", () => {
    const dir = initRepo();
    git(dir, ["checkout", "-q", "-b", "feature"]);
    commitFiles(dir, "fix: tighten limits", { "README.md": "branch\n" });
    expect(runCli(dir, ["--dry-run", "--base", "main"])).toMatchObject({
      release: "true",
      bump: "patch",
      version: "0.1.1",
      tag: "chart-hearth-v0.1.1",
    });
    expect(runCli(dir, ["--dry-run", "--base", "main"])).toMatchObject({
      chart_bumped: "false",
    });
  });

  it("recomputes a pending bump when a breaking commit arrives before approval", () => {
    const dir = initRepo();
    commitFiles(dir, "feat: add scaling knob", { "README.md": "feat\n" });
    runCli(dir, ["--write"]);
    commitFiles(dir, "chore(release): chart-hearth-v0.2.0 [skip ci]", {
      "charts/hearth/Chart.yaml": readFileSync(join(dir, "charts/hearth/Chart.yaml"), "utf8"),
    });
    commitFiles(dir, "feat!: change values contract", { "README.md": "breaking\n" });

    const result = runCli(dir, ["--write"]);
    expect(result).toMatchObject({
      release: "true",
      bump: "major",
      version: "1.0.0",
      already_bumped: "false",
      chart_bumped: "true",
    });
    expect(readFileSync(join(dir, "charts/hearth/Chart.yaml"), "utf8")).toContain("version: 1.0.0");
  });

  it("fails when Chart.yaml drifts ahead of the computed next version", () => {
    const dir = initRepo();
    commitFiles(dir, "chore: manually bump chart", {
      "charts/hearth/Chart.yaml": readFileSync(join(dir, "charts/hearth/Chart.yaml"), "utf8").replace(
        "version: 0.1.0",
        "version: 9.9.9",
      ),
    });
    expect(() => runCli(dir, ["--dry-run"])).toThrow(/does not match the expected baseline/);
  });

  it("does not rewrite Chart.yaml on --dry-run", () => {
    const dir = initRepo();
    commitFiles(dir, "feat: dark mode support", { "README.md": "feat\n" });
    const before = readFileSync(join(dir, "charts/hearth/Chart.yaml"), "utf8");
    runCli(dir, ["--dry-run", "--write"]);
    expect(readFileSync(join(dir, "charts/hearth/Chart.yaml"), "utf8")).toBe(before);
  });
});
