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
