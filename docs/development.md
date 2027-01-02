# Development guide

This guide covers repository layout, local checks, and the static demo build.
For local setup, see the [README](../README.md#quick-start); for production
deployment, see [Self-hosting and operations](self-hosting.md).

## Project layout

- `src/app` — App Router pages and route handlers (`/api/v1`, `/api/auth`,
  `/api/health`)
- `src/server` — config, database client and schema, auth, services, storage
- `src/components` — UI components (shadcn/ui primitives + Hearth screens)
- `drizzle` — SQL migrations
- `tests` — unit and integration suites
- `charts/hearth` — Helm chart for Kubernetes deployments
- `docs/superpowers` — design spec, data-model reference specs, and historical records

Contributors and coding agents should read [`AGENTS.md`](../AGENTS.md) for the
project's architecture and security conventions.

### Unified lists and filters

Top-level list routes (`/inventory`, `/projects`, `/rooms`, `/metrics`,
`/datasets`) show all objects the actor can access, with owning-place metadata.
Inventory and Projects add optional `?place=<property-slug>` and
`?room=<roomId>` narrowing handled by `src/lib/place-filter.ts` and
`src/components/list/place-room-filter-bar.tsx`; legacy `/p/<slug>/inventory`
and `/p/<slug>/projects` URLs redirect to the unified lists with `?place=`.
The sidebar groups are defined in `src/components/nav.ts`
(`visibleNavGroups`: EVERYTHING / PLACES / ADMIN). Sitting instructions are a
top-level destination at `/sitting-instructions`, reachable from the sidebar
and the Pets page header; per-pet notes appear on the pet detail page as
supplementary notes. See the
[design spec](superpowers/specs/2026-12-30-hearth-design.md#ui-navigation-and-data-presentation)
for the shipped behaviour and states.

## Tests and checks

```bash
npm run lint
npm run typecheck
npm run db:migrate      # against the configured DATABASE_URL
npm test                # unit + integration (needs Postgres on 5432)
npm run build
```

Integration tests expect
`postgresql://hearth:***@localhost:5432/hearth_test` (created by
`docker compose up -d db`). Docker acceptance checks:

```bash
docker compose config >/dev/null
docker build -t hearth:test .
```

Chart changes additionally require:

```bash
node scripts/chart-test.mjs              # unittest snapshots first, lint, kubeconform, guards
node scripts/chart-test.mjs --update-golden  # after changing charts/** values or templates
```

When `charts/**` values or templates change, regenerate and commit
`charts/hearth/tests/__snapshot__/*.snap` in the same PR; `chart-test` fails
fast with an actionable hint if the snapshots are stale.

## Static demo build

The live demo at <https://hcflabs.github.io/hearth/> is a static build served
from GitHub Pages. It runs on bundled mock/demo data — no server, database, or
sign-in is needed — and edits reset on reload.

### Run the demo locally

```bash
BASE_PATH=/hearth npm run build:static
mkdir -p site/hearth && cp -r out/. site/hearth/
npx serve site        # http://localhost:3000/hearth/
```

The deployable site is written to `out/` (`out/index.html`, `out/_next/`,
pre-rendered pages, `out/.nojekyll`, and `out/404.html` for deep-link
fallback). `BASE_PATH` defaults to `/<package name>` (`/hearth`) and must match
the repository name for a GitHub Pages project site. The build needs no
`DATABASE_URL` or auth secret; API calls are answered in the browser from
sample data. The workflow at `.github/workflows/deploy-pages.yml` triggers on
every push to `main` and uses `scripts/ci-changes.mjs` to classify the diff:
it rebuilds and deploys the demo when app source, assets, build configuration,
scripts, or the workflow changed, and reports a terminal skipped state for
documentation-only pushes. It can also be run manually with `workflow_dispatch`.

## Release and chart automation

- [Release automation](release-automation.md) documents chart versioning,
  release tags, and publication.
- [`charts/hearth/README.md`](../charts/hearth/README.md) documents installing
  the Helm chart from `oci://ghcr.io/hcflabs/charts/hearth`.
- The design rationale lives under [`docs/superpowers/`](superpowers/), with
  the design spec as the entry point.

## Dependency holds

Two dependency upgrades are intentionally deferred; do not force them:

- **TypeScript 7** is blocked by `eslint-config-next` (`peerDependencies.typescript`
  is `>=4.8.4 <6.1.0`) and its bundled `typescript-eslint`, which throws at
  startup on TypeScript 7. The project stays on TypeScript 6 until those
  packages support TypeScript 7.
- **Moderate npm advisories** remain (no high/critical) from `archiver`
  (`readdir-glob` → `minimatch`) and `drizzle-kit` (`@esbuild-kit/*` → `esbuild`).
  `npm audit fix --force` would downgrade both to older major versions, so it
  must not be used; wait for patched upstream releases or a tested `overrides`
  entry.
