#!/usr/bin/env node
/**
 * Build the Hearth static demo bundle for GitHub Pages.
 *
 * Produces ./out/ : static HTML/CSS/JS with all demo pages prerendered from
 * the bundled demo dataset, asset URLs prefixed with BASE_PATH, a .nojekyll
 * marker, and a 404.html copy of index.html so deep links resolve on Pages.
 *
 * Usage:
 *   pnpm run build:static
 *   BASE_PATH=/my-repo pnpm run build:static
 *   pnpm run build:static --base-path=/my-repo
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

function normalizeBasePath(value) {
  const trimmed = (value ?? "").trim();
  if (!trimmed || trimmed === "/") return "";
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/+$/, "");
}

const argBase = process.argv.find((arg) => arg.startsWith("--base-path="))?.slice("--base-path=".length);
const requestedBase = argBase ?? process.env.BASE_PATH;
const basePath = normalizeBasePath(requestedBase || `/${pkg.name}`);

if (!requestedBase) {
  console.log(`[build:static] BASE_PATH not set; defaulting to /${pkg.name}`);
}

const env = {
  ...process.env,
  STATIC_EXPORT: "1",
  DEMO_MODE: "true",
  BASE_PATH: basePath,
  NEXT_TELEMETRY_DISABLED: "1",
};
// The demo build must never require (or accidentally connect to) a real
// database or auth secret; config.ts fills demo defaults when DEMO_MODE=true.
delete env.DATABASE_URL;
delete env.BETTER_AUTH_SECRET;
delete env.BETTER_AUTH_URL;
delete env.APP_URL;

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
if (!existsSync(nextBin)) {
  console.error("[build:static] Next.js binary not found. Run `pnpm install --frozen-lockfile` first.");
  process.exit(1);
}

console.log(`[build:static] Building static demo (basePath=${basePath || "/"})...`);

// `instant` is only valid while Cache Components are enabled; the static
// export turns them off (so prerendering is not forced to be deterministic),
// which makes Next reject the export. Strip it from the two layouts for the
// duration of the build and restore them afterwards.
const instantFiles = ["src/app/(app)/layout.tsx", "src/app/(app)/p/[propertySlug]/layout.tsx"];
const savedSources = new Map();
const restoreSources = () => {
  for (const [file, source] of savedSources) writeFileSync(file, source);
  savedSources.clear();
};
for (const rel of instantFiles) {
  const file = path.join(root, rel);
  if (!existsSync(file)) continue;
  const source = readFileSync(file, "utf8");
  if (!/^export const instant\s*=.*\n/m.test(source)) continue;
  savedSources.set(file, source);
  writeFileSync(file, source.replace(/^export const instant\s*=.*\n+/m, ""));
}
process.on("SIGINT", () => {
  restoreSources();
  process.exit(130);
});
process.on("SIGTERM", () => {
  restoreSources();
  process.exit(143);
});

let result;
try {
  result = spawnSync(process.execPath, [nextBin, "build"], {
    cwd: root,
    env,
    stdio: "inherit",
  });
} finally {
  restoreSources();
}

if (result.error) {
  console.error("[build:static] Failed to start Next.js build:", result.error);
  process.exit(1);
}
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const outDir = path.join(root, "out");
const indexHtml = path.join(outDir, "index.html");
if (!existsSync(indexHtml)) {
  console.error("[build:static] Build finished but out/index.html is missing.");
  process.exit(1);
}

// GitHub Pages serves files from _next/ only when Jekyll does not run.
const nojekyll = path.join(outDir, ".nojekyll");
if (!existsSync(nojekyll)) writeFileSync(nojekyll, "");

// Deep links: Pages falls back to 404.html for unknown paths. Serving the
// app shell there lets the client router handle subpath deep links.
copyFileSync(indexHtml, path.join(outDir, "404.html"));

console.log("");
console.log(`[build:static] Static demo built: ${outDir}`);
console.log(`[build:static] Base path: ${basePath || "/"}`);
console.log(
  `[build:static] Local preview: serve out/ at ${basePath || ""}/ (e.g. mkdir -p site${basePath} && cp -r out/. site${basePath}/ && pnpm dlx serve site).`,
);
