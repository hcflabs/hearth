<div align="center">

# Hearth

**A self-hosted household operations hub — inventory, projects, metrics, and datasets in one place.**

[![CI](https://github.com/hcflabs/hearth/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hcflabs/hearth/actions/workflows/ci.yml)
[![Deploy demo](https://github.com/hcflabs/hearth/actions/workflows/deploy-pages.yml/badge.svg?branch=main)](https://github.com/hcflabs/hearth/actions/workflows/deploy-pages.yml)
[![Hearth Image](https://github.com/hcflabs/hearth/actions/workflows/hearth-image.yml/badge.svg?branch=main)](https://github.com/hcflabs/hearth/actions/workflows/hearth-image.yml)
[![Release](https://img.shields.io/github/v/release/hcflabs/hearth?display_name=tag&sort=semver)](https://github.com/hcflabs/hearth/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-5b7c5a.svg)](LICENSE)

[![Next.js 16](https://img.shields.io/badge/Next.js-16-111111?logo=nextdotjs)](https://nextjs.org/)
[![TypeScript 6](https://img.shields.io/badge/TypeScript-6-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js 22](https://img.shields.io/badge/Node.js-22-3c873a?logo=nodedotjs&logoColor=white)](https://nodejs.org/)

[Live demo](https://hcflabs.github.io/hearth/) · [Self-hosting](docs/self-hosting.md) · [Documentation](#documentation) · [MCP server](docs/mcp-server.md) · [Helm chart](charts/hearth/README.md)

<img src="docs/screenshots/home-overview.jpg" alt="Hearth portfolio overview with grouped Household and Admin sidebar navigation, summary cards, attention alerts, and recent activity" width="900" />

<sub>Portfolio overview — every place in one calm view, with grouped navigation and no property switcher.</sub>

</div>

## Features

- **Inventory** — items, locations, categories, custom fields, photographs,
  receipts, and manuals; QR asset labels; warranty, expiry, and maintenance
  alerts; loan tracking; and printable valuation/insurance reports.
- **See everything first** — Inventory, Projects, Rooms, Metrics, and Datasets
  list every object across the places you can access, with ownership shown on
  each row or card. Optional Place and Room filters let you zoom in without
  hiding the rest of the sidebar's stable navigation.
- **Maintenance** — recurring maintenance plans with intervals, instructions,
  due dates, and a completion log.
- **Projects** — projects with status, priority, budget, tasks, assignees, and
  tracked expenses against budget.
- **Metrics and datasets** — typed metric readings with charts and summaries,
  plus user-defined datasets with typed columns and rows.
- **Multi-user and multi-property** — individual accounts, configurable OAuth
  providers, invitations, per-property access, and an audit trail.
- **Import, export, and integrations** — dry-run CSV/JSON imports with
  previews, property export bundles, scoped API tokens, and a scope-gated [MCP
  server](docs/mcp-server.md) for local AI clients.
- **Private by default** — self-hosted with PostgreSQL 16, local upload
  storage, and no third-party services required.

## Screenshots

| Inventory | Projects | Datasets |
| :---: | :---: | :---: |
| ![Hearth unified inventory table showing all items across places with Place and Room columns, status, conditions, values, and warranty status](docs/screenshots/inventory.jpg) | ![Hearth unified projects list across places showing place badges, room tags, budgets, task status, and progress](docs/screenshots/projects.jpg) | ![Hearth dataset detail with typed columns and rows](docs/screenshots/dataset-detail.jpg) |

The Place and Room filter bar sits above Inventory and Projects: everything is
listed by default, and you can narrow to a place or room with removable chips.
See the [design spec](docs/superpowers/specs/2026-12-30-hearth-design.md#ui-navigation-and-data-presentation)
for states, responsive behaviour, and accessibility notes.

## Quick start

Requirements: Node.js 22, npm 10, and a reachable PostgreSQL 16 database.

```bash
cp .env.example .env          # set DATABASE_URL and BETTER_AUTH_SECRET
npm ci
docker compose up -d db       # or run any Postgres 16 you prefer
npm run db:migrate
npm run dev                   # http://localhost:3000
```

Set `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` before the first start
to create the bootstrap admin account. Thereafter manage people in
**Admin → Users** and invitations in **Admin → Invitations**; keep
`ALLOW_SIGNUP=false` for a private instance. See
[First-admin bootstrap](docs/self-hosting.md#first-admin-bootstrap) for
details.

The development database container also creates `hearth_test`, which the
integration test suite uses.

## Live demo

Try Hearth without installing anything: **https://hcflabs.github.io/hearth/**

The demo is a static build served from GitHub Pages. It runs on bundled
mock/demo data — no server, database, or sign-in is needed — and edits reset on
reload. To build the demo locally, see
[Static demo build](docs/development.md#static-demo-build).

## Self-hosting

Run Hearth with Docker Compose:

```bash
cp .env.example .env    # set real secrets, BETTER_AUTH_URL/APP_URL, admin creds
docker compose config   # sanity-check the resolved stack
docker compose up -d --build
```

Prebuilt images are published to
[hcflabs/hearth](https://github.com/hcflabs/hearth/pkgs/container/hearth), and
the [Helm chart](charts/hearth/README.md) deploys to Kubernetes.

The **[Self-hosting and operations](docs/self-hosting.md)** guide covers the
container image and tags, manual Docker run, production Compose setup, the
full environment reference, OAuth callback URLs, and backups/restore.

## Documentation

| Guide | Contents |
| --- | --- |
| [Self-hosting and operations](docs/self-hosting.md) | Container images and tags, Docker and Compose deployment, configuration reference, OAuth callbacks, backups and restore |
| [MCP server](docs/mcp-server.md) · [MCP reference](docs/mcp-server-spec.md) | Connecting local AI clients to Hearth's MCP server, granting read vs write scopes per key, and the full tool contracts and authorization rules |
| [API guide](https://hcflabs.github.io/hearth/docs/api/) | HTTP API conventions and endpoints (also served at `/docs/api` on a running instance) |
| [Release automation](docs/release-automation.md) · [Helm chart](charts/hearth/README.md) | Chart versioning, release approval and publication, and Kubernetes installation |
| [Development guide](docs/development.md) · [AGENTS.md](AGENTS.md) | Repository layout, tests and checks, static demo build, and project conventions |
| [Inventory data model](docs/unified-item-schema.md) | Canonical inventory item, templates, custom fields, reserved keys, validation, and migrations |
| [Pets reference](docs/superpowers/specs/2026-12-31-pet-tracker-data-model-and-api.md) · [Rooms data model](docs/room-design-catalog-data-model.md) | Pet records, sensitivity registry, authorization and REST contract; room design catalog schema and API behaviour |
| [Share booklet schema](docs/share-booklet-schema.md) · [JSON Schema](docs/schemas/share-booklet.v1.schema.json) | Versioned moving share booklet contract, shareable vs private field rules, validation, fixtures, and import mapping |
| [Design spec](docs/superpowers/specs/2026-12-30-hearth-design.md) | Product goals, architecture, data model, interface direction, unified list and filter behaviour, and routes |
| [Navigation rework](docs/nav-rework.md) | Sidebar model (Household group and Places under Admin shipped; pin/reorder/hide planned); supersedes the design spec's sidebar sections |
| [Security policy](SECURITY.md) | Supported versions and how to report a vulnerability privately |

## Development

Run the checks before opening a pull request:

```bash
npm run lint
npm run typecheck
npm run db:migrate
npm test                # unit + integration (needs Postgres on 5432)
npm run build
```

See the [Development guide](docs/development.md) for project layout, Docker
acceptance checks, and the static demo build.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript
- Tailwind CSS 4 + shadcn/ui with Hearth's cream/clay/sage theme
- Better Auth (email/password, OAuth, admin plugin)
- Drizzle ORM + PostgreSQL 16
- Vitest (unit + integration), Playwright (e2e config)
- Docker multi-stage image, Docker Compose stack, and Helm chart

## License

Released under the [MIT License](LICENSE).
