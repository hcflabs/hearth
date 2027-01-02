# Hearth — Design

Date: 2026-12-30
Status: Implemented
Amended: 2027-01-01 — the sidebar property switcher was removed. Top-level lists show all accessible objects with ownership, and Inventory/Projects offer optional Place and Room narrowing. Sections below reflect the shipped unified view.

## Intent

Hearth is a self-hosted household operations hub. A household uses it to keep
track of what it owns, what it is working on, and how the home is running:
inventory, projects, and household metrics/data. It is practical record-keeping,
not a public SaaS product.

The interface should feel stylish but simple, warm, and inviting — like a
well-kept home, not a corporate admin console.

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
- **Inventory photos, files and reporting**: photo gallery with primary image,
  receipts/manuals/warranty PDFs, QR asset labels, warranty/expiry/maintenance
  alerts, loan tracking, and printable valuation/insurance reports.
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
- **Warm, stylishly simple interface**: a considered, calm design language —
  warm earthy palette, human typography, generous whitespace, plain household
  language, and one clear action per screen.
- **shadcn/ui** component library with Tailwind CSS.

## Non-goals

- Public multi-tenant SaaS billing, subscriptions, or per-customer isolation
  beyond a single deployment.
- Native mobile apps; the web UI is responsive.
- Real-time multi-user collaboration (live cursors, concurrency locks).
- IoT integration, device control, or Home Assistant automation.
- Bank sync, bookkeeping, tax reporting, or financial advisory features.
- Depreciation accounting, general-ledger bookkeeping, or insurance-claim
  filing workflows.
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
- The interface must never feel cold, cluttered, generic, or like an enterprise
  admin template.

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

Places configuration (editing/archiving a place, its members, and its
invitations) additionally requires `requireAppAdmin(actor)` — app admins only,
checked before any lookup. Non-admin owners keep full day-to-day access to the
place's data but no longer manage its settings, members, or invitations.

## Data model (Postgres)

Conventions: UUID primary keys for domain tables (Better Auth uses text IDs);
`created_at`/`updated_at` are `timestamptz`; money is stored as integer minor
units (`*_cents`) with a currency code on the property; soft delete via
`archived_at`; indexes on `property_id` and common filters; unique
constraints where noted.

The Drizzle schema under `src/server/db/schema/` is the as-built source of
truth. Module references: inventory items, templates and custom fields in
[`docs/unified-item-schema.md`](../../unified-item-schema.md); pets and sitting
instructions in
[`2026-12-31-pet-tracker-data-model-and-api.md`](./2026-12-31-pet-tracker-data-model-and-api.md);
rooms in
[`docs/room-design-catalog-data-model.md`](../../room-design-catalog-data-model.md);
share booklets in
[`docs/share-booklet-schema.md`](../../share-booklet-schema.md); MCP in
[`docs/mcp-server.md`](../../mcp-server.md) and
[`docs/mcp-server-spec.md`](../../mcp-server-spec.md).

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

- `properties(id, slug, name, kind, address_line1, address_line2, city,
  region, postal_code, country, timezone, currency, notes, archived_at,
  created_by, created_at, updated_at)`
  - `kind`: `primary_residence | rental | secondary | land | storage |
    vehicle | other`.
  - `currency`: ISO 4217, default from `DEFAULT_CURRENCY`.
  - `slug`: unique URL-safe identifier generated from the name (editable);
    used in property-scoped routes.

### Inventory

- `locations(id, property_id, parent_id, name, kind, notes, sort_order,
  created_by, created_at, updated_at)` — hierarchical per property; parent
  must belong to the same property; reject cycles.
- `item_categories(id, property_id, name, description, color, sort_order,
  created_at, updated_at)` — unique `(property_id, name)`. Seeded with common
  defaults per property (electronics, furniture, appliances, tools, documents,
  valuables, other) and editable.
- `items(id, property_id, location_id, parent_item_id, category_id, name,
  description, notes, quantity numeric, unit, condition, status,
  serial_number, sku, barcode, asset_tag, model, model_year, manufacturer,
  brand, purchase_date, purchase_cost_cents, purchase_vendor, receipt_number,
  current_value_cents, valuation_date, replacement_cost_cents,
  insured_value_cents, warranty_expires_on, warranty_provider, warranty_notes,
  expires_on, reorder_point numeric, tags text[], custom_fields jsonb,
  external_id, created_by, updated_by, created_at, updated_at, archived_at)`
  - `condition`: `new | good | fair | poor | unknown`.
  - `status`: `owned | loaned | sold | disposed | lost`.
  - `parent_item_id`: optional container/kit parent in the same property;
    reject cycles. `location_id` remains the primary storage location.
  - `asset_tag`: unique per property, auto-generated (`H-000001`) when blank;
    used on printed QR labels. `barcode` stores a UPC/EAN/QR payload text.
  - Money columns are integer minor units; `valuation_date` records when the
    current value was assessed.
  - `expires_on` covers consumables/certifications; `reorder_point` triggers
    a low-stock badge/alert when `quantity <= reorder_point`.
  - `custom_fields` is validated against `item_field_definitions`.
  - `external_id` unique per property when present; used for idempotent
    re-import/update.
  - Search/filter on name, notes, tags, category, location, condition, status,
    serial, SKU, barcode, model, manufacturer, warranty/expiry window,
    maintenance due, value range, and attachment presence.
  - `maintenance_plans(id, property_id, item_id, name, instructions,
    parts_needed, provider, contact, interval_value integer, interval_unit,
    last_performed_on, next_due_on, estimated_cost_cents, is_active,
    external_id, created_by, updated_by, created_at, updated_at, archived_at)`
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
    - Receipts/photos for a completion attach through `attachments` with
      `entity_type = maintenance_log`.
- `item_loans(id, property_id, item_id, borrower_name, borrower_contact,
  loaned_on, due_on, returned_on, notes, created_by, created_at)` — an open
  loan has `returned_on = null`; item `status` reflects `loaned`; overdue when
  `due_on < today` and not returned.
- `item_links(id, property_id, item_id, related_item_id, relation, notes,
  created_at)` — `relation`: `accessory_of | component_of | spare_for |
  related`; both items must belong to the same property; unique
  `(item_id, related_item_id, relation)`.
- `item_field_definitions(id, property_id, key, label, type, options jsonb,
  required boolean, sort_order, created_at, updated_at)` — typed custom
  fields; `type`: `text | number | date | boolean | select`; unique
  `(property_id, key)`; values live in `items.custom_fields`.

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

Datasets shipped as a first-class module alongside inventory, projects, and
metrics.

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

- `attachments(id, property_id, entity_type, entity_id, kind, filename,
  caption, mime_type, size_bytes, storage_key, thumbnail_storage_key,
  is_primary, sort_order, uploaded_by, created_at)`
  - `entity_type`: `item | maintenance_log | item_loan | project | task |
    project_expense | metric | dataset_row`.
  - `kind`: `photo | receipt | manual | warranty | invoice | other`; at most
    one `is_primary` photo per item.
  - Images get a generated thumbnail; GPS/location EXIF is stripped by
    default. Images and PDFs preview in-app.
  - Binary stored under `UPLOAD_DIR/<property_id>/<uuid>`; metadata in DB.
  - Allowed types: images, PDF, plain text, CSV/JSON; max size from
    `MAX_UPLOAD_MB`. Download is authenticated and authorized through the
    owning entity.
- `audit_events(id, property_id, actor_id, action, entity_type, entity_id,
  diff jsonb, created_at)` — who changed what, for creates/updates/deletes/
  imports/exports and admin actions. `property_id` is nullable for global
  events; `entity_type` includes `item | item_link | item_loan |
  item_field_definition | maintenance_plan | maintenance_log | project |
  task | project_expense | metric | dataset | dataset_row | property | user |
  invitation | api_token`;
  global events (user/role/token management, property creation) have
  `property_id = null` and appear in `/admin`. Read-only in admin UI.

## Inventory capabilities

The inventory module is the deepest part of Hearth because it is the household
record of what exists, where it is, what it is worth, and what care it needs.

**Records and metadata (v1).** Identity and classification (name, description,
notes, category, tags, quantity, unit, condition, status); identifiers (serial
number, SKU, barcode/UPC/EAN, asset tag, model, model year, manufacturer,
brand); location and containment (`location_id`, optional `parent_item_id`);
ownership and money (purchase date, purchase cost, vendor, receipt number,
current value, valuation date, replacement cost, insured value); warranty
(expiry, provider, notes); stock/expiry (`expires_on`, `reorder_point`); and
per-property typed custom fields.

**Photos and files (v1).** Every item can have multiple photos plus receipts,
manuals, warranty documents, and invoices. Gallery with a primary photo,
captions, reordering, thumbnails, in-app preview for images/PDF, and
authenticated download through the owning item. Uploads are size- and
MIME-limited, stored outside the web root with random keys, and have GPS EXIF
stripped by default. Photos are shown in gallery/card views and in the
insurance report.

**Organization and discovery (v1).** Hierarchical locations (building/room/
container) with item counts; editable item categories seeded with common
defaults; tags; saved table filters; table, gallery, and by-location views;
full-text search across name, notes, model, manufacturer, serial, SKU,
barcode, tags; filters for location subtree, category, status, condition,
tag, warranty window, maintenance due, value range, and has-attachments.
Bulk select, move location, retag, recategorize, archive, and export.

**Maintenance and lifecycle (v1).** Recurring maintenance plans with interval,
instructions, parts needed, provider/contact, estimated cost, last performed,
next due, and active flag; completion logs with cost and notes (receipt
photos attach to the log); overdue and upcoming alerts on the overview.
Warranty-expiry, expiry-date, low-stock (`quantity <= reorder_point`), and
open/overdue loan alerts. Status transitions (`owned → loaned → owned`,
`owned → sold/disposed/lost`) with timestamps and audit trail; archiving
instead of hard delete, with admin-only permanent purge.

**Item relationships (v1).** Container/kit hierarchy via `parent_item_id` and
typed links (`accessory_of`, `component_of`, `spare_for`, `related`); cycles
rejected; related items shown on item detail. Parts can point at the item
they support.

**Labels and lookup (v1).** Auto-generated asset tags and printable QR labels
encoded with the item's deep link; search by typing an asset tag/serial/SKU/
barcode. Camera-based barcode scanning is a v2 addition (same lookup API).

**Valuation and insurance reporting (v1).** Totals by property, location
subtree, category, and status; counts and value of items with expiring
warranties or missing receipts/photos; printable insurance-style inventory
report (print to PDF via browser print CSS) with photos, identifiers,
locations, and values; CSV/JSON export of the same filtered set.

**History and accountability (v1).** Per-item timeline of creates/updates,
maintenance completions, attachment changes, loans, and status changes from
`audit_events`; actor and timestamp on every entry.

**Import/export (v1).** CSV/JSON for items and maintenance data; attachment
metadata in exports; property bundle zip can include attachment binaries
(`?attachments=zip`). Import of attachment binaries from a zip is deferred to
v2 (metadata round-trips only).

**Deferred to v2.** Camera barcode scanning, saved named views, email/push
alert delivery, depreciation schedules, item templates, one-click conversion
of a maintenance plan into a project/task, and binary attachment import.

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
  revoke sessions. App admins invite by email + property role from
  **Admin → Places**; if SMTP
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

## Design values and visual direction

Hearth is **stylish but simplistic, warm, and inviting**. It should feel like a
calm, well-kept home: considered typography, a warm earthy palette, generous
space, and plain human language. Simple does not mean bare or generic — it
means every element earns its place and nothing shouts.

### Principles

- **Stylish, not ornamental.** One clay/terracotta accent on a warm cream canvas,
  an editorial serif for headings, a friendly sans for UI. Confidence comes from
  typography, spacing, and proportion — not gradients, glass, neon, or decorative
  illustration.
- **Simplistic, not sparse.** Each screen has one clear primary action; secondary
  actions live in overflow menus. Default views are calm and scannable; filters,
  columns, and detail are available on demand. No dense bento dashboards or
  spreadsheet-like grids as the default landing view.
- **Warm, not cute.** Soft cream/oat surfaces, espresso text (never pure black),
  rounded corners, thin warm borders, subtle paper-like shadows. Friendly
  microcopy in household language; no emoji in chrome, no mascots, no
  gamification, no guilt-based alerts.
- **Inviting, not loud.** Alerts, empty states, and onboarding use calm, specific,
  human sentences and a clear next step. Severity is stated in words and color;
  critical red is reserved for genuinely overdue or destructive states.

### Theme tokens (required)

`src/app/globals.css` must define these tokens on `:root` and a warm `.dark`
variant; shadcn components consume them through existing CSS variables. Do not
ship shadcn's default neutral theme.

| Token | Light | Dark |
|---|---|---|
| `--background` | `oklch(0.985 0.012 85)` | `oklch(0.20 0.018 55)` |
| `--foreground` | `oklch(0.26 0.025 55)` | `oklch(0.93 0.02 85)` |
| `--card` / `--popover` | `oklch(0.995 0.005 85)` | `oklch(0.24 0.02 55)` |
| `--card-foreground` / `--popover-foreground` | `oklch(0.26 0.025 55)` | `oklch(0.93 0.02 85)` |
| `--primary` | `oklch(0.52 0.13 42)` | `oklch(0.72 0.12 55)` |
| `--primary-foreground` | `oklch(0.985 0.01 85)` | `oklch(0.24 0.02 55)` |
| `--secondary` / `--muted` | `oklch(0.95 0.015 85)` | `oklch(0.28 0.02 55)` |
| `--secondary-foreground` | `oklch(0.26 0.025 55)` | `oklch(0.93 0.02 85)` |
| `--muted-foreground` | `oklch(0.50 0.02 60)` | `oklch(0.75 0.02 65)` |
| `--accent` | `oklch(0.92 0.06 85)` | `oklch(0.32 0.04 60)` |
| `--accent-foreground` | `oklch(0.36 0.07 50)` | `oklch(0.93 0.02 85)` |
| `--destructive` | `oklch(0.52 0.18 28)` | `oklch(0.64 0.16 28)` |
| `--destructive-foreground` | `oklch(0.985 0.01 85)` | `oklch(0.985 0.01 85)` |
| `--border` / `--input` | `oklch(0.89 0.02 80)` | `oklch(1 0 0 / 14%)` |
| `--ring` | `oklch(0.62 0.13 45)` | `oklch(0.72 0.12 55)` |
| `--sidebar` | `oklch(0.965 0.018 85)` | `oklch(0.18 0.016 55)` |
| `--sidebar-foreground` | light `--foreground` | dark `--foreground` |
| `--sidebar-primary` / `--sidebar-primary-foreground` | light `--primary` / `--primary-foreground` | dark `--primary` / `--primary-foreground` |
| `--sidebar-accent` / `--sidebar-accent-foreground` | light `--accent` / `--accent-foreground` | dark `--accent` / `--accent-foreground` |
| `--sidebar-border` / `--sidebar-ring` | light `--border` / `--ring` | dark `--border` / `--ring` |
| `--chart-1..5` | clay/honey/sage/deep teal/dusty rose (below) | lighten each +0.12 L |
| `--radius` | `0.75rem` | `0.75rem` |

Charts use a warm five-step ramp: clay `oklch(0.58 0.14 42)`, honey
`oklch(0.60 0.13 72)`, sage `oklch(0.55 0.07 125)`, deep teal
`oklch(0.55 0.06 200)`, dusty rose `oklch(0.60 0.09 15)` (lighten each by
about `0.12` L in dark mode). `--primary` on light is clay with a warm cream
foreground. Every text pair must meet WCAG AA (4.5:1 body, 3:1 large/graphics);
adjust lightness, not hue, if a pair fails. Borders stay warm and low-contrast;
never pure `#000` or `#fff`.

### Typography

- Headings, wordmark, page titles, and large numbers: **Fraunces** (soft/warm
  serif; variable `SOFT`/`WONK` optional), loaded with `next/font`, mapped to
  `--font-heading` and applied to `h1`–`h3` and the sidebar wordmark.
- Body, labels, tables, and controls: **DM Sans**, loaded with `next/font`,
  mapped to `--font-sans` and the default `body`.
- Page titles 28–32px, section titles 18–20px, body 15–16px/1.6; figures use
  `font-variant-numeric: tabular-nums`. Headings are sentence case; small
  uppercase labels only for metadata with letter-spacing. Never more than two
  families; no decorative or script faces.

### Shape, depth, motion

- Radius: `--radius` 0.75rem; buttons/inputs 0.625rem; cards 1rem; badges pill.
  Thin warm borders; shadows are subtle and warm-tinted, never heavy black drop
  shadows.
- Surfaces are flat and calm; no glassmorphism, neon glows, gradient buttons, or
  background imagery in authenticated views. A whisper of ember gradient is
  allowed only on auth pages.
- Motion 150–200ms ease-out on hover/press/dialogs; respect
  `prefers-reduced-motion: reduce`. No looping or decorative animation.
- Icons: Lucide outline at 1.5px stroke, 16–20px. No emoji in chrome. Empty
  states use one soft accent-tinted icon circle, one sentence, and one action.

### Voice and microcopy

- Calm, plain, specific, second person; household words ("home", "things",
  "care", "projects") rather than "resources", "entities", or "records".
  Contractions are fine. No exclamation marks, corporate filler, or blame.
- Examples: sign-in heading "Welcome home." with "Sign in to pick up where you
  left off."; overview "Your home at a glance"; empty inventory "Nothing here
  yet — add your first item and we'll keep track of it."; alerts "3 things need
  a little attention"; maintenance overdue "The HVAC filter is due"; success
  toast "Saved"; archive "Archive item? You can restore it later."; error "That
  didn't save. Try again."
- Status and severity labels stay literal (Overdue, Due soon, Active); warmth
  lives in framing and tone, never in hiding facts.

### Layout and components

- Content max-width 1200px with 24–32px gutters; card padding 20–24px; page
  header title, one-line description, one primary action. Sidebar active item
  uses a soft honey tint with a clay left indicator, not a solid block.
- Tables default to comfortable 44–48px rows, warm row hover, thin dividers, no
  zebra striping; filters and column visibility are on demand. Cards and charts
  avoid heavy borders.
- Badges use soft tinted backgrounds with dark warm text; status, condition, and
  priority text always accompanies color. Charts use the warm `--chart-*` ramp
  with minimal gridlines and accessible tooltips.
- shadcn/ui is the only component base; customize through tokens and a small set
  of wrapper variants in `src/components/ui/`. No second design system.
- Auth pages: centered warm card on the cream canvas, Fraunces "Welcome home."
  heading, provider buttons below the email/password form, no marketing imagery.

### Visual anti-goals

- Default shadcn neutral/gray theme, cold blue "enterprise SaaS" palette, pure
  black/white, dark-mode-only, bento-grid dashboards, glassmorphism, neon, heavy
  gradients, stock illustrations, emoji-laden chrome, or gamified streaks.
- Dense spreadsheet defaults, modal chains for routine edits, or alarm-red
  everywhere.

## UI navigation and data presentation

### Vocabulary

| Term | Meaning | UI word |
| --- | --- | --- |
| Residence / property | A `properties` row (house, cabin, rental, storage). Authorization is scoped by it. | **Place** |
| Room | A space inside a place: for inventory, the room-level location in that place's location tree; for projects, the linked catalog room. | **Room** |
| Ownership | The place that holds an object (`property_id`). | Shown as the place name badge/column |

Rules:

- The Room filter offers only rooms that belong to an accessible place,
  grouped under that place. A room can never be selected without its place.
- Choosing a Room while Place is "Any place" also sets Place to that room's
  place; two chips appear.
- Clearing Place clears Room. Clearing Room keeps Place.
- Objects with no room still appear in the unfiltered list and under a Place
  filter; they are matched by "Any room" only.

### App shell

- **Auth pages:** `/login`, `/signup` (only when enabled), `/invite/[token]` —
  centered warm card on the cream canvas with a Fraunces "Welcome home."
  heading, provider buttons only for env-enabled OAuth providers,
  email/password form, no app navigation.
- **Authenticated shell:** collapsible left sidebar plus a top bar.
  - Sidebar top: Hearth wordmark. There is no property dropdown or switcher;
    sidebar destinations are stable global routes.
  - Grouped navigation with uppercase labels: **HOUSEHOLD** — Overview,
    Inventory, Projects, Rooms, Pets, Sitting instructions, Metrics, Datasets,
    Booklets; **ADMIN** — Admin (`/admin`) for app admins only;
    and **Settings** pinned at the bottom with the user menu. Places
    configuration lives under **Admin → Places**, not in the sidebar.
  - Every top-level list shows all objects across the accessible places, with
    the owning place visible (Place column/badge) and the linked room where
    present. Inventory and Projects add an optional page-level Place/Room
    narrowing bar with removable chips and a live count (see "Narrowing by
    Place and Room" below). A place tree or dropdown in the sidebar was
    rejected: it reintroduces sectioning and duplicate navigation, and the
    sidebar must stay stable navigation rather than a scope control.
  - Top bar: breadcrumb trail (`Oak Street / Inventory / HVAC Unit`), global
    search button (`⌘K`), quick-add menu (item, project, metric, dataset),
    alerts bell with count, and user avatar menu.
  - Desktop content uses a max-width container with page header: title,
    description, primary action, overflow menu. Mobile turns the sidebar into
    a sheet, keeps breadcrumbs compact, and converts tables to stacked rows
    or horizontal scroll; the primary action stays visible.
- **Permissions shape navigation:** viewers see the same pages but edit/create
  controls are hidden or disabled; only app admins see place management
  (settings, members, invitations) under Admin → Places;
  Admin is hidden from non-admins. Server-side checks enforce the same rules.
- **Command palette (`⌘K`):** jump to any page using the same sidebar labels,
  open a place overview, run "New item/project/metric", and search items by
  name/serial/asset tag; grouped results, keyboard-first, no mouse required.

### Route map

| Route | Screen |
|---|---|
| `/` | Portfolio overview: property cards and cross-property alerts. Money totals grouped by currency, never mixed. |
| `/p/[propertySlug]` | Property overview: KPI cards, alert queue, metric charts, recent activity, quick actions. |
| `/inventory` | Unified inventory list across all accessible places, with place ownership and room shown. Optional `?place=<slug>` and `?room=<roomId>` narrowing; existing module filters, table/gallery/by-location views, search, sort, import/export, and New item. |
| `/p/[propertySlug]/inventory` | Legacy URL; redirects to `/inventory?place=<slug>`. |
| `/p/[propertySlug]/inventory/items/[itemId]` | Item detail. |
| `/p/[propertySlug]/inventory/maintenance` | Property maintenance plans and completion log. |
| `/p/[propertySlug]/inventory/reports` | Property insurance/valuation report. |
| `/projects` | Unified project list across all accessible places with Place badge and linked Room tag. Optional `?place=<slug>` and `?room=<roomId>` narrowing; status/priority/archived filters, search, card/table views. |
| `/p/[propertySlug]/projects` | Legacy URL; redirects to `/projects?place=<slug>`. |
| `/p/[propertySlug]/projects/[projectId]` | Project detail. |
| `/rooms` | Unified room design catalog across places, with place badge. |
| `/p/[propertySlug]/rooms/[roomId]` | Room detail. |
| `/metrics` | Unified metric list across places, with place badge. |
| `/p/[propertySlug]/metrics/[metricId]` | Metric detail. |
| `/datasets` | Unified dataset list across places, with place badge. |
| `/p/[propertySlug]/datasets/[datasetId]` | Dataset grid. |
| `/pets` | Household-level pets list (top-level, no property scope). |
| `/sitting-instructions` | Household house-sitting and pet-sitting instructions editor, with scope (all pets / selected pets) and an actionable empty state; reachable in one click from the sidebar and the Pets page header. Includes an **Export PDF** action that renders the active documents, covered pets, and emergency contacts as a print-safe handoff sheet, and is disabled with an explanation when nothing exists to export. Per-pet notes remain supplementary on the pet detail page. |
| `/booklets` | Share booklets. |
| `/global` | Legacy URL; redirects to `/`. |
| `/admin/places` | Places configuration (app admins only): every place, create, and per-place settings. Old `/properties` permanently redirects here. |
| `/admin/places/[propertyId]` | Tabs **General / Members / Invitations** (app admin only). Old `/properties/[propertyId]/settings` permanently redirects here. |
| `/admin/users` | App-admin user management. |
| `/admin/invitations` | All invitations and status. |
| `/admin/audit` | Global and property audit log. |
| `/admin/system` | Read-only non-secret env/config status. |
| `/settings` | Tabs **Profile / Sessions / Token keys**. |

### Narrowing by Place and Room (URL and state)

- Filters are query parameters on the list route: `?place=<property-slug>` and
  `?room=<roomId>` (constants `PLACE_PARAM`/`ROOM_PARAM` in
  `src/lib/place-filter.ts`). Blank values are omitted.
- Default list URL has neither parameter. Bookmark and Back/Forward restore the
  narrowed view exactly.
- Choosing a room also carries its place slug (room implies place); clearing
  the place clears the room, and clearing the room keeps the place. Both
  filters combine with AND semantics.
- Selecting a sidebar item navigates to the bare list route (default
  everything). Filters do not stick across sections.
- Legacy deep links `/p/<slug>/inventory` and `/p/<slug>/projects` redirect to
  `/inventory?place=<slug>` and `/projects?place=<slug>`; detail routes stay
  under `/p/<slug>/...`.
- `/global` redirects to `/`; its cross-place project/metric content is now
  served by the unified Projects and Metrics lists, and `/api/v1/global`
  remains for API/MCP callers.
- A place's overview "Inventory"/"Projects" shortcut resolves to the unified
  list with `?place=<slug>` — the zoom-in from a place card. Breadcrumbs stay
  location-based, starting at the section: `Inventory › …`; narrowing is carried by chips,
  not by the breadcrumb.
- Placement: on list pages (Inventory and Projects first; Metrics, Datasets,
  Rooms, Pets may adopt it later), directly beneath the page header and above
  the list. The **Place** trigger opens a popover titled "Narrow by place" with
  "Any place" first, each place with its object count, and a search field when
  there are more than six places. The **Room** trigger opens "Narrow by room"
  grouped under place headings when "Any place" is active, or only the active
  place's rooms otherwise. **More filters** keeps the module's existing filter
  panel.
- The right-aligned count line reads `14 items across 3 places` with no filter
  and `2 of 14 items` when filtered. Applied chips render under the bar as
  removable honey-tinted pills with `Remove Place: <name>` labels, followed by
  `Clear all`; no chips row appears with no filters.
- Ownership in lists: the Inventory table shows `Place` (plain text, no
  colour-coding by place) and `Room` (room-level location or `—`); gallery
  cards carry the place name in their meta line; by-location view groups by
  place → building → room. Projects cards/table rows show a quiet Place badge
  and linked Room tags. Empty ownership renders as `—`, never blank.
- States: filtered-to-nothing shows "Nothing matches those filters", names the
  narrowing, and offers **Clear room**/**Show everything** (never "Nothing here
  yet"); a narrowed-but-empty place or room explains it and offers **Show
  everything** plus an add action; invalid filter values fall back to the
  unfiltered list with a notice; the narrow bar renders a disabled skeleton
  while loading.
- Accessibility: count changes are announced through an `aria-live="polite"`
  region; popover triggers use `aria-haspopup="dialog"`/`aria-expanded` with
  Esc-to-close; chips are buttons and Backspace/Delete removes a focused chip;
  place names are always written out, never conveyed by colour alone.

### Responsive behaviour

| Width | Sidebar | Narrow bar | List |
| --- | --- | --- | --- |
| `≥1024px` | Persistent 256px sidebar; collapsible | One row: Place, Room, More filters, count | Table with sticky-feeling header; horizontal scroll contained in the card |
| `768–1023px` | Sidebar collapses to a sheet (menu button) | Place + Room side by side; More filters and count wrap; chips wrap | Table becomes horizontally scrollable; generous row height |
| `<640px` | Sheet with the same grouped list | Page header shows primary action; a **Filters** button (with active count badge) opens a bottom sheet with Place list, Room list, and More filters; footer has **Show everything** and **Done**; chips scroll horizontally beneath the header | Stacked cards; place badge on every card; larger chip remove touch targets |

The mobile filter sheet uses the same model: places as radio-style rows and
rooms grouped under the selected place. No dropdown chrome is added to the
sidebar or top bar.

### Interaction notes

1. **See everything.** Open Inventory from the sidebar → all items across every
   accessible place, flat list, Place column visible, count "14 items across 3
   places". No dropdown in the sidebar.
2. **Zoom to a place.** Place → Lowell House → URL `?place=lowell-house`; rows
   narrow to Lowell House; chip `Lowell House ×`; count "7 of 14 items". The
   sidebar keeps Inventory active and every other item unchanged.
3. **Zoom to a room.** Room → Kitchen (under Lowell House) → both chips appear;
   choosing a room from "Any place" sets its place implicitly. Clearing Place
   also clears Room.
4. **Widen.** Remove one chip (×) or `Clear all` → default everything view.
   Browser Back returns to the previous narrowed state from history.
5. **From a place page.** A place's Inventory link lands on the unified
   Inventory list with `?place=<slug>` applied. Detail pages stay unchanged.
6. **No matches.** The filter bar stays visible so the user can edit chips
   directly; Clear room and Show everything are offered.
7. **Quick add.** Top-bar Add is enabled everywhere; if the list is narrowed to
   one place, the create form defaults to that place; otherwise the form asks
   for a place. Never dead-end on a missing current property.
8. **Command palette.** Pages group shows the same sidebar labels; the Places
   group jumps to a place overview (`/p/<slug>`) as a destination, not a scope
   change. "All properties" is removed. Item search stays global.
9. **Keyboard.** Tab reaches Place, Room, More filters, chips, and Clear all;
   arrows move inside popovers; Esc closes; Enter/Space selects; removing a
   chip keeps focus on the chip row.

### Page presentation

- **Overview:** KPI cards for inventory count and value (per currency), active
  projects, overdue tasks, maintenance due/overdue, warranties/expiries
  approaching, low stock, and open loans. Below: alert queue grouped by
  severity with links to the record; metric sparkline/chart cards; recent
  audit activity. Empty states nudge "Add your first item/property".
- **Inventory list (`/inventory`):** unified flat list of every accessible item
  across all places. Header "Things you own" with an optional page-level
  Place/Room narrowing bar (Place popover, Room popover grouped by place,
  removable chips, live count, mobile bottom sheet). Existing module filters
  (location subtree, category, status, condition, tag, warranty/expiry window,
  maintenance due, value range, has attachments), search, view toggle
  (table/gallery/by location), sort, export/import, and New item. Table
  columns: Item, Place, Room, Category, Location, Qty, Condition, Status,
  Value, Warranty, Maintenance, Files. Gallery cards show primary photo, name,
  place, room/location, and badges. By-location view groups by place → building
  → room. Row menu for quick actions; selection reveals a bulk action bar;
  filtered-to-nothing states offer Clear room/place and Show all.
- **Item detail:** header with primary photo, name, asset tag, status and
  condition badges, and actions (Edit, QR label, Loan, Add maintenance,
  Archive). Tabs: **Overview** (grouped definition lists: identity,
  identifiers, location/containment, money, warranty, stock, custom fields —
  long notes in a read view), **Photos & files** (gallery + file list,
  captions, set primary, preview, download, delete), **Maintenance** (plans
  grouped overdue/upcoming/active with next-due badges, completion log,
  "Log completion"), **Loans** (open/history), **Related items** (container
  and typed links), **History** (audit timeline). Copy buttons for serial,
  SKU, asset tag.
- **Inventory maintenance tab:** summary cards for overdue, due soon, active
  plans; table grouped by due state with item, plan, interval, last
  performed, next due, provider, estimated cost, status; completion dialog
  updates the plan and writes a log.
- **Inventory reports tab:** report builder (location, category, status,
  attachment/receipt completeness) with totals cards, a preview table, and
  Print/PDF plus CSV/JSON export; print layout is a clean A4-style document
  with property header, date, item rows, thumbnails, identifiers, and values.
- **Projects (`/projects`):** unified list/table and card views across every
  accessible place, with status/priority badges, budget vs actual progress
  bars, target dates, a Place badge and linked Room tags on each card/row, a
  Place/Room narrowing bar, and module filters (status, priority, archived).
  Project detail: header
  with status, priority, and summary cards (budget, actual, remaining,
  percent used), then tabs **Overview / Tasks / Expenses / Files / History**.
  Tasks offer board (Todo, In Progress, Blocked, Done) and list views with
  assignee avatars, due-date badges, and estimated cost; expenses table shows
  date, description, category, amount, receipt attachment; budget bar changes
  color when over 80% and over budget.
- **Metrics (`/metrics`):** unified list across places of metric cards with
  latest value, unit, target delta, last reading date, owning place, and a
  small sparkline. Metric detail: latest value and
  target cards, range selector (30/90/365 days/all), chart using the metric's
  aggregation, "show data table" alternative, readings table with inline add
  and edit, and import/export.
- **Datasets (`/datasets`):** unified list across places with owning-place
  badge, row/column counts, and last updated. Dataset detail:
  typed data grid (TanStack Table) with inline cell editing, add-row row,
  sort, filter, pagination, row detail/edit sheet, column editor (label,
  type, required, options), validation error cells highlighted, empty state
  with "Add row" and CSV import.
- **Properties:** accessible property cards/table with kind, address,
  currency, member count, item count, and key alerts; app admin can create a
  property. Property settings tabs: General (name, slug, kind, address,
  timezone, currency, notes), Members (role table, invite by email + role,
  pending invitations, remove/change role), Invitations (status, expiry,
  revoke, copy link). Archive is in a danger zone with confirmation.
- **Admin:** users table (name, email, role, status, last seen, actions:
  create, edit role, ban, reset password, revoke sessions); invitations
  table; audit table with filters (actor, entity, action, date) and a diff
  drawer; system page lists configured providers and non-secret flags.
- **Settings:** profile form, password change, sessions table with device,
  last active, revoke; token keys table with name, prefix, scopes, property,
  last used, expiry, status, and a create dialog that displays the plaintext
  key once with copy and a warning; revoke action.

### Presentation rules

- **Formatting:** money is right-aligned and formatted with the property
  currency via `Intl.NumberFormat`; dates use locale formatting; relative
  times only for recent activity; quantities are right-aligned. Raw values
  remain visible in detail views.
- **Badges:** soft tinted shadcn `Badge` variants per the theme tokens — status,
  condition, priority, project status, maintenance state (overdue brick red, due
  soon honey, active sage/neutral), warranty/expiry (expired red, approaching
  honey). Text label always accompanies color.
- **Tables:** server-side pagination/sort/filter, sticky warm header, comfortable
  44–48px rows, row selection, column visibility, empty state, loading skeleton
  rows, error state with retry, and a row action menu. Warm row hover, no zebra
  striping, no client-side loading of unbounded lists.
- **Forms:** dialogs/sheets for create/edit, zod validation with
  inline field errors, unsaved-changes guard, and destructive confirmation
  dialogs. Warm inputs with terracotta focus rings; calm, specific copy per the
  Design values. Toasts confirm outcomes; archive offers an undo action where
  safe.
- **Attachments:** drag-and-drop upload with per-file progress, thumbnails
  in a responsive grid, image lightbox/PDF preview dialog, kind badges
  (photo/receipt/manual/warranty/invoice/other), caption editing, primary
  star, and authenticated download. Oversized or disallowed files show a
  clear inline error.
- **Charts:** shadcn Chart (Recharts) with accessible tooltips, no data
  smoothing beyond the selected aggregation, and a data-table fallback.
  Empty chart states explain how to add a reading.
- **Empty/loading/error:** every list has a purposeful empty state — one soft
  accent-tinted icon circle, one human sentence, one primary next action; every
  route has a skeleton; API errors show a toast or inline alert with a retry;
  unauthorized property routes render a 404-style page rather than leaking
  existence.
- **Accessibility:** semantic headings and tables, labelled controls, visible
  terracotta focus rings, keyboard-operable dialogs/menus, trapped focus in
  modals, color never the only signal, AA contrast, reduced-motion support, and
  live-region announcements for async results.
- **Component conventions:** shadcn/ui Button, Input, Select, Dialog, Sheet,
  DropdownMenu, Table/DataTable (TanStack Table), Tabs, Card, Badge, Progress,
  Calendar/DatePicker, Form, Chart (Recharts), Sonner,
  themed only through the tokens above with Fraunces + DM Sans. No custom design
  system.

## API design

- Base path `/api/v1`; JSON only; HTTP status codes standard.
- Response envelope: `{ "data": ... }` on success; errors as
  `{ "error": { "code": "...", "message": "...", "details": ... } }`.
- Pagination: `page` + `limit` (default 50, max 200) with `meta.total`;
  list filters as documented query params. Cursor pagination may be added
  later without changing the envelope.
- Core resources: properties, property members/invitations, locations,
  categories, items, item loans, item links, item field definitions,
  maintenance plans/logs, projects, tasks, expenses, metrics, readings,
  datasets, dataset rows, attachments, audit events, API token keys (own keys
  only), export/import.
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
    itemLoans, itemLinks, itemFieldDefinitions, maintenancePlans,
    maintenanceLogs, projects, tasks, expenses, metrics, readings, datasets,
    datasetRows, attachments }`.
    Attachments included as metadata plus authenticated download URLs; optional
    `?attachments=zip` includes the binary files.
  - `GET /api/v1/export/:propertyId/:module.csv` — per-module CSV with stable
    header names, UTF-8, RFC 4180 quoting. Module names: items,
    item_loans, item_links, item_field_definitions, maintenance_plans,
    maintenance_logs, projects, tasks, expenses, metrics, readings,
    dataset_rows (dataset id supplied as query param), audit.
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
    because binary upload from a zip is deferred to v2; a round-trip preserves
    attachment rows only when the target already has matching attachments.
  - Conflict policy: rows with `external_id` update matching records when
    `onConflict=update` (default `skip`); no external id inserts. Unknown
    columns are reported, not silently dropped.
  - Limits: `IMPORT_MAX_ROWS` (default 10,000) and `MAX_UPLOAD_MB`; failed
    imports leave no partial writes. Import result is recorded in audit.
  - CSV column mapping: stable canonical headers; a mapping step in the UI
    allows common aliases and reports unmapped headers. JSON accepts the
    export bundle shape.
  - Datasets have their own CSV import/export using their column definitions.
- **Moving share booklet**
  - A narrower, redacted handover format for when owners move: selected
    rooms, selected room-design page fields, selected metrics, and owner notes,
    exported as schema-versioned JSON for import as a new house or rendered as
    a printable PDF.
  - The v1 contract, shareable vs private field classification, validation
    rules, fixtures, and import mapping live in
    `docs/share-booklet-schema.md` and `docs/schemas/share-booklet.v1.schema.json`.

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
- Alert windows: `MAINTENANCE_UPCOMING_DAYS` (default 30),
  `WARRANTY_ALERT_DAYS` (default 90), `EXPIRY_ALERT_DAYS` (default 30)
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
  calculation, dataset column validation, metric aggregation, money handling,
  attachment MIME/size rules, custom-field validation, item-link cycle
  detection, warranty/expiry/loan alert windows.
- **Integration:** route handlers and service layer against a disposable
  Postgres database; every domain includes cross-property isolation tests
  (user without membership gets 404/403; list queries don't leak).
- **E2E (Playwright):** bootstrap admin, sign in, create a property, invite a
  second user, navigate every primary route, verify the grouped sidebar
  (HOUSEHOLD / ADMIN), unified lists show place ownership, and
  Place/Room filters narrow without changing sidebar destinations, role-based
  controls hide/show correctly, CRUD item/project/metric/dataset, create a
  maintenance plan and log a completion, upload a photo and a receipt, set a
  primary photo, generate a QR label, print the insurance report, import
  dry-run and commit, export round-trip, token-key auth, attachment auth, admin
  user management.
- **Quality gates:** `npm run lint`, `npm run typecheck`, `npm test`,
  `npm run test:e2e`; GitHub Actions workflow runs them on push/PR.
- **Manual acceptance before "done":** all primary flows work in Docker
  Compose, env-var OAuth enables provider buttons, non-member isolation,
  export/import bundle round-trip, backups restore.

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
- **Attachment storage growth** — thumbnails, per-file cap, optional per-
  property quota, and backups that include the uploads volume; no public
  static serving.
- **Token-key leakage** — plaintext shown once, stored as hash, optional
  property/expiry scoping, revocable, never included in exports or logs.
- **Backups** — document and script the Postgres dump + uploads archive; a
  deployment without both is incomplete.
