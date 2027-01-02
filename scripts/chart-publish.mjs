#!/usr/bin/env node
// Publish the Hearth Helm chart to an OCI registry (ghcr.io/hcflabs/charts).
//
// Behaviour:
//   * Packages charts/hearth with `helm package`.
//   * Publishes to oci://<registry>/<chart> with `helm push` (OCI registry).
//   * Publishing is idempotent and never silently overwrites:
//       - If the version tag is absent it is pushed and verified by pulling it
//         back and comparing Chart content digests.
//       - If the version tag already exists with identical Chart content the
//         step succeeds with status=already-published (safe workflow re-runs).
//       - If the version tag already exists with different content the script
//         fails loudly; bump Chart.yaml before publishing.
//   * When --tag is given the git release tag must exist, must match
//     chart-<name>-v<version>, and must point at HEAD.
//
// Only Node built-ins are imported so the workflow needs no package install.
// The Helm binary can be overridden with HELM_BIN for tests.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { readChartYaml } from "./chart-release.mjs";

export const DEFAULT_REGISTRY = "oci://ghcr.io/hcflabs/charts";
export const DEFAULT_CHART_DIR = "charts/hearth";
export const DEFAULT_DIST_DIR = "dist/chart";

export function normalizeRegistry(value) {
  const raw = String(value ?? "").trim().replace(/\/+$/, "");
  if (!/^oci:\/\/[a-z0-9][a-z0-9.-]*(?::\d+)?\/[a-z0-9._/-]+$/i.test(raw)) {
    throw new Error(`invalid OCI registry "${value}"; expected oci://host/path`);
  }
  return raw;
}

export function chartRef(registry, name) {
  return `${normalizeRegistry(registry)}/${name}`;
}

export function expectedTag(name, version) {
  return `chart-${name}-v${version}`;
}

function cString(buffer) {
  const end = buffer.indexOf(0);
  return buffer.subarray(0, end === -1 ? buffer.length : end).toString("utf8");
}

function parsePaxRecords(data) {
  const text = data.toString("utf8");
  const records = {};
  let rest = text;
  while (rest.length > 0) {
    const space = rest.indexOf(" ");
    if (space === -1) break;
    const length = Number(rest.slice(0, space));
    if (!Number.isFinite(length) || length <= 0) break;
    const record = rest.slice(space + 1, length - 1);
    rest = rest.slice(length);
    const equals = record.indexOf("=");
    if (equals > 0) records[record.slice(0, equals)] = record.slice(equals + 1);
  }
  return records;
}

/**
 * Minimal tar reader (USTAR + PAX + GNU longname) extracting regular file
 * contents, enough to compare Helm chart tarballs without external tools.
 */
function readTarFiles(tarBuffer) {
  const files = [];
  let offset = 0;
  let pax = {};
  let gnuLongName = null;
  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const nameField = cString(header.subarray(0, 100));
    const prefix = cString(header.subarray(345, 500));
    const sizeText = cString(header.subarray(124, 136)).trim();
    const baseSize = sizeText ? parseInt(sizeText, 8) : 0;
    if (Number.isNaN(baseSize) || baseSize < 0) throw new Error("invalid tar entry size");
    const typeByte = header[156];
    const typeFlag = typeByte === 0 ? "0" : String.fromCharCode(typeByte);
    const dataStart = offset + 512;
    const effectiveSize = pax.size !== undefined ? Number(pax.size) : baseSize;
    const dataEnd = dataStart + effectiveSize;
    if (dataEnd > tarBuffer.length) throw new Error("truncated tar archive");
    const data = tarBuffer.subarray(dataStart, dataEnd);

    if (typeFlag === "x") {
      Object.assign(pax, parsePaxRecords(data));
    } else if (typeFlag === "g") {
      pax = { ...parsePaxRecords(data) };
    } else if (typeFlag === "L") {
      gnuLongName = data.toString("utf8").replace(/\0+$/, "");
    } else if (typeFlag === "0" || typeFlag === "7") {
      let name = pax.path || gnuLongName || (prefix ? `${prefix}/${nameField}` : nameField);
      name = name.replace(/^\.\//, "");
      files.push({ name, data });
      pax = {};
      gnuLongName = null;
    } else if (typeFlag === "1" || typeFlag === "2") {
      pax = {};
      gnuLongName = null;
    } else {
      pax = typeFlag === "x" ? pax : {};
      if (typeFlag !== "g") gnuLongName = null;
    }
    offset = dataStart + Math.ceil(effectiveSize / 512) * 512;
  }
  return files;
}

/**
 * Content digest of a Helm chart tarball independent of file mtimes and gzip
 * headers: sorted "<path>:<sha256(content)>" lines hashed together.
 */
export function tgzContentDigest(tgzPath) {
  const gz = readFileSync(tgzPath);
  let tarBuffer;
  try {
    tarBuffer = gunzipSync(gz);
  } catch (error) {
    throw new Error(`${tgzPath}: not a gzip archive (${error.message})`);
  }
  const files = readTarFiles(tarBuffer).filter(
    (file) => file.name.length > 0 && !file.name.endsWith("/") && !file.name.startsWith("../"),
  );
  if (files.length === 0) throw new Error(`${tgzPath}: archive contains no chart files`);
  const lines = files
    .map((file) => `${file.name}:${createHash("sha256").update(file.data).digest("hex")}`)
    .sort();
  return createHash("sha256").update(`${lines.join("\n")}\n`).digest("hex");
}

function run(command, args, { cwd = process.cwd(), allowFailure = false } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error) throw new Error(`failed to run ${command}: ${result.error.message}`);
  if (result.status !== 0 && !allowFailure) {
    const output = `${result.stderr || ""}\n${result.stdout || ""}`.trim();
    throw new Error(`${command} ${args.join(" ")} failed (exit ${result.status}): ${output}`);
  }
  return result;
}

function git(args, cwd, allowFailure = false) {
  const result = run("git", args, { cwd, allowFailure });
  return result.status === 0 ? result.stdout.trim() : "";
}

export function verifyReleaseTag({ tag, name, version, cwd = process.cwd() }) {
  const expected = expectedTag(name, version);
  if (!tag) return null;
  if (tag !== expected) {
    throw new Error(
      `release tag ${tag} does not match Chart.yaml version ${version} (expected ${expected})`,
    );
  }
  const commit = git(["rev-parse", "-q", "--verify", `refs/tags/${tag}^{commit}`], cwd, true);
  if (!commit) {
    throw new Error(`release tag ${tag} does not exist; refusing to publish an untagged chart`);
  }
  const head = git(["rev-parse", "HEAD"], cwd);
  if (commit !== head) {
    throw new Error(
      `release tag ${tag} points at ${commit.slice(0, 12)}, not HEAD ${head.slice(0, 12)}; refusing to publish`,
    );
  }
  return { tag, commit };
}

function isNotFound(output) {
  return /not found|manifest unknown|name unknown|404|NotFound/i.test(output);
}

export function isLocalRegistry(registryUrl) {
  const host = normalizeRegistry(registryUrl)
    .replace(/^oci:\/\//i, "")
    .split("/")[0]
    .replace(/^\[|\]$/g, "")
    .split(":")[0]
    .toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function pullRemote({ helmBin, ref, name, version, destination }) {
  mkdirSync(destination, { recursive: true });
  const args = ["pull", ref, "--version", version, "--destination", destination];
  if (isLocalRegistry(ref)) args.push("--plain-http");
  const result = run(helmBin, args, { allowFailure: true });
  if (result.status !== 0) {
    const output = `${result.stderr || ""}\n${result.stdout || ""}`.trim();
    if (isNotFound(output)) return null;
    throw new Error(`helm pull ${ref} --version ${version} failed: ${output}`);
  }
  const tgz = join(destination, `${name}-${version}.tgz`);
  if (!existsSync(tgz)) {
    throw new Error(`helm pull ${ref} succeeded but ${tgz} is missing`);
  }
  return tgz;
}

/**
 * Publish a chart to an OCI registry with idempotent, non-overwriting checks.
 *
 * @param {object} [options]
 * @param {string} [options.chartDir]
 * @param {string} [options.registry]
 * @param {string} [options.distDir]
 * @param {string | null} [options.tag]
 * @param {string} [options.cwd]
 * @param {string} [options.helmBin]
 */
export function publishChart({
  chartDir = DEFAULT_CHART_DIR,
  registry = DEFAULT_REGISTRY,
  distDir = DEFAULT_DIST_DIR,
  tag = null,
  cwd = process.cwd(),
  helmBin = process.env.HELM_BIN || "helm",
} = {}) {
  const registryUrl = normalizeRegistry(registry);
  const chartRoot = resolve(cwd, chartDir);
  const chart = readChartYaml(resolve(chartRoot, "Chart.yaml"));
  if (tag) verifyReleaseTag({ tag, name: chart.name, version: chart.version, cwd });

  const ref = chartRef(registryUrl, chart.name);
  const dist = resolve(cwd, distDir);
  mkdirSync(dist, { recursive: true });
  const packageResult = run(helmBin, ["package", chartRoot, "--destination", dist]);
  const tgz = join(dist, `${chart.name}-${chart.version}.tgz`);
  if (!existsSync(tgz)) {
    throw new Error(
      `helm package did not produce ${tgz}: ${(packageResult.stderr || packageResult.stdout || "").trim()}`,
    );
  }
  const localDigest = tgzContentDigest(tgz);
  const scratch = mkdtempSync(join(tmpdir(), "chart-publish-"));

  try {
    const existing = pullRemote({
      helmBin,
      ref,
      name: chart.name,
      version: chart.version,
      destination: join(scratch, "existing"),
    });
    let status;
    if (existing) {
      const remoteDigest = tgzContentDigest(existing);
      if (remoteDigest !== localDigest) {
        throw new Error(
          `chart ${chart.name} version ${chart.version} already exists at ${ref} with different content ` +
            `(local sha256:${localDigest}, remote sha256:${remoteDigest}); ` +
            "bump charts/hearth/Chart.yaml version before publishing",
        );
      }
      status = "already-published";
    } else {
      const pushArgs = ["push", tgz, registryUrl];
      if (isLocalRegistry(registryUrl)) pushArgs.push("--plain-http");
      run(helmBin, pushArgs);
      const pulled = pullRemote({
        helmBin,
        ref,
        name: chart.name,
        version: chart.version,
        destination: join(scratch, "verify"),
      });
      if (!pulled) {
        throw new Error(`published ${chart.name} ${chart.version} to ${ref} but helm pull cannot find it`);
      }
      const pulledDigest = tgzContentDigest(pulled);
      if (pulledDigest !== localDigest) {
        throw new Error(
          `artifact at ${ref}:${chart.version} content digest mismatch after push ` +
            `(local sha256:${localDigest}, remote sha256:${pulledDigest})`,
        );
      }
      status = "published";
    }
    return {
      chart: chart.name,
      version: chart.version,
      appVersion: chart.appVersion,
      registry: registryUrl,
      ref,
      tag: tag ?? null,
      tgz,
      status,
      digest: localDigest,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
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
    chartDir: DEFAULT_CHART_DIR,
    registry: process.env.CHART_OCI_REGISTRY || DEFAULT_REGISTRY,
    distDir: DEFAULT_DIST_DIR,
    tag: null,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const takeValue = () => {
      const value = argv[index + 1];
      if (!value) throw new Error(`missing value for ${arg}`);
      index += 1;
      return value;
    };
    if (arg === "--chart") options.chartDir = takeValue();
    else if (arg === "--registry") options.registry = takeValue();
    else if (arg === "--dist") options.distDir = takeValue();
    else if (arg === "--tag") options.tag = takeValue();
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = publishChart(options);
  writeOutputs({
    chart: result.chart,
    version: result.version,
    tag: result.tag ?? "",
    ref: result.ref,
    tgz: result.tgz,
    status: result.status,
    digest: result.digest,
  });
  const lines = [
    "### Chart publish",
    "",
    `- Chart: \`${result.chart}\``,
    `- Version: \`${result.version}\``,
    `- Registry ref: \`${result.ref}\``,
    `- Status: \`${result.status}\``,
    `- Package: \`${result.tgz}\``,
    `- Content digest: \`sha256:${result.digest}\``,
  ];
  writeSummary(lines.join("\n"));
  console.log(lines.join("\n"));
  if (result.status === "already-published") {
    console.log("\nIdentical chart version already published; skipped helm push (idempotent).");
  } else {
    console.log("\nChart pushed and verified via helm pull.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`chart-publish: ${error.message}`);
    process.exit(1);
  }
}
