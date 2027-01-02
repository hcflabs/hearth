# Hearth Dependency Upgrade Report

Date: 2027-01-01 · Card: `t_f4a12309` · Basis: `UPGRADE_AUDIT.md` (PR #120 / audit card `t_8f917ae7`)

Scope of this card is the npm application dependency manifest (`package.json` / `package-lock.json`). CI workflow, action, and container image pins are handled by card `t_3597a7e6`.

## Applied upgrades

| Package | Previous | New | Type |
|---|---|---|---|
| `@hookform/resolvers` | `^7.1.1` | upgraded to `7.1.2`, then removed as unused | patch |
| `lucide-react` | `^1.97.0` | `^1.98.0` | minor |
| `pdfkit` | `^0.21.0` | `^0.22.0` | minor (0.x) |
| `react-hook-form` | `^7.94.0` | upgraded to `7.95.0`, then removed as unused | minor |
| `shadcn` | `^4.24.1` | `^4.24.2` | patch |
| `typescript` | `^5` (`5.9.3`) | `^6.0.3` | major |
| `@types/node` | `^22.20.8` | `^26.6.12` | major |

All other direct dependencies were already on the latest release reported by the audit (`next@16.5.3`, `react@19.3.1`, `react-dom@19.3.1`, `eslint-config-next@16.5.3`, `tailwindcss@4.3.5`, `@tailwindcss/turbopack@4.3.5`, `vitest@5.1.2`, `better-auth@1.7.32`, `drizzle-orm@0.45.4`, etc.).

`package-lock.json` was regenerated with `npm install` / `npm uninstall` only.

## Removed unused dependencies

Verified by scanning `src/`, `tests/`, and `scripts/` imports:

- `react-hook-form`
- `@hookform/resolvers`
- `next-themes` (the app uses its own `src/components/theme-provider.tsx`)
- `vite-tsconfig-paths` (Vitest uses the built-in `resolve.tsconfigPaths` option)

`@playwright/test` is retained because the `test:e2e` npm script invokes its CLI, even though `tests/e2e` has not been added yet.

## Deferred upgrades

- **TypeScript `7.1.2` (major) — deferred.** `eslint-config-next@16.5.3` declares `peerDependencies.typescript: ">=4.8.4 <6.1.0"`, and its bundled `typescript-eslint` throws at startup on TypeScript 7 (`typescript-eslint does not support TS 7.0`). TypeScript `6.0.3` is the newest release inside the supported peer range and passes typecheck, lint, build, and the full test suite. Follow-up: move to TypeScript 7 once `eslint-config-next` / `typescript-eslint` support it.
- **Moderate npm advisories remain (no high/critical).** `npm audit` reports 7 moderate findings from the newest available versions of two direct dev/build dependencies:
  - `archiver@8.0.0` → `readdir-glob` → `minimatch` (`GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4`). `npm audit fix --force` would downgrade to `archiver@7.0.1`; not forced.
  - `drizzle-kit@0.31.11` → `@esbuild-kit/esm-loader` → `@esbuild-kit/core-utils` → `esbuild<=0.24.2` (`GHSA-67mh-4wv8-2f99`). `npm audit fix --force` would downgrade to `drizzle-kit@0.18.1`; not forced.
  - Follow-up: adopt patched transitive versions via upstream releases (or a tested `overrides` entry) once the tool authors publish them.

## Verification

Run in the card worktree against local Postgres 16 (`hearth_test`):

- `npm run lint` — pass
- `npm run typecheck` — pass
- `npm run db:migrate` — pass
- `npm test` — 88 files / 740 tests pass
- `npm run build` — pass

Out of scope for this card: Helm 4, Kubernetes 1.38 validation target, Node 26 runtime/CI base images, `actions/setup-node`, nginx fixture image, Dockerfile syntax pin, and the `values-prod.yaml` image tag mismatch — covered by `t_3597a7e6` / release follow-up.
