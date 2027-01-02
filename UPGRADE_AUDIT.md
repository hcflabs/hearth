# Hearth Upgrade Audit

Audit date: 2027-01-01 (PST) · Repository: `hcflabs/hearth` · Commit audited: `82ec7393cbf797dd51b33021ff384e23a0f65010562cd8ad328de9b5a9e46fd0` (`main`, branch `wt/t_8f917ae7`)

## Scope and method

Every dependency manifest, lockfile, CI workflow, container definition, Helm/chart file, and toolchain pin in the repository was inspected. Latest versions were taken from live package metadata on the audit date:

- npm: `npm view <pkg> version`, `npm outdated --json`, `npm audit --json` against `package.json` / `package-lock.json` (npm registry).
- GitHub Actions and CLI tools: `api.github.com/repos/<owner>/<repo>/releases/latest` and release lists.
- Base images: Docker Hub tags API (`node`, `postgres`, `nginxinc/nginx-unprivileged`, `docker/dockerfile`).
- Lifecycle/EOL: `endoflife.date` API and vendor announcements (Helm 3 EOL, nginx EOL).

Bump type is `patch` / `minor` / `major` relative to the concrete current version, `none` when already on the newest release, `n/a` for first-party versions and unpinned inputs. For npm, "Current" shows `declared range → resolved lockfile version`.

## Priority findings

| Priority | Component | Finding |
|---|---|---|
| High | Helm (`v3.22.2`) | Helm 3 reaches end of life 2027-02-10 (no more security patches); latest Helm is `v4.3.3` (major). Helm 4 supports `apiVersion: v2` charts unchanged, so the main risk is CLI/plugin compatibility (helm-unittest, ct). |
| High | Kubernetes validation target (`1.30.0`) | `1.30` went EOL 2025-07-15. `kubeconform` is validating manifests against an unsupported Kubernetes schema; latest is `1.38.0` (latest 1.30 patch `1.30.14`). |
| High | Node.js (`22.22.0` / `node:22.22-alpine`) | Node 22 EOL is 2027-04-30 (about four months out). Pinned runtime `22.22.0` is behind `22.24.0`; current active LTS is `26.15.1` (major upgrade). |
| High | `charts/hearth/values-prod.yaml` `image.tag` | Production overlay pins image `0.1.0` while `Chart.yaml` `appVersion` is `0.5.0` and `package.json` version is `0.1.0`; production would deploy an older image than the chart advertises. |
| High | `actions/setup-node@v4` (`ci.yml`) | CI uses the floating `v4` major (resolves `v4.4.0`), three majors behind `v7.2.0` which is already SHA-pinned in `deploy-pages.yml`. |
| Medium | npm advisories | `npm audit` reports 7 moderate, 0 high, 0 critical. Direct: `archiver@8.0.0`, `drizzle-kit@0.31.11`; transitive: `@esbuild-kit/core-utils`, `@esbuild-kit/esm-loader`, `esbuild`, `minimatch`, `readdir-glob`. |
| Medium | TypeScript / `@types/node` | TypeScript `5.9.3` → `7.1.2` (major); `@types/node` `22.20.8` → `26.6.12` (major; `22.20.8` is latest in the 22 line and matches Node 22). |
| Medium | `nginxinc/nginx-unprivileged:1.27-alpine` | nginx `1.27` EOL 2025-06-24; latest image tags are `1.30.6-alpine` (stable) / `1.31.7-alpine` (mainline). |
| Medium | Dockerfile `syntax=docker/dockerfile:1` | Floating major tag (currently resolves `1.29.0`). Pin the exact frontend tag or digest for reproducible builds. |
| Low | npm patch/minor updates | `pdfkit` 0.21.0→0.22.0 (minor, 0.x), `lucide-react` 1.97.0→1.98.0, `react-hook-form` 7.94.0→7.95.0, `@hookform/resolvers` 7.1.1→7.1.2, `shadcn` 4.24.1→4.24.2. |
| Low | `postgres:16-alpine` | Floating tag currently resolves `16.16-alpine`; PostgreSQL 16 is supported until 2028-11-09. Latest major is `19.0` (major bump, not required now). |

## 1. npm dependencies (`package.json` / `package-lock.json`)

Lockfile: `package-lock.json`, `lockfileVersion: 3`, 996 package entries (995 dependencies: 579 prod, 261 dev, 189 optional, 23 peer).

### 1.1 Production `dependencies` (34 direct)

| Component | Current (declared → resolved) | Latest | Bump | Risk note |
|---|---|---|---|---|
| `@base-ui/react` | `^1.10.0` → `1.10.0` | `1.10.0` | none | No audit finding. |
| `@hookform/resolvers` | `^7.1.1` → `7.1.1` | `7.1.2` | patch | No audit finding. |
| `@modelcontextprotocol/sdk` | `^1.32.3` → `1.32.3` | `1.32.3` | none | No audit finding. |
| `@tanstack/react-table` | `^9.3.8` → `9.3.8` | `9.3.8` | none | No audit finding. |
| `@types/pdfkit` | `^0.17.7` → `0.17.7` | `0.17.7` | none | Type-only package; no audit finding. |
| `ajv` | `^8.21.0` → `8.21.0` | `8.21.0` | none | No audit finding. |
| `ajv-formats` | `^3.0.1` → `3.0.1` | `3.0.1` | none | No audit finding. |
| `archiver` | `^8.0.0` → `8.0.0` | `8.0.0` | none | **Moderate advisories** via `readdir-glob` → `minimatch` (`GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4`). `npm audit` suggests fix via `archiver@7.0.1` (a downgrade) — verify patched 8.x or add a `minimatch` override. |
| `better-auth` | `^1.7.32` → `1.7.32` | `1.7.32` | none | No audit finding. |
| `class-variance-authority` | `^0.7.1` → `0.7.1` | `0.7.1` | none | No audit finding. |
| `cmdk` | `^1.1.1` → `1.1.1` | `1.1.1` | none | No audit finding. |
| `cn` | `^0.5.2` → `0.5.2` | `0.5.2` | none | No audit finding. |
| `date-fns` | `^4.4.0` → `4.4.0` | `4.4.0` | none | No audit finding. |
| `drizzle-orm` | `^0.45.4` → `0.45.4` | `0.45.4` | none | No audit finding. |
| `lucide-react` | `^1.97.0` → `1.97.0` | `1.98.0` | minor | No audit finding. |
| `next` | `16.5.3` (exact) → `16.5.3` | `16.5.3` | none | Current; framework is exact-pinned. |
| `next-themes` | `^0.4.6` → `0.4.6` | `0.4.6` | none | No audit finding. |
| `nodemailer` | `^11.4.1` → `11.4.1` | `11.4.1` | none | No audit finding. |
| `pdfkit` | `^0.21.0` → `0.21.0` | `0.22.0` | minor | 0.x minor may contain breaking changes; used for PDF exports (booklets, sitting instructions) — run PDF tests after bump. |
| `pg` | `^8.23.1` → `8.23.1` | `8.23.1` | none | No audit finding. |
| `pino` | `^10.4.0` → `10.4.0` | `10.4.0` | none | No audit finding. |
| `qrcode` | `^1.5.4` → `1.5.4` | `1.5.4` | none | No audit finding. |
| `react` | `19.3.1` (exact) → `19.3.1` | `19.3.1` | none | Current; exact-pinned. |
| `react-day-picker` | `^10.0.3` → `10.0.3` | `10.0.3` | none | No audit finding. |
| `react-dom` | `19.3.1` (exact) → `19.3.1` | `19.3.1` | none | Current; exact-pinned. |
| `react-hook-form` | `^7.94.0` → `7.94.0` | `7.95.0` | minor | No audit finding. |
| `recharts` | `^3.11.3` → `3.11.3` | `3.11.3` | none | No audit finding. |
| `shadcn` | `^4.24.1` → `4.24.1` | `4.24.2` | patch | CLI shipped as a production dependency; no audit finding. |
| `sharp` | `^0.35.6` → `0.35.6` | `0.35.6` | none | No audit finding. |
| `sonner` | `^2.0.8` → `2.0.8` | `2.0.8` | none | No audit finding. |
| `tsx` | `^4.23.18` → `4.23.18` | `4.23.18` | none | No audit finding. |
| `tw-animate-css` | `^1.5.0` → `1.5.0` | `1.5.0` | none | No audit finding. |
| `ulid` | `^3.0.2` → `3.0.2` | `3.0.2` | none | No audit finding. |
| `zod` | `^4.6.7` → `4.6.7` | `4.6.7` | none | No audit finding. |

### 1.2 Development `devDependencies` (14 direct)

| Component | Current (declared → resolved) | Latest | Bump | Risk note |
|---|---|---|---|---|
| `@electric-sql/pglite` | `^0.6.4` → `0.6.4` | `0.6.4` | none | No audit finding. |
| `@playwright/test` | `^1.66.1` → `1.66.1` | `1.66.1` | none | No audit finding. |
| `@tailwindcss/turbopack` | `4.3.5` (exact) → `4.3.5` | `4.3.5` | none | Current. |
| `@types/node` | `^22.20.8` → `22.20.8` | `26.6.12` | major | `22.20.8` is latest in the 22 line and matches the Node 22 runtime; upgrade only alongside Node 26. |
| `@types/pg` | `^8.23.1` → `8.23.1` | `8.23.1` | none | No audit finding. |
| `@types/react` | `^19` → `19.3.4` | `19.3.4` | none | Current. |
| `@types/react-dom` | `^19` → `19.3.0` | `19.3.0` | none | Current. |
| `drizzle-kit` | `^0.31.11` → `0.31.11` | `0.31.11` | none | **Moderate advisories** via `@esbuild-kit/esm-loader` → `@esbuild-kit/core-utils` → `esbuild<=0.24.2` (`GHSA-67mh-4wv8-2f99`). `npm audit` suggests `drizzle-kit@0.18.1` (downgrade); dev-time tooling only. |
| `eslint` | `^10` → `10.17.0` | `10.17.0` | none | Current. |
| `eslint-config-next` | `16.5.3` (exact) → `16.5.3` | `16.5.3` | none | Current; matches `next`. |
| `tailwindcss` | `4.3.5` (exact) → `4.3.5` | `4.3.5` | none | Current. |
| `typescript` | `^5` → `5.9.3` | `7.1.2` | major | `5.9.3` is latest in the 5.x line; TypeScript 7 is a major jump — verify Next/ESLint/Vitest toolchain compatibility before bumping. |
| `vite-tsconfig-paths` | `^6.1.1` → `6.1.1` | `6.1.1` | none | No audit finding. |
| `vitest` | `^5.1.2` → `5.1.2` | `5.1.2` | none | No audit finding. |

### 1.3 `npm audit` summary

| Severity | Count | Packages |
|---|---|---|
| high / critical | 0 / 0 | — |
| moderate | 7 | `@esbuild-kit/core-utils`, `@esbuild-kit/esm-loader`, `archiver` (direct), `drizzle-kit` (direct), `esbuild`, `minimatch`, `readdir-glob` |

Advisory IDs observed: `GHSA-67mh-4wv8-2f99` (`esbuild<=0.24.2`), `GHSA-g3hv-75wg-m249` and `GHSA-c859-jr93-m5j4` (`minimatch`). No low/info advisories.

## 2. GitHub Actions pins

Every `uses:` reference in `.github/workflows/`. `@vN` entries are floating majors; SHA entries are immutable with the resolved tag in a comment.

| Component / ref | Files (line) | Current | Latest | Bump | Risk note |
|---|---|---|---|---|---|
| `actions/checkout@v7` (floating major) | `ci.yml` 21, 58 | `v7.0.1` (resolves from `v7`) | `v7.0.1` | none | Current, but other workflows SHA-pin for supply-chain safety; pin `v7.0.1` SHA here too. |
| `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (`v7.0.1`) | `chart-ci.yaml` 52, 73; `deploy-pages.yml` 39, 79; `hearth-image.yml` 62, 84; `release.yaml` 72, 93, 161, 372 | `v7.0.1` | `v7.0.1` | none | Current and SHA-pinned. |
| `actions/setup-node@v4` (floating major) | `ci.yml` 61 | `v4.4.0` (resolves from `v4`) | `v7.2.0` | major | Three majors behind; `deploy-pages.yml` already uses `v7.2.0`. Upgrade with Node version bump. |
| `actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` (`v7.2.0`) | `deploy-pages.yml` 82 | `v7.2.0` | `v7.2.0` | none | Current and SHA-pinned. |
| `actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9` (`v6.1.0`) | `chart-ci.yaml` 76 | `v6.1.0` | `v6.1.0` | none | Current and SHA-pinned. |
| `azure/setup-helm@2f5e7bc67f1f9972ab16657bb795f36d8f04de0e` (`v5.1.0`) | `release.yaml` 98, 176, 378 | `v5.1.0` | `v5.1.0` | none | Current and SHA-pinned. |
| `actions/configure-pages@45bfe0192ca1faeb007ade9deae92b16b8254a0d` (`v6.0.0`) | `deploy-pages.yml` 108 | `v6.0.0` | `v6.0.0` | none | Current and SHA-pinned. |
| `actions/upload-pages-artifact@184611a949513b20f61dfa428290541c8711cfdf` (`v5.0.1`) | `deploy-pages.yml` 111 | `v5.0.1` | `v5.0.1` | none | Current and SHA-pinned. |
| `actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346` (`v5.0.1`) | `deploy-pages.yml` 125 | `v5.0.1` | `v5.0.1` | none | Current and SHA-pinned. |
| `docker/setup-buildx-action@f87e5991a6d7451dcb8d9637bfbc97413f497069` (`v4.4.1`) | `hearth-image.yml` 167 | `v4.4.1` | `v4.4.1` | none | Current and SHA-pinned. |
| `docker/login-action@8aa5831fb8d48d8f76594c7ddde61ae58019f550` (`v4.8.0`) | `hearth-image.yml` 171 | `v4.8.0` | `v4.8.0` | none | Current and SHA-pinned. |
| `docker/build-push-action@c3c9e263c25d99ce0380d002d59b67737d91b0dc` (`v7.4.0`) | `hearth-image.yml` 179 | `v7.4.0` | `v7.4.0` | none | Current and SHA-pinned. |
| `aquasecurity/trivy-action@ed142fd0673e97e23eac54620cfb913e5ce36c25` (`v0.36.0`) | `hearth-image.yml` 198 | `v0.36.0` | `v0.36.0` | none | Current and SHA-pinned. |

## 3. CI/CD tooling, runtime pins, and container images

| Component | Where pinned | Current | Latest | Bump | Risk note |
|---|---|---|---|---|---|
| Helm | `chart-ci.yaml` env; `release.yaml` 100, 178, 380; `scripts/install-chart-ci-tools.sh` 7 | `v3.22.2` | `v4.3.3` (latest 3.x is `v3.22.2`) | major | **Helm 3 EOL 2027-02-10** — no further security patches. Helm 4 runs `apiVersion: v2` charts unchanged, but CLI/plugin compatibility must be validated (`helm-unittest`, `ct`). |
| kubeconform | `chart-ci.yaml` env; `release.yaml` 105–106; `scripts/install-chart-ci-tools.sh` 9 | `v0.8.0` | `v0.8.0` | none | Current. |
| chart-testing (`ct`) | `chart-ci.yaml` env; `scripts/install-chart-ci-tools.sh` 11 | `v3.15.0` | `v3.15.0` | none | Current. |
| kind | `chart-ci.yaml` env; `scripts/install-chart-ci-tools.sh` 13 | `v0.33.0` | `v0.33.0` | none | Current; only used when Docker is available. |
| helm-unittest plugin | `chart-ci.yaml` env; `scripts/install-chart-ci-tools.sh` 15 | `v1.3.0` | `v1.3.0` | none | Current; re-verify against Helm 4 when upgrading. |
| yamllint | `scripts/install-chart-ci-tools.sh` 17 | `1.38.0` | `1.38.0` | none | Current. |
| yamale | `scripts/install-chart-ci-tools.sh` 18 | `6.1.0` | `6.1.0` | none | Current (last release 2025-11-20). |
| Python (chart-CI venv) | `scripts/install-chart-ci-tools.sh` 81 (`python3 -m venv`) | `3` (unpinned; runner-provided `python3`) | `3.14.11` | n/a (unpinned) | No version pin; yamllint/yamale install depends on whatever Python `ubuntu-latest` provides. Consider pinning via `actions/setup-python` or using `uv`. |
| Trivy CLI | `hearth-image.yml` 205 | `v0.77.0` | `v0.77.0` | none | Current; image scan fails on HIGH/CRITICAL. |
| Node.js runtime | `ci.yml` 63; `deploy-pages.yml` 84 (`setup-node`) | `22.22.0` | `22.24.0` (latest 22.x); `26.15.1` (latest LTS) | minor (within 22) / major to 26 | **Node 22 EOL 2027-04-30.** Upgrade to latest 22.x now and plan Node 26 (major) migration. |
| `node:22.22-alpine` image | `Dockerfile` 28, 35, 51 (deps, builder, runner) | `22.22.0-alpine` | `22.24.0-alpine` (22.x); latest major `26.15.1-alpine` | minor / major | Same Node 22 EOL risk; image tag is patch-exact but behind current 22.x patch line. |
| `postgres:16-alpine` image | `docker-compose.yml` 3; `ci.yml` 45; `deploy-pages.yml` 65 | `16-alpine` (resolves `16.16-alpine`) | `16.16-alpine` (latest 16.x); `19.0` latest major | none within 16 (floating tag); major to 19 | PostgreSQL 16 supported until 2028-11-09 (endoflife.date). No urgent action; 19 would be a major jump. |
| `nginxinc/nginx-unprivileged:1.27-alpine` (CI kind fixture) | `charts/hearth/ci/kind-values.yaml` 6 | `1.27-alpine` | `1.30.6-alpine` (stable) / `1.31.7-alpine` (mainline) | minor | **nginx 1.27 EOL 2025-06-24**; superseded branch, no security updates. CI fixture only but should be moved to a supported tag. |
| Dockerfile frontend syntax | `Dockerfile` 1 (`syntax=docker/dockerfile:1`) | `1` (resolves `1.29.0`) | `1.29.0` | none | Floating major tag; pin `docker/dockerfile:1.29.0` or a digest for reproducibility. |
| `ubuntu-latest` runner | all workflows (`runs-on`) | `ubuntu-latest` (GitHub label; Ubuntu 26.04 since Nov 2026) | `n/a` (rolling GitHub-managed label) | n/a | Not version-pinned; GitHub rolls runner images forward. Pin `ubuntu-26.04` if reproducibility is needed. |

### Unpinned inputs observed

| Input | Location | Current pin | Note |
|---|---|---|---|
| `npm` / `node --experimental-strip-types` | `Dockerfile` 32, `docker/entrypoint.sh` 8; workflows `npm ci` | bundled with Node 22.22.0 (not individually pinned) | npm version tracks the Node base image; no `packageManager` field in `package.json`. |
| Alpine packages (`libc6-compat`) | `Dockerfile` 30, 37, 54 | unpinned `apk add --no-cache` | Resolved from the `node:22.22-alpine` base at build time; `apk upgrade --no-cache` in runner also floats OS patches. |
| `gh` CLI and `jq` | `release.yaml` 221–252, 410 | runner-provided (not pinned) | Used only in the release workflow; behavior depends on `ubuntu-latest` preinstalled versions. |
| `kubectl` | `chart-ci.yaml` 106 | runner-provided (not pinned) | Used for the kind namespace setup; version tracks `ubuntu-latest`. |

## 4. First-party / contract versions in the repo

These are versioned artifacts in the repository that do not come from an external registry; "latest" is the latest in-repo/release value.

| Artifact | Location | Current | Latest / expected | Bump | Risk note |
|---|---|---|---|---|---|
| Application version | `package.json` 3 | `0.1.0` | `0.5.0` (chart `appVersion`) | minor | Mismatch with chart `appVersion` `0.5.0`; unclear whether app semver tracks chart releases. |
| Helm chart version | `charts/hearth/Chart.yaml` 5 | `0.5.0` | `0.5.0` (current release line) | n/a | Released via `chart-hearth-vX.Y.Z` tags; matches `appVersion`. |
| Helm chart `appVersion` | `charts/hearth/Chart.yaml` 6 | `0.5.0` | `0.5.0` | n/a | Matches chart `version`. |
| Production image tag | `charts/hearth/values-prod.yaml` 14 | `0.1.0` | `0.5.0` (chart `appVersion`) / digest | minor | **Stale pin:** production overlay would deploy image `0.1.0` while chart `appVersion` is `0.5.0`; replace with `0.5.0` or an immutable digest. |
| Share-booklet schema version | `src/server/validation/share-booklet.ts` 14 | `1` | `1` | n/a | Application contract version; format documented in `docs/share-booklet-schema.md`. |
| Share-booklet redaction policy version | `src/server/validation/share-booklet.ts` 15 | `1` | `1` | n/a | Application contract version. |
| JSON Schema draft | `charts/hearth/values.schema.json` 2; `docs/schemas/share-booklet.v1.schema.json` 2 | `draft-07` | `draft-07` (latest JSON Schema is 2020-12) | n/a | Tooling (`ajv` 8.21.0) supports draft-07; no action required unless new schema features are needed. |
| Helm chart `apiVersion` | `charts/hearth/Chart.yaml` 1 | `v2` | `v2` (supported by Helm 3 and Helm 4; charts v3 experimental) | n/a | No chart-format change needed for Helm 4. |
| Drizzle migration metadata format | `drizzle/meta/_journal.json`, `drizzle/meta/*_snapshot.json` | `version: "7"` | tied to `drizzle-kit` `0.31.11` | n/a | Regenerated by `drizzle-kit`; re-check snapshot format if `drizzle-kit` is upgraded. |
| MCP protocol revision | `tests/integration/mcp-stdio.test.ts` 19 | `2025-11-25` | tied to `@modelcontextprotocol/sdk` 1.32.3 | n/a | Protocol revision pinned in test; update only with SDK upgrade. |
| Design-system export schema | `.impeccable/design.json` 2 | `schemaVersion: 2` | not externally versioned (tool export) | n/a | No upgrade target tracked in repo. |

## 5. Coverage checklist

### Dependency manifests and lockfiles
- `package.json` — parsed; 48 direct dependencies (34 prod, 14 dev) inventoried.
- `package-lock.json` — parsed; `lockfileVersion: 3`, 996 entries, direct resolved versions recorded.
- No other manifests exist in this repo: no `pyproject.toml`, `requirements*.txt`, `poetry.lock`, `go.mod`/`go.sum`, `Cargo.toml`/`Cargo.lock`, `pom.xml`, `Gemfile`/`Gemfile.lock`, or `composer.json`.

### CI/CD definitions
- `.github/workflows/ci.yml` — all `uses:` and service image pins captured.
- `.github/workflows/chart-ci.yaml` — env tool pins and `uses:` captures.
- `.github/workflows/deploy-pages.yml` — `uses:`, service image, Node version captured.
- `.github/workflows/hearth-image.yml` — Docker/Trivy actions, Trivy version, image build captured.
- `.github/workflows/release.yaml` — checkout/setup-helm pins, Helm/kubeconform/K8s target captured.
- No `.gitlab-ci.yml`, `Jenkinsfile`, CircleCI, Azure Pipelines, Buildkite, or Travis config present.

### Container and toolchain definitions
- `Dockerfile` — 3 `FROM node:22.22-alpine` stages, `syntax=docker/dockerfile:1` captured.
- `docker-compose.yml` — `postgres:16-alpine` captured.
- `docker/entrypoint.sh` — no version pins (Node 22 experimental strip-types flags; runtime-version dependent).
- `docker/initdb/01-test-db.sql` — no version pins.
- `Makefile` — invokes `helm`, `ct`, `kind`; no additional pins beyond the workflow/install-script versions.
- `scripts/install-chart-ci-tools.sh` — Helm, kubeconform, ct, kind, helm-unittest, yamllint, yamale, python3 pins captured.
- `scripts/chart-test.mjs` — `DEFAULT_KUBERNETES_VERSION = "1.30.0"` captured.
- `scripts/chart-release.mjs`, `scripts/chart-publish.mjs`, `scripts/chart-smoke.mjs`, `scripts/build-static.mjs`, `scripts/ci-changes.mjs`, `scripts/backup.sh`, `scripts/mcp_smoke.sh` — no additional version pins.
- No `.nvmrc`, `.node-version`, `.tool-versions`, `.python-version`, `.ruby-version`, `rust-toolchain`, or `.pre-commit-config.yaml` exist.

### Helm chart files
- `charts/hearth/Chart.yaml` — chart `version: 0.5.0`, `appVersion: "0.5.0"`, `apiVersion: v2` captured.
- `charts/hearth/values.yaml` — image tag defaults to `.Chart.AppVersion` (no literal pin).
- `charts/hearth/values-prod.yaml` — `image.tag: "0.1.0"` captured.
- `charts/hearth/ci/kind-values.yaml` — `nginxinc/nginx-unprivileged:1.27-alpine` captured.
- `charts/hearth/values.schema.json` — JSON Schema draft-07 captured.
- `charts/hearth/tests/ct/config.yaml`, `chart_schema.yaml`, `lintconf.yaml` — no version pins (tooling versions captured from `chart-ci.yaml` / install script).
- Chart templates and golden snapshots (`charts/hearth/tests/__snapshot__/render_test.yaml.snap`) — no external dependency/version pins; fixture versions (`0.0.0`, `1.2.3`) are test inputs, not operational pins.

### Other versioned configuration
- `components.json` — shadcn schema URL, no version pin.
- `eslint.config.mjs`, `postcss.config.mjs`, `vitest.config.mts`, `tsconfig.json`, `drizzle.config.ts`, `next.config.ts` — no tool version pins (versions come from `package.json`/lockfile).
- `.impeccable/design.json` — `schemaVersion: 2` captured.
- `drizzle/meta/_journal.json` and snapshots — metadata format `7` captured.
- `src/server/validation/share-booklet.ts` — schema/redaction policy versions captured.
- `tests/integration/mcp-stdio.test.ts` — MCP protocol revision `2025-11-25` captured.
- Documentation references (`docs/self-hosting.md`, `docs/release-automation.md`, `docs/superpowers/**`) repeat some operational versions (`postgres:16-alpine`, `node:22-alpine`, `kubeconform -kubernetes-version 1.30.0`, action SHAs); they are documentation, not pin sources, and are already represented by the workflow/toolchain rows above.
