#!/usr/bin/env node
// Chart validation runner used by `make chart-test` and .github/workflows/chart-ci.yaml.
//
// Steps:
//   1. `helm unittest --strict` first (golden snapshots, label/annotation and
//      guard tests) so stale golden snapshots fail fast with an actionable
//      `--update-golden` instruction.
//   2. `helm lint --strict` with default and production values.
//   3. `helm template` for default, ingress+HPA and production overlay scenarios,
//      piped through `kubeconform -strict` for the target Kubernetes version.
//   4. Negative checks proving missing required values, schema violations and
//      invalid image references fail rendering.
//
// `--update-golden` regenerates the helm-unittest snapshot (golden) files. Run
// it whenever `charts/**` values or templates change, then review and commit
// `charts/hearth/tests/__snapshot__/*.snap`.
//
// Only Node built-ins are used. Binaries can be overridden with HELM_BIN and
// KUBECONFORM_BIN; the target Kubernetes version with KUBERNETES_VERSION.

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_CHART_DIR = resolve(ROOT, "charts/hearth");
export const DEFAULT_KUBERNETES_VERSION = "1.38.0";

const REQUIRED_LABELS = [
  "helm.sh/chart",
  "app.kubernetes.io/name",
  "app.kubernetes.io/instance",
  "app.kubernetes.io/version",
  "app.kubernetes.io/component",
  "app.kubernetes.io/part-of",
  "app.kubernetes.io/managed-by",
];

export const RENDER_SCENARIOS = [
  { name: "default", args: [] },
  {
    name: "ingress and hpa enabled",
    args: ["--set", "ingress.enabled=true", "--set", "hpa.enabled=true"],
  },
  { name: "production overlay", args: ["--values", "values-prod.yaml"] },
];

const NEGATIVE_CASES = [
  {
    name: "missing required image.repository",
    args: ["--set", "image.repository=null"],
    pattern: /missing property 'repository'/,
  },
  {
    name: "invalid image.pullPolicy",
    args: ["--set", "image.pullPolicy=Bogus"],
    pattern: /pullPolicy/,
  },
  {
    name: "invalid replicaCount",
    args: ["--set", "replicaCount=0"],
    pattern: /replicaCount|greater than or equal to 1/,
  },
  {
    name: "invalid image.tag=latest",
    args: ["--set", "image.tag=latest"],
    pattern: /image\.tag must not be "latest"/,
  },
  {
    name: "malformed image.digest",
    args: ["--set", "image.digest=not-a-digest"],
    pattern: /image\/digest|image\.digest must start with/,
  },
];

function run(bin, args, { input, label, cwd = ROOT, env = process.env } = {}) {
  const result = spawnSync(bin, args, {
    cwd,
    env,
    encoding: "utf8",
    input,
    maxBuffer: 32 * 1024 * 1024,
  });
  const commandLabel = label || `${bin} ${args.join(" ")}`;
  if (result.error) {
    throw new Error(`${commandLabel} failed to start: ${result.error.message}`);
  }
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "", commandLabel };
}

function runOrThrow(bin, args, options = {}) {
  const result = run(bin, args, options);
  if (result.status !== 0) {
    const detail = `${result.stderr}\n${result.stdout}`.trim();
    throw new Error(`${result.commandLabel} failed (exit ${result.status})${detail ? `:\n${detail}` : ""}`);
  }
  return result;
}

function checkKubeconformSummary(output, scenario) {
  const match = /Valid:\s*(\d+),\s*Invalid:\s*(\d+),\s*Errors:\s*(\d+),\s*Skipped:\s*(\d+)/.exec(output);
  if (!match) {
    throw new Error(`kubeconform (${scenario}) returned no summary:\n${output}`);
  }
  const [, valid, invalid, errors, skipped] = match.map(Number);
  if (valid === 0 || invalid > 0 || errors > 0 || skipped > 0) {
    throw new Error(
      `kubeconform (${scenario}) failed schema validation: Valid=${valid}, Invalid=${invalid}, Errors=${errors}, Skipped=${skipped}\n${output}`,
    );
  }
}

export function updateGolden(chartDir = DEFAULT_CHART_DIR, options = {}) {
  const helmBin = options.helmBin || process.env.HELM_BIN || "helm";
  runOrThrow(helmBin, ["unittest", "--update-snapshot", chartDir], {
    label: "helm unittest --update-snapshot",
    cwd: options.cwd || ROOT,
    env: options.env || process.env,
  });
}

export function runChartTests(options = {}) {
  const chartDir = options.chartDir || process.env.CHART_DIR || DEFAULT_CHART_DIR;
  const helmBin = options.helmBin || process.env.HELM_BIN || "helm";
  const kubeconformBin = options.kubeconformBin || process.env.KUBECONFORM_BIN || "kubeconform";
  const kubernetesVersion =
    options.kubernetesVersion || process.env.KUBERNETES_VERSION || DEFAULT_KUBERNETES_VERSION;
  const cwd = options.cwd || ROOT;
  const env = options.env || process.env;
  const prodValues = resolve(chartDir, "values-prod.yaml");

  // Run the unittest suite first so stale golden snapshots fail fast (a few
  // seconds) instead of after lint/template/kubeconform. helm-unittest reports
  // "Expected to match snapshot" / snapshot diffs for stale goldens; turn that
  // into an actionable instruction to regenerate and commit the snapshots.
  console.log("==> helm unittest --strict (golden snapshots, labels/annotations, guards)");
  const unitTest = run(helmBin, ["unittest", "--strict", chartDir], {
    label: "helm unittest --strict",
    cwd,
    env,
  });
  if (unitTest.status !== 0) {
    const detail = `${unitTest.stderr}\n${unitTest.stdout}`.trim();
    const looksLikeSnapshotFailure = /snapshot|golden|match snapshot/i.test(detail);
    const hint = looksLikeSnapshotFailure
      ? "\nGolden snapshots are stale relative to charts/hearth values/templates. Regenerate them with `node scripts/chart-test.mjs --update-golden` (equivalently `make chart-test-update` or `pnpm run chart:update-golden`), review the diff under charts/hearth/tests/__snapshot__/, and commit the updated .snap files."
      : "";
    throw new Error(
      `${unitTest.commandLabel} failed (exit ${unitTest.status})${detail ? `:\n${detail}` : ""}${hint}`,
    );
  }

  console.log("==> helm lint --strict (default values)");
  runOrThrow(helmBin, ["lint", "--strict", chartDir], {
    label: "helm lint --strict (default)",
    cwd,
    env,
  });

  console.log("==> helm lint --strict (production overlay)");
  runOrThrow(helmBin, ["lint", "--strict", chartDir, "--values", prodValues], {
    label: "helm lint --strict (production overlay)",
    cwd,
    env,
  });

  for (const scenario of RENDER_SCENARIOS) {
    console.log(`==> helm template + kubeconform -strict (${scenario.name})`);
    const templateArgs = [
      "template",
      "hearth",
      chartDir,
      "--namespace",
      "hearth",
      "--kube-version",
      kubernetesVersion,
      ...scenario.args.map((arg) => (arg === "values-prod.yaml" ? prodValues : arg)),
    ];
    const rendered = runOrThrow(helmBin, templateArgs, {
      label: `helm template (${scenario.name})`,
      cwd,
      env,
    }).stdout;
    if (!rendered.trim()) {
      throw new Error(`helm template (${scenario.name}) rendered an empty manifest`);
    }
    const validated = runOrThrow(
      kubeconformBin,
      ["-strict", "-kubernetes-version", kubernetesVersion, "-summary"],
      {
        label: `kubeconform (${scenario.name})`,
        cwd,
        env,
        input: rendered,
      },
    );
    checkKubeconformSummary(validated.stdout, scenario.name);
  }

  for (const negative of NEGATIVE_CASES) {
    console.log(`==> negative render check: ${negative.name}`);
    const templateArgs = [
      "template",
      "hearth",
      chartDir,
      "--namespace",
      "hearth",
      "--kube-version",
      kubernetesVersion,
      ...negative.args,
    ];
    const result = run(helmBin, templateArgs, {
      label: `helm template negative (${negative.name})`,
      cwd,
      env,
    });
    if (result.status === 0) {
      throw new Error(
        `expected helm template to fail for ${negative.name}, but it succeeded`,
      );
    }
    const output = `${result.stderr}\n${result.stdout}`;
    if (!negative.pattern.test(output)) {
      throw new Error(
        `helm template negative (${negative.name}) failed with unexpected output (expected ${negative.pattern}):\n${output.trim()}`,
      );
    }
  }

  console.log(
    `\nChart validation passed: lint, golden snapshots, ${RENDER_SCENARIOS.length} rendered manifest scenarios, ${NEGATIVE_CASES.length} negative guard cases (Kubernetes ${kubernetesVersion}).`,
  );
  return { requiredLabels: REQUIRED_LABELS, scenarios: RENDER_SCENARIOS.map((s) => s.name) };
}

export function parseArgs(argv) {
  const options = { updateGolden: false, help: false };
  for (const arg of argv) {
    if (arg === "--update-golden") options.updateGolden = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log("usage: chart-test.mjs [--update-golden]");
    return;
  }
  if (options.updateGolden) {
    updateGolden(process.env.CHART_DIR || DEFAULT_CHART_DIR);
    console.log("Golden snapshots updated. Review charts/hearth/tests/__snapshot__/*.snap before committing.");
    return;
  }
  runChartTests();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`chart-test: ${error.message}`);
    process.exit(1);
  }
}
