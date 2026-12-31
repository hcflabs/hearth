# Hearth

Hearth is a self-hosted, multi-user household operations hub: inventory with
photos and maintenance plans, projects and expenses, custom metrics, and
user-defined datasets — all in one warm, calm interface built for a household,
not an enterprise admin console.

## Live demo

Try Hearth without installing anything: **https://hcflabs.github.io/hearth/**

The demo is a static build served from GitHub Pages. It runs on bundled
mock/demo data — no server, database, or sign-in is needed — and edits reset on
reload.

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
sample data. The workflow at `.github/workflows/deploy-pages.yml` rebuilds and
deploys the demo on every push to `main`.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript
- Tailwind CSS 4 + shadcn/ui with Hearth's cream/clay/sage theme
- Better Auth (email/password, OAuth, admin plugin)
- Drizzle ORM + PostgreSQL 16
- Vitest (unit + integration), Playwright (e2e config)
- Docker multi-stage image and Docker Compose stack

## Local development

Requirements: Node.js 22, npm 10, and a reachable PostgreSQL 16 database.

```bash
cp .env.example .env          # set DATABASE_URL and BETTER_AUTH_SECRET
npm ci
docker compose up -d db       # or run any Postgres 16 you prefer
npm run db:migrate
npm run dev                   # http://localhost:3000
```

The development database container creates `hearth_test` as well, which the
integration test suite uses. To point the app at a database you already have,
edit `DATABASE_URL` in `.env`.

### First-admin bootstrap

Set `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` before the first start.
On startup Hearth creates that admin account once, only when the database has
no users yet, and records a `user.bootstrap` audit event. Afterwards manage
people in **Admin → Users** and invitations in **Admin → Invitations**. Keep
`ALLOW_SIGNUP=false` for a private instance.

## Configuration

Every setting is an environment variable documented with comments in
`.env.example` and validated at startup by `src/server/config.ts`:

- Required: `DATABASE_URL` (Postgres), `BETTER_AUTH_SECRET` (min 32 chars),
  `BETTER_AUTH_URL`.
- Application: `APP_URL`, `NEXT_PUBLIC_APP_NAME`, `NODE_ENV`, `PORT`,
  `ALLOW_SIGNUP`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`,
  `DEFAULT_CURRENCY`.
- OAuth (provider enabled only when all its values are set):
  `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`,
  `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`,
  `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET` / `MICROSOFT_TENANT_ID`.
- Storage and limits: `UPLOAD_DIR`, `MAX_UPLOAD_MB`, `IMPORT_MAX_ROWS`,
  `MAINTENANCE_UPCOMING_DAYS`, `WARRANTY_ALERT_DAYS`, `EXPIRY_ALERT_DAYS`.
- Optional email: `SMTP_URL`, `MAIL_FROM` (invite/reset links are shown in-app
  when unset).
- Static demo: `DEMO_MODE`, `BASE_PATH` (used by `npm run build:static`).

`tests/unit/env-example.test.ts` fails if `.env.example` drifts from the
config schema.

### OAuth callback URLs

Register these redirect URIs with each provider, using your `APP_URL` (or
`BETTER_AUTH_URL`):

- Google: `${APP_URL}/api/auth/callback/google`
- GitHub: `${APP_URL}/api/auth/callback/github`
- Microsoft: `${APP_URL}/api/auth/callback/microsoft`

## Container image

Prebuilt production images are published to GitHub Container Registry:
**[hcflabs/hearth](https://github.com/hcflabs/hearth/pkgs/container/hearth)**.
`.github/workflows/hearth-image.yml` builds, scans, and pushes them; pull
requests build and scan only.

Supported platform: `linux/amd64` (single architecture). The image runs as the
unprivileged `hearth` user (UID/GID 1001), listens on port 3000, and stores
uploads under `/data/uploads`. Host prerequisites:

- Docker Engine 20.10+ or Docker Desktop with Linux containers
- A reachable PostgreSQL 16 database (the example below starts one)
- A host port for the web UI (3000 by default) and a persistent volume for
  uploads
- `openssl` to generate secrets (standard on Linux and macOS)

```bash
docker pull ghcr.io/hcflabs/hearth:sha-a0f4b677559b928ebf5c48dcf2bf8ed4ecb2ccf5143f66f1d33435c5c1eea441
```

### Run the image with Docker

This starts a Postgres 16 container on a private Docker network, waits for it
to accept connections, then starts Hearth. Secrets are generated once into
`hearth.env` (mode 0600) so restarts reuse the same values.

```bash
(umask 077 && {
  printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 16)"
  printf 'BETTER_AUTH_SECRET=%s\n' "$(openssl rand -hex 32)"
  printf 'INITIAL_ADMIN_PASSWORD=%s\n' "$(openssl rand -hex 16)"
} > hearth.env)
set -a; . ./hearth.env; set +a

docker network create hearth-net
docker volume create hearth-pgdata
docker volume create hearth-uploads

docker run -d --name hearth-db --restart unless-stopped --network hearth-net \
  -e POSTGRES_USER=hearth \
  -e POSTGRES_PASSWORD="$POSTGRES_PASSWORD" \
  -e POSTGRES_DB=hearth \
  -v hearth-pgdata:/var/lib/postgresql/data \
  postgres:16-alpine

until docker run --rm --network hearth-net postgres:16-alpine \
  pg_isready -h hearth-db -U hearth -d hearth >/dev/null 2>&1; do sleep 1; done

docker run -d --name hearth --restart unless-stopped --network hearth-net \
  -p 3000:3000 \
  -e DATABASE_URL="postgresql://hearth:${POSTGRES_PASSWORD}@hearth-db:5432/hearth" \
  -e BETTER_AUTH_SECRET="$BETTER_AUTH_SECRET" \
  -e BETTER_AUTH_URL="http://localhost:3000" \
  -e APP_URL="http://localhost:3000" \
  -e ALLOW_SIGNUP=false \
  -e INITIAL_ADMIN_EMAIL="admin@hearth.test" \
  -e INITIAL_ADMIN_PASSWORD="$INITIAL_ADMIN_PASSWORD" \
  -v hearth-uploads:/data/uploads \
  ghcr.io/hcflabs/hearth:sha-a0f4b677559b928ebf5c48dcf2bf8ed4ecb2ccf5143f66f1d33435c5c1eea441
```

Wait for the health check and open <http://localhost:3000>. Sign in as
`admin@hearth.test` with `INITIAL_ADMIN_PASSWORD` from `hearth.env`:

```bash
until curl -fsS http://localhost:3000/api/health; do sleep 2; done
```

The entrypoint applies pending Drizzle migrations on every start. Add any
optional settings from `.env.example` (OAuth providers, SMTP, upload limits) as
extra `-e` flags. `BETTER_AUTH_SECRET` must be at least 32 characters and must
stay stable across container recreations or sessions are invalidated.
`BETTER_AUTH_URL` and `APP_URL` must be the URLs users actually visit — use
`https://` behind a TLS reverse proxy. If the database or uploads directory is
bind-mounted instead of on named volumes, make it writable by UID 1001. On ARM
hosts add `--platform linux/amd64` to the `docker pull` and `docker run`
commands.

To stop and remove the containers (named volumes keep the data):

```bash
docker rm -f hearth hearth-db
```

### Image tags

| Tag | Type | When pushed |
| --- | --- | --- |
| `sha-<full git SHA>` | immutable | every push to `main` |
| `X.Y.Z` | immutable | stable release tag (`vX.Y.Z` or `chart-hearth-vX.Y.Z`) |
| `X.Y` | moving | updated on each stable release within that minor line |
| `X` | moving | updated on each stable release within that major line |
| `X.Y.Z-pre` | immutable | prerelease tags get only their exact version tag |

There is no `latest` tag. Pin deployments to `sha-<full git SHA>`, a semver
tag, or the manifest digest:

```bash
docker pull ghcr.io/hcflabs/hearth@sha256:a8c9cd82e12f5330809f4d94ab9744d3eb63bf8e5d973962de907a1af6bec932
```

### Build the image locally

Contributors can build from a clean checkout; the build needs no secrets or
`.env` file:

```bash
docker build -t hearth:dev .
# or build and start the full stack (Postgres + Hearth):
docker compose up -d --build
```

Use `hearth:dev` in place of the GHCR reference in the `docker run` example
above. See `Dockerfile` and `docker-compose.yml` for the build stages and
runtime configuration.

## Docker Compose (self-hosted production)

The Compose stack runs Postgres 16 (`db`) and the Hearth app (`app`). The app
image is multi-stage, runs as a non-root user, waits for a healthy database,
applies Drizzle migrations on start, and serves on port 3000. Uploads live on
the named `uploads` volume.

```bash
cp .env.example .env    # set real secrets, BETTER_AUTH_URL/APP_URL, admin creds
docker compose config   # sanity-check the resolved stack
docker compose up -d --build
docker compose ps
curl http://localhost:3000/api/health
```

Put Hearth behind a TLS reverse proxy on a trusted network. Back up the
`pgdata` and `uploads` volumes (or run the script below inside the app
container or against the database/upload path).

## Backups and restore

`scripts/backup.sh <backup-dir>` creates timestamped, compressed dumps of the
database (`hearth-db-<UTC>.sql.gz`) and the upload directory
(`hearth-uploads-<UTC>.tar.gz`). It uses `pg_dump` and `tar`, fails loudly if
`DATABASE_URL` or `UPLOAD_DIR` is missing, and writes atomically so a failed
run leaves no partial backup.

```bash
DATABASE_URL=postgresql://... UPLOAD_DIR=/data/uploads \
  scripts/backup.sh /var/backups/hearth
```

Restore into a fresh database and uploads directory:

```bash
createdb -h localhost -U hearth hearth
gunzip -c hearth-db-<UTC>.sql.gz | psql -h localhost -U hearth hearth
tar -xzf hearth-uploads-<UTC>.tar.gz -C /
```

Run `npm run db:migrate` after restoring an older backup if the app has moved
ahead.

## API

The in-app guide at `/docs/api` lists endpoints and response conventions. In
short:

- Authenticate with the session cookie or `Authorization: Bearer <key>` using
  a key created in **Settings → API keys** (read/write scopes, optional
  property scope and expiry).
- `/api/health` reports liveness and database connectivity.
- `/api/v1/*` covers properties, items, projects, tasks, metrics, datasets,
  attachments, loans, tokens, and import/export.
- Errors use `{ "error": { "code": "...", "message": "..." } }` with
  `x-request-id` on every response.

## MCP server (AI clients)

A read-only MCP server exposes Hearth's household data to local AI clients
over stdio. It uses 16 read-only tools and 2 resources, authenticates with a
`read`-scoped Hearth API token, and supports property-bound tokens. See
[`docs/mcp-server.md`](docs/mcp-server.md) for setup, client configuration
snippets, every environment variable, and troubleshooting; the tool contracts
are in [`docs/mcp-server-spec.md`](docs/mcp-server-spec.md). After setup,
validate the connection with
[`scripts/mcp_smoke.sh`](scripts/mcp_smoke.sh).

## Tests and checks

```bash
npm run lint
npm run typecheck
npm run db:migrate      # against the configured DATABASE_URL
npm test                # unit + integration (needs Postgres on 5432)
npm run build
```

Integration tests expect `postgresql://hearth:hearth@localhost:5432/hearth_test`
(created by `docker compose up -d db`). Docker acceptance checks:

```bash
docker compose config >/dev/null
docker build -t hearth:test .
```

## Project layout

- `src/app` — App Router pages and route handlers (`/api/v1`, `/api/auth`, `/api/health`)
- `src/server` — config, database client and schema, auth, services, storage
- `src/components` — UI components (shadcn/ui primitives + Hearth screens)
- `drizzle` — SQL migrations
- `tests` — unit and integration suites
- `charts/hearth` — Helm chart for Kubernetes deployments
- `docs/superpowers` — design spec and implementation plan
