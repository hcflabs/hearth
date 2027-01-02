#!/usr/bin/env node
// CI smoke checks for packaged Helm chart distribution.
//
// Subcommands:
//   repo (--chart charts/hearth | --tgz <file>)
//     Packages the chart (unless --tgz is given), runs `helm repo index`,
//     serves the resulting classic chart repository over loopback HTTP, then
//     runs `helm repo add`, `helm search repo`, `helm pull` and
//     `helm template` against it. Verifies the pulled tarball content digest
//     matches the source tarball.
//
//   oci --registry oci://ghcr.io/hcflabs/charts [--version X.Y.Z]
//     Pulls the published chart with `helm pull oci://...`, checks
//     `helm show chart`, templates it with `helm template`, and verifies the
//     version matches.
//
// Only Node built-ins are imported so the workflow needs no package install.
// The Helm binary can be overridden with HELM_BIN for tests.

import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { readChartYaml } from "./chart-release.mjs";
import {
  DEFAULT_CHART_DIR,
  DEFAULT_REGISTRY,
  chartRef,
  isLocalRegistry,
  normalizeRegistry,
  tgzContentDigest,
} from "./chart-publish.mjs";

const HELM_BIN = process.env.HELM_BIN || "helm";

// Async spawn keeps the event loop free while the loopback chart repository
// server is handling helm's HTTP requests.
function helm(args, { allowFailure = false, env = process.env, cwd = process.cwd() } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(HELM_BIN, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => reject(new Error(`failed to run ${HELM_BIN}: ${error.message}`)));
    child.on("close", (code) => {
      if (code !== 0 && !allowFailure) {
        reject(
          new Error(
            `helm ${args.join(" ")} failed (exit ${code}): ${`${stderr}\n${stdout}`.trim()}`,
          ),
        );
        return;
      }
      resolvePromise({ status: code, stdout, stderr });
    });
  });
}

function parseChartIdentity(text) {
  const version = /^version:\s*"?([^"\n#]+?)"?\s*$/m.exec(text);
  const name = /^name:\s*"?([^"\n#]+?)"?\s*$/m.exec(text);
  if (!version || !name) throw new Error("cannot read chart name/version from helm show chart output");
  return { name: name[1].trim(), version: version[1].trim() };
}

function startStaticServer(root) {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      try {
        const { pathname } = new URL(req.url ?? "/", "http://127.0.0.1");
        const rel = decodeURIComponent(pathname).replace(/^\/+/, "");
        if (!rel || rel.includes("..") || rel.includes("\0")) {
          res.writeHead(400);
          res.end("bad path");
          return;
        }
        const file = join(root, rel);
        if (file !== root && !file.startsWith(root + sep)) {
          res.writeHead(400);
          res.end("bad path");
          return;
        }
        if (!existsSync(file) || !statSync(file).isFile()) {
          res.writeHead(404);
          res.end("not found");
          return;
        }
        const data = readFileSync(file);
        res.writeHead(200, {
          "Content-Type": rel.endsWith(".yaml") ? "application/yaml" : "application/octet-stream",
          "Content-Length": data.length,
        });
        res.end(data);
      } catch (error) {
        res.writeHead(500);
        res.end(String(error));
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolvePromise({ server, port: server.address().port });
    });
  });
}

async function smokeRepo(options) {
  const work = mkdtempSync(join(tmpdir(), "chart-smoke-repo-"));
  let server;
  try {
    const repoDir = join(work, "repo");
    mkdirSync(repoDir, { recursive: true });
    let tgz;
    if (options.tgz) {
      tgz = resolve(options.tgz);
      if (!existsSync(tgz)) throw new Error(`--tgz file does not exist: ${tgz}`);
      copyFileSync(tgz, join(repoDir, tgz.split("/").pop()));
      const shown = await helm(["show", "chart", tgz]);
      const parsed = parseChartIdentity(shown.stdout);
      options.name = parsed.name;
      options.version = parsed.version;
    } else {
      const chartRoot = resolve(options.chartDir);
      const chart = readChartYaml(resolve(chartRoot, "Chart.yaml"));
      options.name = chart.name;
      options.version = chart.version;
      await helm(["package", chartRoot, "--destination", repoDir]);
      tgz = join(repoDir, `${chart.name}-${chart.version}.tgz`);
      if (!existsSync(tgz)) throw new Error(`helm package did not produce ${tgz}`);
    }
    const sourceDigest = tgzContentDigest(tgz);

    const started = await startStaticServer(repoDir);
    server = started.server;
    const url = `http://127.0.0.1:${started.port}`;
    await helm(["repo", "index", repoDir, "--url", url]);
    const indexPath = join(repoDir, "index.yaml");
    if (!existsSync(indexPath)) throw new Error("helm repo index did not create index.yaml");
    const indexText = readFileSync(indexPath, "utf8");
    if (
      !new RegExp(`^\\s+version:\\s*"?${options.version.replace(/\./g, "\\.")}"?\\s*$`, "m").test(
        indexText,
      )
    ) {
      throw new Error(`index.yaml does not list version ${options.version}`);
    }

    const isolated = {
      ...process.env,
      HELM_REPOSITORY_CONFIG: join(work, "helm-config", "repositories.yaml"),
      HELM_REPOSITORY_CACHE: join(work, "helm-config", "repository-cache"),
      HELM_CACHE_HOME: join(work, "helm-cache"),
      HELM_CONFIG_HOME: join(work, "helm-config-home"),
    };
    mkdirSync(join(work, "helm-config", "repository-cache"), { recursive: true });

    const repoName = "hearth-smoke";
    await helm(["repo", "add", repoName, url, "--force-update"], { env: isolated });

    const search = await helm(
      ["search", "repo", `${repoName}/${options.name}`, "--version", options.version, "-o", "json"],
      { env: isolated },
    );
    let matches;
    try {
      matches = JSON.parse(search.stdout);
    } catch {
      throw new Error(`helm search repo did not return JSON: ${search.stdout}`);
    }
    if (!Array.isArray(matches) || matches.length === 0) {
      throw new Error(`helm search repo ${repoName}/${options.name} returned no results`);
    }
    if (!matches.some((entry) => entry.version === options.version)) {
      throw new Error(`helm search repo did not return version ${options.version}`);
    }

    const pullDir = join(work, "pulled");
    mkdirSync(pullDir, { recursive: true });
    await helm(
      ["pull", `${repoName}/${options.name}`, "--version", options.version, "--destination", pullDir],
      { env: isolated },
    );
    const pulledTgz = join(pullDir, `${options.name}-${options.version}.tgz`);
    if (!existsSync(pulledTgz)) throw new Error(`helm pull did not produce ${pulledTgz}`);
    const pulledDigest = tgzContentDigest(pulledTgz);
    if (pulledDigest !== sourceDigest) {
      throw new Error(`pulled chart digest ${pulledDigest} differs from source digest ${sourceDigest}`);
    }

    const templated = await helm(["template", "smoke-check", pulledTgz, "--namespace", "hearth"]);
    if (!templated.stdout.includes(`name: ${options.name}`)) {
      throw new Error("helm template of pulled chart produced unexpected output");
    }

    console.log(
      JSON.stringify(
        {
          mode: "repo",
          chart: options.name,
          version: options.version,
          index: indexPath,
          repo: url,
          digest: sourceDigest,
          verified: ["helm repo index", "helm repo add", "helm search repo", "helm pull", "helm template"],
        },
        null,
        2,
      ),
    );
  } finally {
    if (server) await new Promise((resolvePromise) => server.close(resolvePromise));
    rmSync(work, { recursive: true, force: true });
  }
}

async function smokeOci(options) {
  const registry = normalizeRegistry(options.registry);
  const chartFile = resolve(options.chartDir, "Chart.yaml");
  const chart = existsSync(chartFile)
    ? readChartYaml(chartFile)
    : { name: options.name, version: options.version };
  const version = options.version || chart.version;
  if (!version) throw new Error("--version is required when Chart.yaml is absent");
  if (!chart.name) throw new Error("--name is required when Chart.yaml is absent");
  const ref = chartRef(registry, chart.name);
  const work = mkdtempSync(join(tmpdir(), "chart-smoke-oci-"));
  try {
    const pullDir = join(work, "pulled");
    mkdirSync(pullDir, { recursive: true });
    const local = isLocalRegistry(registry);
    const pullArgs = ["pull", ref, "--version", version, "--destination", pullDir];
    if (local) pullArgs.push("--plain-http");
    await helm(pullArgs);
    const tgz = join(pullDir, `${chart.name}-${version}.tgz`);
    if (!existsSync(tgz)) throw new Error(`helm pull ${ref} did not produce ${tgz}`);

    const showArgs = ["show", "chart", ref, "--version", version];
    if (local) showArgs.push("--plain-http");
    const shown = await helm(showArgs);
    const parsed = parseChartIdentity(shown.stdout);
    if (parsed.version !== version || parsed.name !== chart.name) {
      throw new Error(
        `helm show chart ${ref} returned ${parsed.name}@${parsed.version}, expected ${chart.name}@${version}`,
      );
    }

    const templated = await helm(["template", "smoke-check", tgz, "--namespace", "hearth"]);
    if (!templated.stdout.includes(`name: ${chart.name}`)) {
      throw new Error("helm template of published OCI chart produced unexpected output");
    }

    console.log(
      JSON.stringify(
        {
          mode: "oci",
          chart: chart.name,
          version,
          ref,
          digest: tgzContentDigest(tgz),
          verified: ["helm pull oci://", "helm show chart oci://", "helm template"],
        },
        null,
        2,
      ),
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export function parseArgs(argv) {
  if (argv.length === 0) throw new Error("usage: chart-smoke.mjs <repo|oci> [options]");
  const options = {
    mode: argv[0],
    chartDir: DEFAULT_CHART_DIR,
    registry: process.env.CHART_OCI_REGISTRY || DEFAULT_REGISTRY,
    tgz: null,
    version: null,
    name: null,
  };
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    const takeValue = () => {
      const value = argv[index + 1];
      if (!value) throw new Error(`missing value for ${arg}`);
      index += 1;
      return value;
    };
    if (arg === "--chart") options.chartDir = takeValue();
    else if (arg === "--registry") options.registry = takeValue();
    else if (arg === "--tgz") options.tgz = takeValue();
    else if (arg === "--version") options.version = takeValue();
    else if (arg === "--name") options.name = takeValue();
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (options.mode !== "repo" && options.mode !== "oci") {
    throw new Error(`unknown smoke mode "${options.mode}"; expected repo or oci`);
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.mode === "repo") await smokeRepo(options);
  else await smokeOci(options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`chart-smoke: ${error.message}`);
    process.exit(1);
  });
}
