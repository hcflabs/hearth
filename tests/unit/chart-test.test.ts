import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseArgs, runChartTests, updateGolden } from "../../scripts/chart-test.mjs";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeExecutable(path: string, body: string): void {
  writeFileSync(path, body, "utf8");
  chmodSync(path, 0o755);
}

function fakeHelm(dir: string, log: string): string {
  const helm = join(dir, "helm");
  writeExecutable(
    helm,
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "${log}"
case "$1" in
  lint)
    exit "\${LINT_EXIT:-0}"
    ;;
  unittest)
    if [[ "\${UNITTEST_SNAPSHOT:-0}" == "1" ]]; then
      echo "FAIL golden render snapshots"
      echo "Expected to match snapshot 1:"
      exit 1
    fi
    exit "\${UNITTEST_EXIT:-0}"
    ;;
  template)
    args=" $* "
    if [[ "\${ALLOW_LATEST:-0}" != "1" && "\$args" == *"--set image.tag=latest"* ]]; then
      echo 'Error: execution: fail: image.tag must not be "latest"; pin an immutable semver tag or set image.digest' >&2
      exit 1
    fi
    if [[ "\$args" == *"--set image.repository=null"* ]]; then
      echo "Error: values don't meet the specifications of the schema(s): - at '/image': missing property 'repository'" >&2
      exit 1
    fi
    if [[ "\$args" == *"--set image.pullPolicy=Bogus"* ]]; then
      echo "Error: values don't meet the specifications of the schema(s): - at '/image/pullPolicy': pullPolicy must be one of Always, IfNotPresent, Never" >&2
      exit 1
    fi
    if [[ "\$args" == *"--set replicaCount=0"* ]]; then
      echo "Error: values don't meet the specifications of the schema(s): - at '/replicaCount': must be greater than or equal to 1" >&2
      exit 1
    fi
    if [[ "\$args" == *"--set image.digest=not-a-digest"* ]]; then
      echo "Error: image.digest must start with \\"sha256:\\"" >&2
      exit 1
    fi
    echo "apiVersion: v1"
    echo "kind: ConfigMap"
    echo "metadata:"
    echo "  name: hearth"
    ;;
  *)
    echo "unexpected helm args: \$*" >&2
    exit 2
    ;;
esac
`,
  );
  return helm;
}

function fakeKubeconform(dir: string): string {
  const binary = join(dir, "kubeconform");
  writeExecutable(
    binary,
    `#!/usr/bin/env bash
set -euo pipefail
cat >/dev/null
if [[ "\${KUBECONFORM_INVALID:-0}" == "1" ]]; then
  echo "Summary: 1 resources found parsing stdin - Valid: 0, Invalid: 1, Errors: 0, Skipped: 0"
  exit 0
fi
echo "Summary: 4 resources found parsing stdin - Valid: 4, Invalid: 0, Errors: 0, Skipped: 0"
exit "\${KUBECONFORM_EXIT:-0}"
`,
  );
  return binary;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("chart-test runner", () => {
  it("runs lint, unittest, rendered scenarios and negative checks", () => {
    const dir = makeTempDir("chart-test-");
    const log = join(dir, "calls.log");
    const helmBin = fakeHelm(dir, log);
    const kubeconformBin = fakeKubeconform(dir);
    const chartDir = join(dir, "charts", "hearth");

    const result = runChartTests({ helmBin, kubeconformBin, chartDir, kubernetesVersion: "1.30.0" });

    expect(result.scenarios).toEqual([
      "default",
      "ingress and hpa enabled",
      "production overlay",
    ]);
    const calls = readFileSync(log, "utf8").trim().split("\n");
    expect(calls.filter((line) => line.startsWith("lint --strict"))).toHaveLength(2);
    expect(calls).toContain("lint --strict " + chartDir + " --values " + join(chartDir, "values-prod.yaml"));
    expect(calls).toContain("unittest --strict " + chartDir);
    expect(calls.filter((line) => line.startsWith("template "))).toHaveLength(8);
    expect(calls).toContain(
      "template hearth " + chartDir + " --namespace hearth --kube-version 1.30.0 --values " + join(chartDir, "values-prod.yaml"),
    );
    expect(calls).toContain("template hearth " + chartDir + " --namespace hearth --kube-version 1.30.0 --set image.tag=latest");
  });

  it("fails when helm lint fails", () => {
    const dir = makeTempDir("chart-test-");
    const helmBin = fakeHelm(dir, join(dir, "calls.log"));
    const kubeconformBin = fakeKubeconform(dir);
    expect(() =>
      runChartTests({
        helmBin,
        kubeconformBin,
        chartDir: join(dir, "chart"),
        env: { ...process.env, LINT_EXIT: "1" },
      }),
    ).toThrow(/helm lint --strict \(default\) failed \(exit 1\)/);
  });

  it("fails fast on a stale golden snapshot with an actionable update-golden hint", () => {
    const dir = makeTempDir("chart-test-");
    const log = join(dir, "calls.log");
    const helmBin = fakeHelm(dir, log);
    const kubeconformBin = fakeKubeconform(dir);
    expect(() =>
      runChartTests({
        helmBin,
        kubeconformBin,
        chartDir: join(dir, "chart"),
        env: { ...process.env, UNITTEST_SNAPSHOT: "1" },
      }),
    ).toThrow(/helm unittest --strict failed[\s\S]*--update-golden[\s\S]*charts\/hearth\/tests\/__snapshot__/);
    const calls = readFileSync(log, "utf8").trim().split("\n");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^unittest --strict /);
  });

  it("fails when helm unittest exits non-zero without a snapshot diff", () => {
    const dir = makeTempDir("chart-test-");
    const helmBin = fakeHelm(dir, join(dir, "calls.log"));
    const kubeconformBin = fakeKubeconform(dir);
    expect(() =>
      runChartTests({
        helmBin,
        kubeconformBin,
        chartDir: join(dir, "chart"),
        env: { ...process.env, UNITTEST_EXIT: "1" },
      }),
    ).toThrow(/helm unittest --strict failed \(exit 1\)/);
  });

  it("fails when kubeconform reports an invalid manifest", () => {
    const dir = makeTempDir("chart-test-");
    const helmBin = fakeHelm(dir, join(dir, "calls.log"));
    const kubeconformBin = fakeKubeconform(dir);
    expect(() =>
      runChartTests({
        helmBin,
        kubeconformBin,
        chartDir: join(dir, "chart"),
        env: { ...process.env, KUBECONFORM_INVALID: "1" },
      }),
    ).toThrow(/kubeconform \(default\) failed schema validation: Valid=0, Invalid=1/);
  });

  it("fails when a negative guard case unexpectedly renders", () => {
    const dir = makeTempDir("chart-test-");
    const helmBin = fakeHelm(dir, join(dir, "calls.log"));
    const kubeconformBin = fakeKubeconform(dir);
    const chartDir = join(dir, "chart");
    expect(() =>
      runChartTests({
        helmBin,
        kubeconformBin,
        chartDir,
        env: { ...process.env, ALLOW_LATEST: "1" },
      }),
    ).toThrow(/expected helm template to fail for invalid image.tag=latest/);
  });

  it("regenerates golden snapshots with --update-snapshot", () => {
    const dir = makeTempDir("chart-test-");
    const log = join(dir, "calls.log");
    const helmBin = fakeHelm(dir, log);
    const chartDir = join(dir, "chart");
    updateGolden(chartDir, { helmBin });
    expect(readFileSync(log, "utf8").trim()).toBe(
      `unittest --update-snapshot ${chartDir}`,
    );
  });

  it("parses --update-golden and rejects unknown flags", () => {
    expect(parseArgs(["--update-golden"])).toEqual({ updateGolden: true, help: false });
    expect(() => parseArgs(["--bogus"])).toThrow(/unknown argument: --bogus/);
  });

  it("can be executed as a CLI and exits non-zero on failure", () => {
    const dir = makeTempDir("chart-test-");
    const helmBin = fakeHelm(dir, join(dir, "calls.log"));
    const kubeconformBin = fakeKubeconform(dir);
    expect(() =>
      execFileSync(process.execPath, ["scripts/chart-test.mjs"], {
        cwd: process.cwd(),
        env: { ...process.env, HELM_BIN: helmBin, KUBECONFORM_BIN: kubeconformBin, LINT_EXIT: "1" },
        stdio: "pipe",
      }),
    ).toThrow();
  });
});
