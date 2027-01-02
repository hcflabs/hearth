#!/usr/bin/env node
// Automated Helm chart versioning for charts/hearth.
//
// Approach: commit-back bump on merge to the default branch.
//   * The next semver is derived from Conventional Commits reachable from HEAD
//     since the newest `chart-<name>-vX.Y.Z` tag.
//   * On a push to the default branch the release job rewrites Chart.yaml
//     (version + appVersion), commits the bump as `chore(release): <tag>`, pushes it back
//     to the default branch, then tags `chart-<name>-vX.Y.Z` and creates the
//     GitHub Release. There is no release PR branch to reconcile.
//   * Non-release pushes (e.g. chore/docs-only) exit with release=false.
//   * Re-running after a partial failure is idempotent: if Chart.yaml already
//     carries the computed next version, already_bumped=true and the caller
//     only has to finish tagging/releasing.
//
// Bump policy (documented in docs/release-automation.md):
//   * `BREAKING CHANGE:` footer or `!` before `:` -> major
//   * `feat:`                                      -> minor
//   * `fix:` / `perf:`                             -> patch
//   * any commit touching charts/hearth/**         -> at least patch
//   * other conventional types (chore, docs, ci, ...) elsewhere -> no release
//   * non-conventional commits elsewhere -> no release (listed under Other Changes)
//
// The script never touches the network and only imports Node built-ins so the
// workflow needs no package install step. Run with --dry-run to compute without
// writing.

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const LEVEL_ORDER = ["none", "patch", "minor", "major"];

const CONVENTIONAL_RE =
  /^(?<type>[a-zA-Z]+)(?:\((?<scope>[^)]+)\))?(?<bang>!)?: (?<description>.+)$/;

export function parseSemver(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/.exec(String(value).trim());
  if (!match) throw new Error(`invalid semver: ${value}`);
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function compareSemver(a, b) {
  const left = parseSemver(a);
  const right = parseSemver(b);
  return (
    left.major - right.major || left.minor - right.minor || left.patch - right.patch
  );
}

export function bumpSemver(version, level) {
  const { major, minor, patch } = parseSemver(version);
  if (level === "major") return `${major + 1}.0.0`;
  if (level === "minor") return `${major}.${minor + 1}.0`;
  if (level === "patch") return `${major}.${minor}.${patch + 1}`;
  return `${major}.${minor}.${patch}`;
}

export function maxLevel(levels) {
  let best = "none";
  for (const level of levels) {
    if (LEVEL_ORDER.indexOf(level) > LEVEL_ORDER.indexOf(best)) best = level;
  }
  return best;
}

function hasBreakingFooter(text) {
  return /(^|\n)BREAKING[ -]CHANGE:/.test(text);
}

export function classifyCommit(subject, body = "") {
  const cleanSubject = String(subject ?? "").trim();
  const cleanBody = String(body ?? "").replace(/\r\n/g, "\n");
  const match = CONVENTIONAL_RE.exec(cleanSubject);
  if (!match) {
    return {
      conventional: false,
      type: null,
      scope: null,
      description: cleanSubject,
      breaking: false,
    };
  }
  return {
    conventional: true,
    type: match.groups.type.toLowerCase(),
    scope: match.groups.scope ?? null,
    description: match.groups.description.trim(),
    breaking: Boolean(match.groups.bang) || hasBreakingFooter(cleanBody),
  };
}

export function commitLevel(classification, { touchesChart = false, releaseCommit = false } = {}) {
  if (releaseCommit) return "none";
  if (classification.breaking) return "major";
  if (classification.type === "feat") return "minor";
  if (classification.type === "fix" || classification.type === "perf") return "patch";
  if (touchesChart) return "patch";
  return "none";
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function git(args, { cwd = process.cwd(), allowFailure = false } = {}) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    if (allowFailure) return "";
    const stderr = error.stderr ? String(error.stderr).trim() : error.message;
    throw new Error(`git ${args.join(" ")} failed: ${stderr}`);
  }
}

export function readChartYaml(chartFile) {
  const text = readFileSync(chartFile, "utf8");
  const read = (key) => {
    const match = new RegExp(`^${key}:\\s*"?([^"\\n#]+?)"?\\s*$`, "m").exec(text);
    if (!match) throw new Error(`${chartFile}: missing required field "${key}"`);
    return match[1].trim();
  };
  return { name: read("name"), version: read("version"), appVersion: read("appVersion") };
}

export function writeChartVersion(chartFile, version) {
  const text = readFileSync(chartFile, "utf8");
  if (!/^version:/m.test(text) || !/^appVersion:/m.test(text)) {
    throw new Error(`${chartFile}: expected both version and appVersion fields`);
  }
  const updated = text
    .replace(/^version:.*$/m, `version: ${version}`)
    .replace(/^appVersion:.*$/m, `appVersion: "${version}"`);
  writeFileSync(chartFile, updated, "utf8");
}

function readChartAtRef(ref, chartRelDir, cwd) {
  const raw = git(["show", `${ref}:${chartRelDir}/Chart.yaml`], { cwd });
  const version = /^version:\s*"?([^"\n#]+?)"?\s*$/m.exec(raw);
  if (!version) throw new Error(`cannot read chart version at ${ref}:${chartRelDir}/Chart.yaml`);
  return version[1].trim();
}

function listCommits(range, cwd) {
  const format = "%x1e%H%x1f%s%x1f%b%x1d";
  const raw = git(["log", "--no-merges", `--format=${format}`, "--name-only", range], { cwd });
  return raw
    .split("\x1e")
    .map((block) => block.replace(/^\n+/, ""))
    .filter((block) => block.trim().length > 0)
    .map((block) => {
      const [header, filesPart = ""] = block.split("\x1d");
      const [sha, subject = "", body = ""] = header.split("\x1f");
      return {
        sha: sha.trim(),
        subject: subject.trim(),
        body: body.trim(),
        files: filesPart
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
      };
    });
}

function findLatestTag(tagPrefix, cwd) {
  const raw = git(["tag", "--merged", "HEAD", "--list", `${tagPrefix}*`], {
    cwd,
    allowFailure: true,
  });
  let latest = null;
  for (const tag of raw.split("\n").map((line) => line.trim()).filter(Boolean)) {
    const version = tag.slice(tagPrefix.length);
    try {
      parseSemver(version);
    } catch {
      continue;
    }
    if (!latest || compareSemver(version, latest.version) > 0) {
      latest = { tag, version };
    }
  }
  return latest;
}

function repoBaseUrl(cwd) {
  const raw = git(["remote", "get-url", "origin"], { cwd, allowFailure: true }).trim();
  const match = /github\.com[:/]+([^/]+)\/(.+?)(?:\.git)?$/.exec(raw);
  return match ? `https://github.com/${match[1]}/${match[2].replace(/\.git$/, "")}` : null;
}

function shortSha(sha) {
  return sha.slice(0, 7);
}

function formatEntry(commit, baseUrl) {
  const sha = shortSha(commit.sha);
  const ref = baseUrl ? `[${sha}](${baseUrl}/commit/${commit.sha})` : sha;
  return `- ${commit.subject} (${ref})`;
}

/**
 * Build the GitHub Release / approval notes for a chart release.
 *
 * @param {object} options
 * @param {{ name: string, version: string }} options.chart
 * @param {string} options.previousVersion
 * @param {string | null} [options.previousTag]
 * @param {string} options.version
 * @param {Array<{ sha: string, subject: string, body?: string }>} options.commits
 * @param {string | null} [options.baseUrl]
 * @param {string} [options.rangeLabel]
 */
export function buildChangelog({ chart, previousVersion, previousTag = null, version, commits, baseUrl = null, rangeLabel = "" }) {
  const tagPrefix = `chart-${chart.name}-v`;
  const groups = {
    breaking: [],
    features: [],
    fixes: [],
    other: [],
  };
  for (const commit of commits) {
    const classification = classifyCommit(commit.subject, commit.body);
    const entry = formatEntry(commit, baseUrl);
    if (classification.breaking) groups.breaking.push(entry);
    else if (classification.type === "feat") groups.features.push(entry);
    else if (classification.type === "fix" || classification.type === "perf") groups.fixes.push(entry);
    else groups.other.push(entry);
  }

  const lines = [
    `## Production release: ${chart.name} chart v${version}`,
    "",
    `- Chart version: \`${version}\``,
    `- Chart appVersion: \`${version}\``,
    `- Previous version: \`${previousVersion}\``,
    `- Commit range: ${rangeLabel || "(history)"}`,
    "",
  ];
  const sections = [
    ["⚠ BREAKING CHANGES", groups.breaking],
    ["Features", groups.features],
    ["Bug Fixes", groups.fixes],
    ["Other Changes", groups.other],
  ];
  for (const [title, entries] of sections) {
    if (entries.length === 0) continue;
    lines.push(`### ${title}`, "");
    lines.push(...entries);
    lines.push("");
  }
  if (baseUrl) {
    lines.push(
      previousTag
        ? `**Full Changelog**: ${baseUrl}/compare/${previousTag}...${tagPrefix}${version}`
        : `**Compare**: ${baseUrl}/releases/tag/${tagPrefix}${version}`,
      "",
    );
  }
  return lines.join("\n");
}

export function planRelease({ chartDir = "charts/hearth", base = null, cwd = process.cwd() } = {}) {
  const normalizedDir = chartDir.replace(/^\.\//, "").replace(/\/+$/, "");
  const chartFile = resolve(cwd, normalizedDir, "Chart.yaml");
  const chart = readChartYaml(chartFile);
  const tagPrefix = `chart-${chart.name}-v`;
  const releaseCommitRe = new RegExp(`^chore\\(release\\): ${escapeRegex(tagPrefix)}\\d+\\.\\d+\\.\\d+`);

  const lastTag = findLatestTag(tagPrefix, cwd);

  // Range of commits to inspect and the version the bump starts from.
  let range;
  let rangeLabel;
  let baseline;
  let alreadyBumped = false;
  const baseMode = Boolean(base);

  if (baseMode) {
    range = `${base}..HEAD`;
    rangeLabel = range;
    baseline = chart.version;
  } else if (lastTag) {
    range = `${lastTag.tag}..HEAD`;
    rangeLabel = range;
    baseline = lastTag.version;
  } else {
    range = "HEAD";
    rangeLabel = "initial release (no previous chart tag)";
    // Walk back over consecutive release bump commits so a re-run after a
    // partial release still bumps from the pre-release baseline.
    let ref = "HEAD";
    let releaseCommits = 0;
    while (releaseCommits < 20) {
      const subject = git(["log", "-1", "--format=%s", ref], { cwd, allowFailure: true }).trim();
      if (!releaseCommitRe.test(subject)) break;
      ref = `${ref}~1`;
      releaseCommits += 1;
    }
    if (releaseCommits === 0) {
      baseline = chart.version;
    } else {
      try {
        baseline = readChartAtRef(ref, normalizedDir, cwd);
      } catch {
        baseline = chart.version;
      }
    }
  }

  const rawCommits = listCommits(range, cwd);
  const commits = rawCommits
    .map((commit) => {
      const classification = classifyCommit(commit.subject, commit.body);
      const releaseCommit = releaseCommitRe.test(commit.subject);
      const touchesChart = commit.files.some(
        (file) => file === normalizedDir || file.startsWith(`${normalizedDir}/`),
      );
      return {
        ...commit,
        classification,
        releaseCommit,
        touchesChart,
        level: commitLevel(classification, { touchesChart, releaseCommit }),
      };
    })
    .filter((commit) => !commit.releaseCommit);

  const level = maxLevel(commits.map((commit) => commit.level));
  const release = level !== "none";
  const nextVersion = release ? bumpSemver(baseline, level) : null;
  const tag = release ? `${tagPrefix}${nextVersion}` : null;

  if (release && !baseMode) {
    if (compareSemver(chart.version, baseline) < 0) {
      throw new Error(
        `Chart.yaml version ${chart.version} is behind the release baseline ${baseline}; refusing to release`,
      );
    }
    if (compareSemver(chart.version, nextVersion) === 0) {
      alreadyBumped = true;
    } else if (compareSemver(chart.version, nextVersion) > 0) {
      throw new Error(
        `Chart.yaml version ${chart.version} does not match the expected baseline ${baseline} or next version ${nextVersion}`,
      );
    } else {
      // Chart.yaml equals the baseline or carries an older pending bump that
      // this release supersedes; rewrite it to nextVersion.
      alreadyBumped = false;
    }
  }

  return {
    chart,
    chartFile,
    tagPrefix,
    range,
    rangeLabel,
    baseline,
    level,
    release,
    alreadyBumped,
    version: nextVersion,
    tag,
    commits,
    lastTag,
  };
}

function writeOutputs(outputs) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  const body = Object.entries(outputs)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  appendFileSync(file, `${body}\n`);
}

function writeSummary(markdown) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, `${markdown}\n`);
}

export function parseArgs(argv) {
  const options = {
    chartDir: "charts/hearth",
    dryRun: false,
    write: false,
    base: null,
    notesFile: null,
    json: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const takeValue = () => {
      const value = argv[index + 1];
      if (!value) throw new Error(`missing value for ${arg}`);
      index += 1;
      return value;
    };
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--write") options.write = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--chart") options.chartDir = takeValue();
    else if (arg === "--base") options.base = takeValue();
    else if (arg === "--notes-file") options.notesFile = takeValue();
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const cwd = process.cwd();
  const plan = planRelease({ chartDir: options.chartDir, base: options.base, cwd });
  const baseUrl = repoBaseUrl(cwd);

  let chartBumped = false;
  if (options.write && !options.dryRun && plan.release && !plan.alreadyBumped) {
    writeChartVersion(plan.chartFile, plan.version);
    chartBumped = true;
  }

  let changelog = "";
  if (plan.release) {
    changelog = buildChangelog({
      chart: plan.chart,
      previousVersion: plan.baseline,
      previousTag: plan.lastTag ? plan.lastTag.tag : null,
      version: plan.version,
      commits: plan.commits,
      baseUrl,
      rangeLabel: plan.rangeLabel,
    });
    if (options.notesFile && !options.dryRun) {
      writeFileSync(options.notesFile, `${changelog}\n`, "utf8");
    }
  }

  const outputs = {
    chart: plan.chart.name,
    release: String(plan.release),
    bump: plan.level,
    previous_version: plan.baseline,
    version: plan.version ?? "",
    tag: plan.tag ?? "",
    already_bumped: String(plan.alreadyBumped),
    chart_bumped: String(chartBumped),
  };
  writeOutputs(outputs);

  const summaryLines = [
    `### Chart version preview${options.dryRun ? " (dry run)" : ""}`,
    "",
    `- Chart: \`${plan.chart.name}\``,
    `- Current Chart.yaml version: \`${plan.chart.version}\``,
    `- Previous release version: \`${plan.baseline}\``,
    `- Commit range: \`${plan.rangeLabel}\``,
    `- Computed bump: \`${plan.level}\``,
    `- Next version: \`${plan.version ?? "n/a"}\``,
    `- Tag: \`${plan.tag ?? "n/a"}\``,
    `- Release: \`${plan.release}\``,
  ];
  writeSummary(summaryLines.join("\n"));
  if (plan.release) writeSummary(changelog);

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          ...outputs,
          commits: plan.commits.map((commit) => ({
            sha: commit.sha,
            subject: commit.subject,
            level: commit.level,
          })),
        },
        null,
        2,
      ),
    );
  } else {
    console.log(summaryLines.join("\n"));
    if (options.dryRun && plan.release) {
      console.log("\n--- Release notes preview ---\n");
      console.log(changelog);
    } else if (!plan.release) {
      console.log("\nNo releasable commits found since the last tag; skipping release.");
    } else if (plan.alreadyBumped) {
      console.log(`\nChart.yaml already carries ${plan.version}; no bump commit written.`);
    } else if (chartBumped) {
      console.log(`\nChart.yaml updated to ${plan.version}.`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`chart-release: ${error.message}`);
    process.exit(1);
  }
}
