import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  chartRef,
  expectedTag,
  isLocalRegistry,
  normalizeRegistry,
  publishChart,
  tgzContentDigest,
  verifyReleaseTag,
} from "../../scripts/chart-publish.mjs";

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function octal(value: number, width: number): string {
  return `${value.toString(8).padStart(width - 1, "0")}\0`;
}

/** Build a minimal USTAR tarball entry (regular file or PAX header). */
function tarHeader(name: string, size: number, { type = "0", mtime = 1 } = {}): Buffer {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, Math.min(100, Buffer.byteLength(name)), "utf8");
  header.write(octal(0o644, 8), 100, 8, "ascii");
  header.write(octal(0, 8), 108, 8, "ascii");
  header.write(octal(0, 8), 116, 8, "ascii");
  header.write(octal(size, 12), 124, 12, "ascii");
  header.write(octal(mtime, 12), 136, 12, "ascii");
  header.write("        ", 148, 8, "ascii");
  header.write(type, 156, 1, "ascii");
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");
  let checksum = 0;
  for (const byte of header) checksum += byte;
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return header;
}

function tarEntry(name: string, content: string | Buffer, options: { type?: string; mtime?: number } = {}) {
  const data = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512, 0);
  return Buffer.concat([tarHeader(name, data.length, options), data, padding]);
}

function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let length = String(body.length).length + body.length;
  length = String(length).length + body.length;
  return `${length}${body}`;
}

function makeTgz(files: Record<string, string>, { mtime = 1, pax = false } = {}): string {
  const chunks: Buffer[] = [];
  for (const [path, content] of Object.entries(files)) {
    if (pax) {
      const record = paxRecord("path", path);
      chunks.push(tarEntry("PaxHeaders.0/entry", record, { type: "x", mtime }));
      chunks.push(tarEntry(path.slice(-20), content, { mtime }));
    } else {
      chunks.push(tarEntry(path, content, { mtime }));
    }
  }
  chunks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(chunks), { level: 6 }).toString("base64");
}

function writeTgz(dir: string, filename: string, base64: string): string {
  const target = join(dir, filename);
  writeFileSync(target, Buffer.from(base64, "base64"));
  return target;
}

function chartFiles(version: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    "hearth/Chart.yaml": `apiVersion: v2\nname: hearth\nversion: ${version}\nappVersion: "${version}"\n`,
    "hearth/values.yaml": "replicaCount: 1\n",
    "hearth/templates/deployment.yaml": "apiVersion: apps/v1\nkind: Deployment\n",
    ...extra,
  };
}

function initRepo({ version = "0.2.0", tag = true }: { version?: string; tag?: boolean } = {}): string {
  const dir = tempDir("chart-publish-repo-");
  const git = (args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  git(["init", "-q", "-b", "main"]);
  git(["config", "user.name", "Chart Publish Test"]);
  git(["config", "user.email", "chart-publish@example.test"]);
  mkdirSync(join(dir, "charts", "hearth"), { recursive: true });
  writeFileSync(
    join(dir, "charts", "hearth", "Chart.yaml"),
    `apiVersion: v2\nname: hearth\ndescription: test\nversion: ${version}\nappVersion: "${version}"\n`,
  );
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "chore: bootstrap chart"]);
  if (tag) git(["tag", "-a", `chart-hearth-v${version}`, "-m", "baseline"]);
  return dir;
}

function fakeHelm(env: Record<string, string>): string {
  const dir = tempDir("chart-publish-bin-");
  const script = `#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const args = process.argv.slice(2);
const cmd = args[0];
function fail(message) { process.stderr.write(message + "\\n"); process.exit(1); }
function readChart(chartRoot) {
  const text = fs.readFileSync(path.join(chartRoot, "Chart.yaml"), "utf8");
  const name = /^name:\\s*"?([^"\\n]+?)"?\\s*$/m.exec(text)[1].trim();
  const version = /^version:\\s*"?([^"\\n]+?)"?\\s*$/m.exec(text)[1].trim();
  return { name, version };
}
if (cmd === "package") {
  const chartRoot = args[1];
  const dest = args[args.indexOf("--destination") + 1];
  const { name, version } = readChart(chartRoot);
  fs.mkdirSync(dest, { recursive: true });
  fs.copyFileSync(process.env.FAKE_PACKAGE_TGZ, path.join(dest, name + "-" + version + ".tgz"));
  process.exit(0);
}
if (cmd === "pull") {
  const ref = args[1];
  const version = args[args.indexOf("--version") + 1];
  const dest = args[args.indexOf("--destination") + 1];
  if (process.env.FAKE_HELM_FAIL_PULL) fail(process.env.FAKE_HELM_FAIL_PULL);
  const name = ref.split("/").pop();
  const src = path.join(process.env.FAKE_REGISTRY_DIR, name, version + ".tgz");
  if (!fs.existsSync(src)) fail('Error: pull chart "' + ref + '": not found: manifest unknown');
  fs.mkdirSync(dest, { recursive: true });
  fs.copyFileSync(src, path.join(dest, name + "-" + version + ".tgz"));
  process.exit(0);
}
if (cmd === "push") {
  if (process.env.FAKE_HELM_FAIL_PUSH) fail(process.env.FAKE_HELM_FAIL_PUSH);
  const tgz = args[1];
  const match = /^(.+)-(\\d+\\.\\d+\\.\\d+)\\.tgz$/.exec(path.basename(tgz));
  if (!match) fail("unexpected tgz name " + tgz);
  const dir = path.join(process.env.FAKE_REGISTRY_DIR, match[1]);
  fs.mkdirSync(dir, { recursive: true });
  const src = process.env.FAKE_PUSH_SOURCE || tgz;
  fs.copyFileSync(src, path.join(dir, match[2] + ".tgz"));
  process.exit(0);
}
fail("unsupported fake helm command: " + args.join(" "));
`;
  const bin = join(dir, "helm");
  writeFileSync(bin, script);
  chmodSync(bin, 0o755);
  // Store env defaults for the test helpers.
  Object.assign(env, { FAKE_PACKAGE_TGZ: env.FAKE_PACKAGE_TGZ ?? "" });
  return bin;
}

describe("tgzContentDigest", () => {
  it("ignores mtime and gzip differences", () => {
    const dir = tempDir("chart-digest-");
    const a = writeTgz(dir, "a.tgz", makeTgz(chartFiles("0.2.0"), { mtime: 1 }));
    const b = writeTgz(dir, "b.tgz", makeTgz(chartFiles("0.2.0"), { mtime: 123456 }));
    expect(tgzContentDigest(a)).toBe(tgzContentDigest(b));
  });

  it("changes when file content changes", () => {
    const dir = tempDir("chart-digest-");
    const a = writeTgz(dir, "a.tgz", makeTgz(chartFiles("0.2.0")));
    const b = writeTgz(
      dir,
      "b.tgz",
      makeTgz(chartFiles("0.2.0", { "hearth/values.yaml": "replicaCount: 3\n" })),
    );
    expect(tgzContentDigest(a)).not.toBe(tgzContentDigest(b));
  });

  it("reads PAX extended header paths produced by Go tar", () => {
    const dir = tempDir("chart-digest-");
    const plain = writeTgz(dir, "plain.tgz", makeTgz(chartFiles("0.2.0")));
    const pax = writeTgz(dir, "pax.tgz", makeTgz(chartFiles("0.2.0"), { pax: true }));
    expect(tgzContentDigest(pax)).toBe(tgzContentDigest(plain));
  });

  it("rejects non-gzip input", () => {
    const dir = tempDir("chart-digest-");
    const file = join(dir, "bad.tgz");
    writeFileSync(file, "not a tarball");
    expect(() => tgzContentDigest(file)).toThrow(/not a gzip archive/);
  });
});

describe("registry and tag helpers", () => {
  it("normalizes and validates OCI registry URLs", () => {
    expect(normalizeRegistry("oci://ghcr.io/hcflabs/charts/")).toBe("oci://ghcr.io/hcflabs/charts");
    expect(chartRef("oci://ghcr.io/hcflabs/charts", "hearth")).toBe(
      "oci://ghcr.io/hcflabs/charts/hearth",
    );
    expect(() => normalizeRegistry("https://ghcr.io/hcflabs/charts")).toThrow(/invalid OCI registry/);
    expect(() => normalizeRegistry("oci://ghcr.io")).toThrow(/invalid OCI registry/);
  });

  it("detects loopback registries for plain HTTP", () => {
    expect(isLocalRegistry("oci://127.0.0.1:5055/hcflabs/charts")).toBe(true);
    expect(isLocalRegistry("oci://localhost:5000/charts")).toBe(true);
    expect(isLocalRegistry("oci://ghcr.io/hcflabs/charts")).toBe(false);
  });

  it("requires the release tag to match and point at HEAD", () => {
    const repo = initRepo();
    expect(expectedTag("hearth", "0.2.0")).toBe("chart-hearth-v0.2.0");
    expect(
      verifyReleaseTag({ tag: "chart-hearth-v0.2.0", name: "hearth", version: "0.2.0", cwd: repo })?.tag,
    ).toBe("chart-hearth-v0.2.0");
    expect(() =>
      verifyReleaseTag({ tag: "chart-hearth-v0.3.0", name: "hearth", version: "0.2.0", cwd: repo }),
    ).toThrow(/does not match Chart.yaml version/);
    expect(() =>
      verifyReleaseTag({ tag: "chart-hearth-v0.2.0", name: "hearth", version: "0.3.0", cwd: repo }),
    ).toThrow(/does not match Chart.yaml version/);
    expect(() =>
      verifyReleaseTag({ tag: "chart-hearth-v0.9.0", name: "hearth", version: "0.9.0", cwd: repo }),
    ).toThrow(/does not exist/);
  });

  it("rejects a tag that does not point at HEAD", () => {
    const repo = initRepo();
    writeFileSync(join(repo, "README.md"), "next\n");
    execFileSync("git", ["add", "-A"], { cwd: repo });
    execFileSync("git", ["commit", "-q", "-m", "docs: change"], { cwd: repo });
    expect(() =>
      verifyReleaseTag({ tag: "chart-hearth-v0.2.0", name: "hearth", version: "0.2.0", cwd: repo }),
    ).toThrow(/points at .* not HEAD/);
  });
});

describe("publishChart", () => {
  function setupPublish() {
    const repo = initRepo();
    const registry = tempDir("chart-publish-registry-");
    const packageTgz = writeTgz(tempDir("chart-publish-pkg-"), "pkg.tgz", makeTgz(chartFiles("0.2.0")));
    const env: Record<string, string> = {
      FAKE_REGISTRY_DIR: registry,
      FAKE_PACKAGE_TGZ: packageTgz,
    };
    const helmBin = fakeHelm(env);
    const options = {
      chartDir: "charts/hearth",
      registry: "oci://ghcr.io/hcflabs/charts",
      distDir: "dist/chart",
      tag: "chart-hearth-v0.2.0",
      cwd: repo,
      helmBin,
    };
    return { repo, registry, packageTgz, env, helmBin, options };
  }

  function withEnv<T>(env: Record<string, string>, fn: () => T): T {
    const previous: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(env)) {
      previous[key] = process.env[key];
      process.env[key] = value;
    }
    try {
      return fn();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  it("pushes a new chart version and verifies it by pulling it back", () => {
    const { registry, env, options } = setupPublish();
    const result = withEnv(env, () => publishChart(options));
    expect(result.status).toBe("published");
    expect(result.ref).toBe("oci://ghcr.io/hcflabs/charts/hearth");
    expect(result.version).toBe("0.2.0");
    const stored = join(registry, "hearth", "0.2.0.tgz");
    expect(existsSync(stored)).toBe(true);
    expect(tgzContentDigest(stored)).toBe(result.digest);
  });

  it("is idempotent when the same chart content is already published", () => {
    const { registry, env, options } = setupPublish();
    withEnv(env, () => publishChart(options));
    const second = withEnv(env, () => publishChart(options));
    expect(second.status).toBe("already-published");
    expect(second.digest).toBe(tgzContentDigest(join(registry, "hearth", "0.2.0.tgz")));
  });

  it("fails loudly when the version exists with different content", () => {
    const { repo, registry, env, options } = setupPublish();
    withEnv(env, () => publishChart(options));
    const altTgz = writeTgz(
      tempDir("chart-publish-alt-"),
      "alt.tgz",
      makeTgz(chartFiles("0.2.0", { "hearth/EXTRA.txt": "different\n" })),
    );
    expect(() =>
      withEnv({ ...env, FAKE_PACKAGE_TGZ: altTgz }, () => publishChart(options)),
    ).toThrow(/already exists .* with different content/);
    // Stored artifact was not overwritten.
    expect(tgzContentDigest(join(registry, "hearth", "0.2.0.tgz"))).not.toBe(tgzContentDigest(altTgz));
    expect(existsSync(join(repo, "dist/chart/hearth-0.2.0.tgz"))).toBe(true);
  });

  it("fails loudly on registry authentication errors instead of treating them as missing", () => {
    const { env, options } = setupPublish();
    expect(() =>
      withEnv({ ...env, FAKE_HELM_FAIL_PULL: "failed to pull chart: unauthorized: authentication required" }, () =>
        publishChart(options),
      ),
    ).toThrow(/unauthorized/);
  });

  it("fails when the pushed artifact does not match the local package", () => {
    const { env, options } = setupPublish();
    const wrongTgz = writeTgz(
      tempDir("chart-publish-wrong-"),
      "wrong.tgz",
      makeTgz(chartFiles("0.2.0", { "hearth/values.yaml": "replicaCount: 9\n" })),
    );
    expect(() =>
      withEnv({ ...env, FAKE_PUSH_SOURCE: wrongTgz }, () => publishChart(options)),
    ).toThrow(/content digest mismatch after push/);
  });

  it("refuses to publish when the release tag is missing", () => {
    const repo = initRepo({ tag: false });
    const env: Record<string, string> = {
      FAKE_REGISTRY_DIR: tempDir("chart-publish-registry-"),
      FAKE_PACKAGE_TGZ: writeTgz(tempDir("chart-publish-pkg-"), "pkg.tgz", makeTgz(chartFiles("0.2.0"))),
    };
    const helmBin = fakeHelm(env);
    expect(() =>
      withEnv(env, () =>
        publishChart({
          chartDir: "charts/hearth",
          registry: "oci://ghcr.io/hcflabs/charts",
          distDir: "dist/chart",
          tag: "chart-hearth-v0.2.0",
          cwd: repo,
          helmBin,
        }),
      ),
    ).toThrow(/does not exist; refusing to publish an untagged chart/);
  });
});
