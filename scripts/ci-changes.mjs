#!/usr/bin/env node
// Classifies changed files for GitHub Actions path gating.
//
// Every workflow triggers on all pull requests to main and all pushes to main
// (no workflow-level `paths` filters), so each required status check always
// reports a terminal state (success or skipped) instead of staying pending.
// This script decides whether a workflow's heavy jobs should run. A job gated
// with `if: needs.changes.outputs.<key> == 'true'` reports `skipped` (terminal,
// counts as passing for branch protection) when only unrelated files changed.
//
// Writes `<key>=true|false` lines to GITHUB_OUTPUT. On workflow_dispatch (or if
// the diff cannot be computed) every key is true so nothing is skipped
// accidentally.

import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const WORKFLOW_KEYS = ["ci", "chart", "release", "image", "pages"];

const SOURCE_PATTERNS = [
  /^src\//,
  /^public\//,
  /^drizzle\//,
  /^scripts\//,
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^\.npmrc$/,
  /^next\.config\.ts$/,
  /^tsconfig\.json$/,
  /^postcss\.config\.mjs$/,
  /^eslint\.config\.mjs$/,
  /^vitest\.config\.mts$/,
  /^components\.json$/,
  /^drizzle\.config\.ts$/,
  /^\.env\.example$/,
];

const DOCKER_PATTERNS = [/^docker\//, /^Dockerfile$/, /^\.dockerignore$/, /^docker-compose\.yml$/];

const CHART_PATTERNS = [
  /^charts\//,
  /^scripts\/chart-/,
  /^scripts\/install-chart-ci-tools\.sh$/,
  /^Makefile$/,
];

// Keep these allowlists aligned with the job each key gates.
export const WORKFLOW_PATTERNS = {
  // quality job in ci.yml
  ci: [...SOURCE_PATTERNS, /^tests\//, ...DOCKER_PATTERNS, /^\.github\/workflows\//],
  // chart-ci job in chart-ci.yaml
  chart: [
    ...CHART_PATTERNS,
    /^scripts\/ci-changes\.mjs$/,
    /^\.github\/workflows\/(chart-ci\.yaml|release\.yaml)$/,
  ],
  // validate/release/publish jobs in release.yaml
  release: [
    ...SOURCE_PATTERNS,
    /^tests\//,
    ...DOCKER_PATTERNS,
    ...CHART_PATTERNS,
    /^\.github\/workflows\//,
  ],
  // build-scan-push job in hearth-image.yml
  image: [
    ...SOURCE_PATTERNS,
    ...DOCKER_PATTERNS,
    /^charts\/hearth\/Chart\.yaml$/,
    /^\.github\/workflows\/hearth-image\.yml$/,
  ],
  // build/deploy jobs in deploy-pages.yml
  pages: [
    ...SOURCE_PATTERNS,
    /^tests\//,
    /^\.github\/workflows\/deploy-pages\.yml$/,
  ],
};

/**
 * @param {string[]} files
 * @returns {Record<string, boolean>}
 */
export function classifyChangedFiles(files) {
  const normalized = files.map((file) => file.trim()).filter(Boolean);
  /** @type {Record<string, boolean>} */
  const result = {};
  for (const key of WORKFLOW_KEYS) {
    result[key] = normalized.some((file) =>
      WORKFLOW_PATTERNS[key].some((pattern) => pattern.test(file)),
    );
  }
  return result;
}

function defaultGit(args, options) {
  return execFileSync("git", args, {
    cwd: options.cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/**
 * @param {{ eventName?: string, baseRef?: string, beforeSha?: string, cwd?: string }} context
 * @param {(args: string[], options: { cwd: string }) => string} [runGit]
 * @returns {string[] | null}
 */
export function diffChangedFiles(context, runGit = defaultGit) {
  const { eventName, baseRef, beforeSha, cwd = process.cwd() } = context;
  const git = (args) => runGit(args, { cwd }).trim();

  if (!eventName || eventName === "workflow_dispatch") {
    return null;
  }

  if (eventName === "pull_request" || eventName === "pull_request_target") {
    const base = baseRef || "main";
    try {
      git(["fetch", "--no-tags", "origin", base]);
    } catch {
      // Checkout may already contain origin/<base> (fetch-depth: 0).
    }
    const output = git(["diff", "--name-only", `origin/${base}...HEAD`]);
    return output ? output.split(/\r?\n/) : [];
  }

  // Push (branch or tag). Compare against the previous commit SHA when GitHub
  // supplies one; for new refs/tags fall back to HEAD~1 when it exists.
  if (beforeSha && !/^0+$/.test(beforeSha)) {
    const output = git(["diff", "--name-only", beforeSha, "HEAD"]);
    return output ? output.split(/\r?\n/) : [];
  }
  try {
    const output = git(["diff", "--name-only", "HEAD~1", "HEAD"]);
    return output ? output.split(/\r?\n/) : [];
  } catch {
    return null;
  }
}

function main() {
  const eventName = process.env.GITHUB_EVENT_NAME || "";
  const baseRef = process.env.GITHUB_BASE_REF || "";
  const beforeSha = process.env.GITHUB_EVENT_BEFORE || "";

  let files = null;
  let diffError = null;
  try {
    files = diffChangedFiles({ eventName, baseRef, beforeSha });
  } catch (error) {
    diffError = error;
  }

  let flags;
  if (files === null) {
    flags = Object.fromEntries(WORKFLOW_KEYS.map((key) => [key, true]));
    if (diffError) {
      console.warn(
        `ci-changes: could not compute changed files (${diffError.message}); enabling all workflow jobs.`,
      );
    } else {
      console.log("ci-changes: no diff context (workflow_dispatch/initial push); enabling all workflow jobs.");
    }
  } else {
    console.log(`ci-changes: ${files.length} changed file(s)`);
    for (const file of files) console.log(`  ${file}`);
    flags = classifyChangedFiles(files);
  }

  const outputPath = process.env.GITHUB_OUTPUT;
  for (const key of WORKFLOW_KEYS) {
    console.log(`ci-changes: ${key}=${flags[key]}`);
    if (outputPath) appendFileSync(outputPath, `${key}=${flags[key]}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`ci-changes: ${error.message}`);
    process.exit(1);
  }
}
