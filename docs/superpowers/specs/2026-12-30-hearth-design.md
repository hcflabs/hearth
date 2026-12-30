# Hearth — Design

Date: 2026-12-30
Status: Reviewed by builder-check; awaiting human sign-off

## Intent

Hearth is a self-hosted household operations hub. A household uses it to keep
track of what it owns, what it is working on, and how the home is running:
inventory, projects, and household metrics/data. It is practical record-keeping,
not a public SaaS product.

The app is multi-user and multi-property. Several people may share one Hearth
instance with individual accounts (password and/or OAuth, configured by env).
The household admin can create users in-app, add properties, and grant each
person access to the properties they should see.

The repo is `hcflabs/hearth`, cloned at `/opt/data/code/hearth`. It has a
single initial commit, a two-line README, and an MIT license. Work is tracked
on the Hermes Kanban board `hearth`, bound to project `hearth`.

## Goals

- Manage household **inventory**: locations (rooms, storage, buildings),
  categories, item records with quantity, condition, serial number, SKU,
  model, manufacturer, description/notes, purchase cost, purchase date,
  current value, warranty date, tags, custom fields, and attachments.
- **Maintenance requirements**: per-item maintenance plans (e.g. change the
  HVAC filter every 3 months, grease a bearing every 6 months) with interval,
  last performed, next due, instructions, completion log, and overdue/upcoming
  alerts.
- Manage household **projects**: projects with status, priority, dates,
  budget, tasks, assignees, and tracked expenses against budget.
- Manage household **metrics and general data**: user-defined metrics with
  typed units and time-stamped readings, charts and summaries, and
  user-defined datasets (typed columns + rows) for anything that does not fit
  the built-in modules.
- **Multi-user** with individual accounts, email/password, configurable
  OAuth providers, and in-app user administration (create user, invite, set
  roles, disable users).
- **Multi-property**: admin can add any number of properties (primary home,
  rentals, secondary homes, land, storage, vehicles, other). Every record
  belongs to one property, and access is explicitly granted per property.
- **Configurable by environment variables** with a documented `.env.example`,
  validated at startup, and no secrets committed to the repo.
- **Token keys**: named API token keys for scripts and integrations — hashed
  at rest, shown once, scoped, optionally expiring, and revocable.
- **Organized data**: structured relations, indexes, validation, search and
  filters, archiving instead of destructive deletes, and an audit trail.
- **Import and export**: CSV/JSON per module and a property export bundle,
  with validation, dry-run preview, and an import report before commit.
- **shadcn/ui** component library with Tailwind CSS.

## Non-goals

- Public multi-tenant SaaS billing, subscriptions, or per-customer isolation
  beyond a single deployment.
- Native mobile apps; the web UI is responsive.
- Real-time multi-user collaboration (live cursors, concurrency locks).
- IoT integration, device control, or Home Assistant automation.
- Bank sync, bookkeeping, tax reporting, or financial advisory features.
- Scanning or virus verification of uploaded files.
- Hard guarantees about data retention beyond what the admin configures.

## Anti-goals

- A user must never see a property they are not a member of, including
  through search, exports, attachments, or aggregate views.
- Imports must never apply changes without a validated preview and an explicit
  commit step.
- Exports must never contain password hashes, session tokens, API tokens, or
  other secrets.
- Routine user/property management must not require editing env vars or
  restarting the app.

## Constraints

- Node.js 22, npm 10 (no pnpm/bun in the environment), TypeScript.
- One Next.js application (App Router) serves both UI and API route handlers.
  The API can be extracted later; it must live behind a service layer so the
  split is mechanical.
- PostgreSQL 16 via Docker Compose as the persistent database.
- All OAuth credentials, secrets, database URL, upload paths, and feature
  flags come from environment variables. A single validated config module
  reads and exposes them.
- Uploaded files live on a persistent volume (default `UPLOAD_DIR`); only
  metadata lives in Postgres.
- Deployment target is a single self-hosted Docker Compose stack reachable on
  a trusted network or behind a TLS reverse proxy.

## Approaches considered

1. **Single Next.js app with colocated API and Postgres — chosen.** App Router
   pages and route handlers share a typed service layer, Drizzle schema, and
   Better Auth instance. One deployable, one database, one backup target.
2. **Separate Vite SPA + Hono/Fastify API monorepo.** Cleaner service
   boundary, but two deployables, duplicated auth/CORS configuration, and no
   home-scale benefit. User asked to keep the API in the frontend instance and
   split later if needed.
3. **Next.js + SQLite.** Simplest backup and lowest ops, but weaker fit for
   multi-user concurrent access, Postgres row-level features, and the stated
   multi-user direction. Rejected.

Auth library: **Better Auth** was chosen over Auth.js/NextAuth because it
provides email/password, social OAuth, database sessions, and an admin plugin
for in-app user management in one library. Auth.js has mature OAuth but no
built-in admin/user-management surface; we would have to build that ourselves.

ORM: **Drizzle ORM** for typed schema, migrations, and parameterized queries.

## Architecture

### Runtime

- Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui.
- Route handlers under `app/api/`:
  - `/api/auth/*` — Better Auth (login, OAuth callbacks, session, logout,
    password reset, admin user endpoints).
  - `/api/v1/*` — versioned application API.
  - `/api/health` — liveness/readiness.
- Server Components read through the service layer directly. Interactive
  clients call `/api/v1` with the session cookie. The service layer is the
  only code that touches the database and is responsible for authorization.
- Drizzle migrations live in `drizzle/` and are applied on container start
  (`npm run db:migrate`) and available in dev.

### Service layer

A `src/server/services/` module per domain (properties, items, locations,
projects, tasks, metrics, datasets, importExport, attachments, admin) exposes
typed functions that take an actor context `{ userId, isAdmin }` and enforce
property role checks. All queries are scoped by `property_id`. Route handlers
and server components call the same functions so the API and UI cannot drift.

### Authorization helper

`requirePropertyAccess(userId, propertyId, minRole)` resolves the caller's
effective role: app admin > property owner > property editor > property
viewer. An app admin has implicit **read/write** access to every property;
audit events record the admin as actor with effective role `admin`. No
membership means not found or forbidden (never leak existence of another
user's property). Every list query filters by accessible property IDs unless
the caller is app admin. Attachments are served only after the same check on
the owning entity's property.

## Data model (Postgres)

Conventions: UUID primary keys for domain tables (Better Auth uses text IDs);
`created_at`/`updated_at` are `timestamptz`; money is stored as integer minor
units (`*_cents`) with a currency code on the property; soft delete via
`archived_at`; indexes on `property_id` and common filters; unique
constraints where noted.

### Identity and access (Better Auth)

- `user` — Better Auth user table plus admin-plugin fields (`role`, `banned`,
  `ban_reason`, `ban_expires`). `role = 'admin'` is the global app admin.
- `session`, `account`, `verification` — Better Auth tables. Accounts store
  credential hashes and OAuth links.
- `property_members(id, property_id, user_id, role, created_at, created_by)`
  — `role` is `owner | editor | viewer`; unique `(property_id, user_id)`.
- `invitations(id, email, property_id, role, token_hash, invited_by,
  expires_at, accepted_at, revoked_at, created_at)` — single-use token, hashed
  at rest; default expiry 7 days.
- `api_tokens(id, user_id, name, token_prefix, token_hash, scopes text[],
  property_id, last_used_at, expires_at, revoked_at, created_at)` — API token
  keys for scripted use; the key is shown once at creation and hashed at
  rest. `scopes` is a subset of `read`, `write`; `property_id` optionally
  narrows the key to one property (null = all properties the user can
  access). Keys cannot exceed the user's own permissions and are revoked when
  the user is banned.

### Properties

- `properties(id, name, kind, address_line1, address_line2, city, region,
  postal_code, country, timezone, currency, notes, archived_at, created_by,
  created_at, updated_at)`
  - `kind`: `primary_residence | rental | secondary | land | storage |
    vehicle | other`.
  - `currency`: ISO 4217, default from `DEFAULT_CURRENCY`.

### Inventory

- `locations(id, property_id, parent_id, name, kind, notes, sort_order,
  created_by, created_at, updated_at)` — hierarchical per property; parent
  must belong to the same property; reject cycles.
- `item_categories(id, property_id, name, description, color, sort_order,
  created_at, updated_at)` — unique `(property_id, name)`. Seeded with common
  defaults per property (electronics, furniture, appliances, tools, documents,
  valuables, other) and editable.
- `items(id, property_id, location_id, category_id, name, description, notes,
  quantity numeric, unit, condition, serial_number, sku, model, manufacturer,
  purchase_date, purchase_cost_cents, current_value_cents, warranty_expires_on,
  tags text[], custom_fields jsonb, external_id, created_by, updated_by,
  created_at, updated_at, archived_at)`
  - `condition`: `new | good | fair | poor | unknown`.
  - `external_id` unique per property when present; used for idempotent
    re-import/update.
  - Search/filter on name, tags, category, location, condition, warranty
    expiry.
  - `maintenance_plans(id, property_id, item_id, name, instructions,
    interval_value integer, interval_unit, last_performed_on, next_due_on,
    estimated_cost_cents, is_active, external_id, created_by, updated_by,
    created_at, updated_at, archived_at)`
    - `interval_unit`: `days | weeks | months | years`; `interval_value` > 0.
    - `item_id` must belong to the same property; archiving an item archives
      its plans.
    - `next_due_on` is stored and recomputed when a completion is logged:
      `last_performed_on + interval`, or creation date + interval when never
      performed. One-off maintenance work is a project task, not a plan.
  - `maintenance_logs(id, plan_id, property_id, item_id, performed_on,
    performed_by, cost_cents, notes, created_at)`
    - Logging completion writes a log row and updates the plan's
      `last_performed_on` and `next_due_on` in one transaction.

### Projects

- `projects(id, property_id, name, description, status, priority,
  budget_cents, start_date, target_date, completed_at, tags text[],
  external_id, created_by, updated_by, created_at, updated_at, archived_at)`
  - `status`: `planned | active | on_hold | completed | cancelled`.
  - `priority`: `low | medium | high | urgent`.
- `tasks(id, project_id, property_id, title, description, status,
  assignee_id, due_date, estimated_cost_cents, sort_order, created_by,
  updated_by, created_at, updated_at, completed_at, archived_at)`
  - `status`: `todo | in_progress | blocked | done`.
  - `assignee_id` references a user who has property access; nullable.
- `project_expenses(id, project_id, property_id, task_id, description,
  amount_cents, incurred_on, category, attachment_id, created_by, created_at)`
  — actual spend. Project actual cost is the sum of expenses; budget is
  `projects.budget_cents`. Project detail shows `budget`, `actual`, `remaining`.

### Metrics

- `metrics(id, property_id, name, description, kind, unit, category,
  aggregation, target_value numeric, is_active, created_by, updated_by,
  created_at, updated_at, archived_at)`
  - `kind`: `measurement | currency | count | ratio`.
  - `unit`: free text (`kWh`, `gal`, `therm`, `USD`, `%`, `count`).
  - `aggregation`: `sum | avg | last | max | min` — how readings collapse into
    a chart bucket (day/week/month). Chosen per metric; defaults to `avg` for
    measurement/count/ratio and `sum` for currency. Required in forms so a
    cumulative meter (use `last`) is never silently summed.
  - `target_value` optional target/budget baseline for comparison.
- `metric_readings(id, metric_id, property_id, value numeric(18,4),
  recorded_on date, notes, created_by, created_at, updated_at)`
  - Multiple readings per day allowed; list ordered by `recorded_on desc`.
  - Charts aggregate by day/week/month; no materialized aggregates in v1.
  - For `kind = 'currency'`, `value` is stored in major units (e.g. 123.45),
    rounded to 2 decimals on write; totals and target comparisons use the
    same numeric value and are formatted with `Intl.NumberFormat`. Project
    budgets/expenses remain integer `*_cents`.

### General data (datasets)

- `datasets(id, property_id, name, description, columns jsonb, created_by,
  updated_by, created_at, updated_at, archived_at)`
  - `columns`: array of `{ key, label, type, required?, options? }` where
    `type` is `text | number | date | boolean | select | url`.
  - Column keys are slug-like and immutable once rows exist; labels and
    options editable.
- `dataset_rows(id, dataset_id, property_id, data jsonb, external_id,
  created_by, updated_by, created_at, updated_at, archived_at)`
  - `data` maps column keys to values; validated against the column schema
    on every write and import. Unique `(dataset_id, external_id)` when
    `external_id` is present.

### Attachments and audit

- `attachments(id, property_id, entity_type, entity_id, filename,
  mime_type, size_bytes, storage_key, uploaded_by, created_at)`
  - `entity_type`: `item | project | task | project_expense | metric |
    dataset_row`.
  - Binary stored under `UPLOAD_DIR/<property_id>/<uuid>`; metadata in DB.
  - Allowed types: images, PDF, plain text, CSV/JSON; max size from
    `MAX_UPLOAD_MB`. Download is authenticated and authorized through the
    owning entity.
- `audit_events(id, property_id, actor_id, action, entity_type, entity_id,
  diff jsonb, created_at)` — who changed what, for creates/updates/deletes/
  imports/exports and admin actions. `property_id` is nullable for global
  events; `entity_type` includes `item | project | task | project_expense |
  metric | dataset | dataset_row | property | user | invitation | api_token`;
  global events (user/role/token management, property creation) have
  `property_id = null` and appear in `/admin`. Read-only in admin UI.

## Auth and user management

- Better Auth email/password (username optional; email required) and social
  providers configured purely by env. First-class env support:
  - Google: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
  - GitHub: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
  - Microsoft Entra ID: `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`,
    `MICROSOFT_TENANT_ID`
  - Additional OIDC providers can be added through Better Auth's generic OAuth
    plugin later; provider buttons appear only when configured.
- `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `APP_URL` configure sessions
  and callback origins. `ALLOW_SIGNUP` (default `false`) controls public
  self-registration. New self-registered users see no properties until
  granted access.
- **Bootstrap:** on startup, if no users exist and `INITIAL_ADMIN_EMAIL` (and
  `INITIAL_ADMIN_PASSWORD`, or the admin creates a password through the first
  run) is configured, create the app admin. If unset, the first successfully
  authenticated user can be promoted by a one-time setup flow guarded by
  `INITIAL_ADMIN_EMAIL`.
- **In-app admin:** app admins manage users at `/admin/users` — create user
  with name/email/password, edit role, ban/disable, trigger password reset,
  revoke sessions. Property owners invite by email + property role; if SMTP
  is not configured the UI shows the single-use invite link to copy.
- **Invitations:** `/invite/[token]` validates the hashed single-use token. If
  no account exists for the invited email, accepting creates the account
  (password and/or OAuth link) regardless of `ALLOW_SIGNUP`; this is the only
  signup path an invitee needs. Acceptance adds the `property_members` row,
  marks the invitation accepted, and signs the user in. Expired, revoked, or
  already-used tokens are rejected.
- **Sessions:** httpOnly secure cookies in production; session list and
  revoke per user in `/settings`. Rate limiting enabled for auth endpoints in
  production.
- **Token keys:** authenticated users manage API token keys in
  `/settings/api-tokens` — create with name, scope (`read`/`write`), optional
  property and expiry; the plaintext key is shown once; hash and prefix are
  stored. Header `Authorization: Bearer <key>`, last-used timestamp updated.
  Tokened requests pass the same property-role authorization; keys inherit
  the user's permissions and are revoked when the user is banned.

## Application surfaces

- `/login`, `/signup` (when enabled), `/invite/[token]`.
- `/` — property-scoped overview: totals, warranty expiring soon, active
  projects and budget status, overdue tasks, maintenance due/overdue, latest
  metric readings and charts, recent audit activity. Property switcher in the
  header; an "All properties" option for users with access to more than one.
  The all-properties view groups money totals by currency (no FX conversion
  in v1) and never sums different currencies into one figure.
- `/inventory` — items DataTable with search, filters, sorting, bulk
  export/import; item detail with cost/purchase date/SKU/model/manufacturer/
  notes metadata, maintenance plans and completion log, attachments, custom
  fields, history. Locations tree management and category management.
- `/projects` — project list and cards; project detail with budget vs actual,
  tasks (list/board), expenses, attachments, audit.
- `/metrics` — metric definitions, reading entry, charts (shadcn charts),
  summary cards; metric detail with history and import/export.
- `/datasets` — dataset list; dataset table view with inline edit/add row,
  filter/sort, CSV/JSON import/export; column editor.
- `/properties` — property list, create/edit, archive; property settings for
  members, currency, address.
- `/admin` — users, invitations, all properties, audit log, system config
  status (read-only view of non-secret env flags).
- `/settings` — profile, sessions, API tokens, password change.
- A global command palette (⌘K) for navigation and search is included after
  core modules exist.

Component conventions: shadcn/ui Button, Input, Select, Dialog, Sheet,
DropdownMenu, Table/DataTable (TanStack Table), Tabs, Card, Badge, Progress,
Calendar/DatePicker, Form (react-hook-form + zod), Chart (Recharts), Sonner.
No custom design system.

## API design

- Base path `/api/v1`; JSON only; HTTP status codes standard.
- Response envelope: `{ "data": ... }` on success; errors as
  `{ "error": { "code": "...", "message": "...", "details": ... } }`.
- Pagination: `page` + `limit` (default 50, max 200) with `meta.total`;
  list filters as documented query params. Cursor pagination may be added
  later without changing the envelope.
- Core resources: properties, property members/invitations, locations,
  categories, items, maintenance plans/logs, projects, tasks, expenses,
  metrics, readings, datasets, dataset rows, attachments, audit events, API
  token keys (own keys only), export/import.
- Validation: zod schemas shared by UI and API; consistent 400 errors with
  field details. All mutations write an audit event.
- API tokens and session cookies both authenticate; authorization is the same
  property-role check.
- `/api/health` returns `{ status: "ok", db: "up" }`.
- An OpenAPI document generated from route schemas is optional polish; at
  minimum a handwritten `/docs/api` page documents endpoints and examples.

## Import / export contract

- **Export**
  - `GET /api/v1/export/:propertyId/json` — versioned bundle
    `{ schemaVersion: 1, exportedAt, property, locations, categories, items,
    maintenancePlans, maintenanceLogs, projects, tasks, expenses, metrics,
    readings, datasets, datasetRows }`.
    Attachments included as metadata plus authenticated download URLs; optional
    `?attachments=zip` later.
  - `GET /api/v1/export/:propertyId/:module.csv` — per-module CSV with stable
    header names, UTF-8, RFC 4180 quoting. Module names: items,
    maintenance_plans, maintenance_logs, projects, tasks, expenses, metrics,
    readings, dataset_rows (dataset id supplied as query param), audit.
  - Exports are authorized per property and never include secrets, password
    hashes, tokens, or audit diffs containing them.
- **Import**
  - `POST /api/v1/import/:propertyId?module=...&dryRun=true|false` accepts
    CSV (multipart) or JSON bundle. `dryRun=true` validates every row against
    the same zod schemas, returns counts, row-level errors, and a preview of
    normalized rows; no writes. `dryRun=false` requires the same payload plus
    a preview token/hash from the dry-run and applies changes in one
    transaction.
  - Importing a bundle into an existing property ignores the bundle's
    `property` block by default (name/address/currency are not overwritten);
    `?updateProperty=true` opts in. Attachment metadata is skipped in v1
    because binaries are not in the bundle; a round-trip preserves attachment
    rows only when the target already has matching attachments.
  - Conflict policy: rows with `external_id` update matching records when
    `onConflict=update` (default `skip`); no external id inserts. Unknown
    columns are reported, not silently dropped.
  - Limits: `IMPORT_MAX_ROWS` (default 10,000) and `MAX_UPLOAD_MB`; failed
    imports leave no partial writes. Import result is recorded in audit.
  - CSV column mapping: stable canonical headers; a mapping step in the UI
    allows common aliases and reports unmapped headers. JSON accepts the
    export bundle shape.
  - Datasets have their own CSV import/export using their column definitions.

## Configuration

All configuration is env-based. Required and optional keys are documented in
`.env.example`. A zod-validated `src/server/config.ts` fails fast on invalid
values and exposes typed config to server code; only explicitly
`NEXT_PUBLIC_*` values reach the client.

Key variables:
- `DATABASE_URL` (required)
- `BETTER_AUTH_SECRET` (required, 32+ bytes), `BETTER_AUTH_URL` (required),
  `APP_URL`, `NEXT_PUBLIC_APP_NAME`, `PORT` (default 3000)
- `ALLOW_SIGNUP` (default `false`), `INITIAL_ADMIN_EMAIL`,
  `INITIAL_ADMIN_PASSWORD` (optional), `DEFAULT_CURRENCY` (default `USD`)
- OAuth: `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`,
  `MICROSOFT_CLIENT_ID/SECRET/TENANT_ID` (all optional; provider enabled
  only when complete)
- `UPLOAD_DIR` (default `/data/uploads`), `MAX_UPLOAD_MB` (default 25),
  `IMPORT_MAX_ROWS` (default 10000)
- Optional SMTP/email: `SMTP_URL`, `MAIL_FROM` (if absent, invite/reset links
  are shown in-app)

## Operations

- `Dockerfile` multi-stage build; `docker-compose.yml` with `db` (postgres:16
  with healthcheck and volume) and `app` (depends on healthy db, runs
  migrations then starts). Persistent volumes for Postgres and uploads.
- Startup check logs missing optional providers as disabled, not errors.
- Backups: documented `pg_dump` command and uploads archive; a `scripts/backup.sh`
  example writes a timestamped pair to a target directory.
- Structured logs (pino) with request ID; auth and import/export events logged.
- README covers local dev, env setup, docker compose, backups, OAuth callback
  URLs (`<APP_URL>/api/auth/callback/<provider>`), and first-admin bootstrap.

## Testing and verification

- **Unit (Vitest):** zod schemas, permission resolution, token scopes, CSV
  parsing and mapping, import validation/conflict rules, maintenance next-due
  calculation, dataset column validation, metric aggregation, money handling.
- **Integration:** route handlers and service layer against a disposable
  Postgres database; every domain includes cross-property isolation tests
  (user without membership gets 404/403; list queries don't leak).
- **E2E (Playwright):** bootstrap admin, sign in, create a property, invite a
  second user, CRUD item/project/metric/dataset, create a maintenance plan and
  log a completion, import dry-run and commit, export round-trip, token-key
  auth, attachment auth, admin user management.
- **Quality gates:** `npm run lint`, `npm run typecheck`, `npm test`,
  `npm run test:e2e`; GitHub Actions workflow runs them on push/PR.
- **Manual acceptance before "done":** all primary flows work in Docker
  Compose, env-var OAuth enables provider buttons, non-member isolation,
  export/import bundle round-trip, backups restore.

## Milestones (map to Kanban cards)

1. **Scaffold and foundation** — Next.js + TypeScript + Tailwind + shadcn,
   lint/typecheck/test setup, env config module + `.env.example`, Docker
   Compose, Drizzle setup and baseline migration, health endpoint, audit
   skeleton, CI.
2. **Auth, users, properties** — Better Auth config + auth pages, bootstrap
   admin, app admin user management, invitations, properties CRUD, property
   memberships and authorization helper, property switcher, API token-key
   creation/revocation in settings (hashed, scoped, shown once); tests.
3. **Inventory** — locations tree, categories, items CRUD/search/filter with
   cost/purchase date/SKU/model/manufacturer/notes metadata, item detail,
   maintenance plans + completion logs + due/overdue alerts, attachments
   upload/download, soft delete, audit; tests.
4. **Projects** — projects CRUD and views, tasks, expenses, budget vs actual,
   assignees, property scoping; tests.
5. **Metrics and overview** — metric definitions, readings, charts, overview
   dashboard with alerts and summaries; tests.
6. **General datasets** — typed dataset definitions and row grid, validation,
   CSV/JSON import/export for datasets; tests.
7. **Import/export and API hardening** — full bundle export, per-module CSV
   import/export with dry-run/preview/report, API v1 token auth, API docs,
   OpenAPI (if time), rate limits, attachment export behavior; end-to-end
   round-trip tests.
8. **Hardening and delivery** — Playwright E2E suite, security checks
   (cross-property, uploads, secrets), Docker production build, README,
   backup script, final acceptance pass.

Dependencies: 1 → 2 → {3, 4, 5} → 6 → 7 → 8. Inventory, projects, metrics,
and datasets can proceed in parallel after 2; import/export depends on all
modules.

## Risks and mitigations

- **Authorization leaks** — centralize checks in the service layer; test every
  resource for cross-property isolation; never accept `property_id` in a body
  without verifying membership.
- **Better Auth API drift** — pin the version, keep auth wiring in one module,
  wrap provider configuration so adding/removing a provider is env-only.
- **Import data corruption** — dry-run + preview token + transaction + row
  caps; never auto-apply on upload.
- **Scope creep in "general data"** — datasets are intentionally a simple
  typed grid, not a no-code app builder.
- **File upload security** — allowlisted MIME types, randomized storage keys,
  size cap, authenticated downloads; never serve `UPLOAD_DIR` statically.
- **Token-key leakage** — plaintext shown once, stored as hash, optional
  property/expiry scoping, revocable, never included in exports or logs.
- **Backups** — document and script the Postgres dump + uploads archive; a
  deployment without both is incomplete.

## Left to the builder

- Exact package versions, shadcn theme/tokens, UI copy, and form layouts.
- Whether list data fetching uses TanStack Query, server components, or both,
  as long as the service layer is the single authorization point.
- Precise CSV alias table and import UI ergonomics.
- Whether OpenAPI generation or a handwritten `/docs/api` ships in v1;
  endpoint coverage and the contract above are required.
- Exact `INITIAL_ADMIN` bootstrap UX when no email is configured.

## Decisions still open for the human

- Which OAuth providers must be enabled for the first deployment (Google,
  GitHub, Microsoft, other OIDC)? Design supports env-enabled providers.
- Should `ALLOW_SIGNUP` be open or invite-only by default? Design defaults to
  invite-only.
- Should generic datasets ship in v1 or be deferred after inventory/projects/
  metrics? Design includes them as milestone 6.
