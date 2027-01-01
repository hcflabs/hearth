# Hearth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Hearth, a self-hosted multi-user, multi-property household operations application covering inventory and maintenance, projects, metrics, datasets, import/export, and a token-authenticated API.

**Architecture:** One Next.js App Router application serves the shadcn/ui interface and `/api/v1` route handlers. Both use a single server service layer that owns Drizzle/Postgres access and property-role authorization. Better Auth manages sessions and OAuth; named API token keys authenticate scripts.

**Tech Stack:** Node 22.22, npm 10, TypeScript, Next.js 16.5.3, React 19.3.1, Tailwind CSS v4, shadcn/ui 4.24.1, Better Auth 1.7.32, Drizzle ORM 0.45.4, drizzle-kit 0.31.11, PostgreSQL 16, Zod 4.6.7, pino 10.4.0, sharp 0.35.6, archiver 8.0.0, date-fns 4.4.0, Vitest 5.1.2, Playwright 1.66.1.

**Spec:** `docs/superpowers/specs/2026-12-30-hearth-design.md`

**Amendment (2027-01-01):** the sidebar property switcher and property-scoped
list URLs were replaced by the unified view described in
`docs/superpowers/specs/2027-01-01-unified-sidebar-and-filter-design.md`:
grouped sidebar navigation (EVERYTHING / PLACES / ADMIN), top-level unified
lists (`/inventory`, `/projects`, `/rooms`, `/metrics`, `/datasets`), and
optional Place/Room narrowing with legacy `/p/<slug>/{inventory,projects}`
redirects. Task 7 and the E2E flow below reflect the shipped behaviour.

## Global Constraints

- Package manager is `npm` (10.x); no pnpm/bun.
- TypeScript strict mode; path alias `@/*` maps to `src/*`.
- All environment variables are read through the zod-validated `src/server/config.ts`; fail fast on invalid values.
- Every property-scoped query and mutation goes through the service layer and checks property membership. Never trust a `propertyId` from a request body or URL without checking access.
- Every mutation writes an `audit_events` row (global events use `property_id = null`).
- Money columns are integer minor units (`*_cents`) except `metric_readings.value`, which stores major units for `kind = 'currency'` rounded to 2 decimals.
- Uploads are size/MIME limited, stored under `UPLOAD_DIR` with random keys, never served statically, and downloaded only after entity authorization checks.
- Imports validate every row; `dryRun=true` writes nothing; `dryRun=false` applies in one transaction with a preview token.
- Exports and logs never contain password hashes, sessions, API tokens, or other secrets.
- Every card ends with a pushed branch and an open PR against `main` that the implementation worker squash-merges as soon as local validation passes. Do not create GitHub review issues/tickets for PRs; local validation is authoritative when GitHub CI is unavailable.
- UI follows the spec's Design values and visual direction: warm cream/clay/sage tokens, Fraunces + DM Sans typography, soft radii, calm human microcopy, and one primary action per screen. Never ship shadcn's default neutral theme, a cold enterprise palette, or dense spreadsheet defaults.
- UI uses shadcn/ui components only, themed through the spec tokens with minimal wrapper variants; no custom design system.
- Tests live under `tests/unit`, `tests/integration` (Postgres via Docker Compose, test database `hearth_test`), and `tests/e2e`.

## Review Focus

1. **Cross-property ID access** — a user with access to property A can pass an ID from property B; every item/project/metric/dataset/attachment/loan/plan lookup must 404/403 instead of returning data. Tests are pinned in Task 4 (authorization) and every resource task.
2. **Token scope enforcement** — a read-scope key must not mutate, a property-scoped key must not read another property, and revoked/expired keys must fail. Tests are pinned in Task 6 and Task 22.
3. **Attachment safety** — disallowed MIME types, oversized files, HTML/SVG payloads, and GPS EXIF must be rejected/sanitized; only authorized users can download. Tests are pinned in Task 10.
4. **Import atomicity** — malformed rows, duplicate external IDs, and row-limit overflow must leave no partial writes and return actionable errors. Tests are pinned in Task 20.
5. **Maintenance and currency edge cases** — month-end interval arithmetic clamps (Jan 31 + 1 month = Feb 28), timezone dates resolve consistently, and currency readings round to 2 decimals before totals/target comparison. Tests are pinned in Task 11 and Task 16.
6. **Design consistency** — every UI task must apply the spec's warm, stylishly simple design direction (tokens, typography, copy, layout). Reviewers reject default neutral/gray themes, cold enterprise palettes, dense default grids, and alarmist styling; visual acceptance is part of each UI task's review.

## File Structure

- `src/app/(auth)/` — login, signup, invite acceptance pages.
- `src/app/(app)/` — authenticated shell, portfolio `/`, unified top-level lists (`/inventory`, `/projects`, `/rooms`, `/metrics`, `/datasets`, `/pets`, `/booklets`), property detail routes under `p/[propertySlug]/`, `/properties`, `/admin`, `/settings`.
- `src/app/api/auth/[...all]/route.ts` — Better Auth handler.
- `src/app/api/v1/` — versioned application API route handlers.
- `src/components/` — app shell, domain UI, `ui/` shadcn components.
- `src/lib/` — browser utilities, API client, formatting, auth client.
- `src/server/config.ts` — env parsing.
- `src/server/auth*` — Better Auth instance, credential user helper, bootstrap, actor resolution.
- `src/server/db/` — Drizzle client and `schema/` domain files; `migrate.ts`.
- `src/server/services/` — authorization and domain services (single DB/authorization boundary).
- `src/server/storage/` — file and image storage.
- `src/server/validation/` — shared zod schemas.
- `src/server/http/` — API envelope, pagination, error helpers, rate limiting.
- `drizzle/` — generated SQL migrations.
- `tests/` — unit, integration, e2e, fixtures.
- `docs/superpowers/` — design spec and plans.

---

### Task 1: Scaffold Next.js app, env config, health, CI

**Files:**
- Create: `package.json`, `next.config.ts`, `tsconfig.json`, `components.json`, `postcss.config.mjs`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`, `src/server/config.ts`, `src/server/logger.ts`, `src/app/api/health/route.ts`, `tests/unit/config.test.ts`, `tests/unit/health.test.ts`, `.env.example`, `.github/workflows/ci.yml`

**Interfaces:**
- Produces: `loadConfig(env?: NodeJS.ProcessEnv): Config`; `config: Config`; `GET /api/health -> { status: "ok" | "degraded", db: "up" | "down" }`.
- Config keys and defaults: `DATABASE_URL`, `BETTER_AUTH_SECRET` (min 32), `BETTER_AUTH_URL`, `APP_URL` (default `http://localhost:3000`), `NEXT_PUBLIC_APP_NAME` (default `Hearth`), `NODE_ENV`, `PORT` (3000), `ALLOW_SIGNUP` (false), `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`, `DEFAULT_CURRENCY` (`USD`), `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`, `MICROSOFT_CLIENT_ID/SECRET/TENANT_ID`, `UPLOAD_DIR` (`/data/uploads`), `MAX_UPLOAD_MB` (25), `IMPORT_MAX_ROWS` (10000), `MAINTENANCE_UPCOMING_DAYS` (30), `WARRANTY_ALERT_DAYS` (90), `EXPIRY_ALERT_DAYS` (30), `SMTP_URL`, `MAIL_FROM`.

- [ ] **Step 1: Write the failing config test**

```ts
import { describe, expect, it } from "vitest";
import { loadConfig } from "@/server/config";

const base = {
  DATABASE_URL: "postgresql://hearth:hearth@localhost:5432/hearth",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("loadConfig", () => {
  it("applies defaults", () => {
    const c = loadConfig(base);
    expect(c.PORT).toBe(3000);
    expect(c.ALLOW_SIGNUP).toBe(false);
    expect(c.DEFAULT_CURRENCY).toBe("USD");
    expect(c.MAX_UPLOAD_MB).toBe(25);
  });
  it("rejects a short auth secret", () => {
    expect(() => loadConfig({ ...base, BETTER_AUTH_SECRET: "short" })).toThrow();
  });
  it("requires DATABASE_URL", () => {
    const { DATABASE_URL: _drop, ...rest } = base;
    expect(() => loadConfig(rest)).toThrow();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- tests/unit/config.test.ts`
Expected: FAIL because `@/server/config` does not exist.

- [ ] **Step 3: Scaffold and implement**

Run in the repo root (scaffold is created in a temp dir because the repo already contains docs):

```bash
npx create-next-app@16.5.3 /tmp/hearth-scaffold --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm --empty --yes --disable-git
cp -a /tmp/hearth-scaffold/. .
rm -rf /tmp/hearth-scaffold
npm i better-auth@1.7.32 drizzle-orm@0.45.4 pg@8.23.1 zod@4.6.7 pino@10.4.0 sharp@0.35.6 archiver@8.0.0 qrcode@1.5.4 date-fns@4.4.0 ulid@3.0.2 react-hook-form@7.94.0 @hookform/resolvers@7.1.0 @tanstack/react-table@9.3.8 sonner@2.0.8 recharts@3.11.3
npm i -D drizzle-kit@0.31.11 vitest@5.1.2 vite-tsconfig-paths@6.1.1 @playwright/test@1.66.1 @types/pg@8.23.1 tsx@4.23.18
npx shadcn@4.24.1 init --template next --defaults -y
npx shadcn@4.24.1 add button card input label select dialog sheet dropdown-menu table tabs badge progress calendar popover form sonner chart command avatar separator skeleton alert textarea checkbox switch tooltip breadcrumb
```

Add scripts to `package.json`: `dev`, `build`, `start`, `lint`, `typecheck: "tsc --noEmit"`, `test: "vitest run"`, `test:watch: "vitest"`, `test:e2e: "playwright test"`, `db:generate: "drizzle-kit generate"`, `db:migrate: "tsx src/server/db/migrate.ts"`.

Implement `src/server/config.ts` with a zod schema matching the keys above; `ALLOW_SIGNUP` parses `"true"`/`"false"`; `export const config = loadConfig()`. Implement `src/server/logger.ts` with pino (`level: config.NODE_ENV === "production" ? "info" : "debug"`, redact authorization/cookie headers). Implement `src/app/api/health/route.ts` with `db.execute(sql\`select 1\`)` inside try/catch; return `{ status: "ok", db: "up" }` on success or 503 `{ status: "degraded", db: "down" }`.

Write `tests/unit/health.test.ts` mocking `@/server/db` to resolve and asserting 200 and `{ status: "ok", db: "up" }`.

Replace the generated neutral tokens in `src/app/globals.css` with the Hearth theme tokens from the spec (`:root` and `.dark`) and set `--radius: 0.75rem`. Load `Fraunces` (map to `--font-heading`) and `DM Sans` (map to `--font-sans`) via `next/font/google` in `src/app/layout.tsx`; apply the heading font to `h1`–`h3` and the wordmark, set `metadata.title` from `NEXT_PUBLIC_APP_NAME` (default `Hearth`), and use `baseColor: "stone"` in `components.json` if shadcn regenerates components. Render a simple warm welcome card in `src/app/page.tsx` (wordmark, one friendly line, one action) rather than `Hello world!`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npm test -- tests/unit/config.test.ts tests/unit/health.test.ts && npm run typecheck && npm run build`
Expected: PASS, no type errors, successful production build; `globals.css` contains the warm Hearth tokens and the layout loads Fraunces + DM Sans.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json next.config.ts tsconfig.json components.json postcss.config.mjs src tests .env.example .github/workflows/ci.yml
git commit -m "chore: scaffold Next.js app with config, health check, CI"
```

---

### Task 2: Database schema, migrations, DB client, audit service

**Files:**
- Create: `drizzle.config.ts`, `src/server/db/index.ts`, `src/server/db/migrate.ts`, `src/server/db/schema/auth.ts`, `properties.ts`, `inventory.ts`, `projects.ts`, `metrics.ts`, `datasets.ts`, `attachments.ts`, `audit.ts`, `index.ts`, `src/server/services/audit.ts`, `docker-compose.yml`, `docker/initdb/01-test-db.sql`, `tests/integration/schema.test.ts`, `tests/integration/audit.test.ts`

**Interfaces:**
- Produces tables: `user`, `session`, `account`, `verification`, `properties`, `propertyMembers`, `invitations`, `apiTokens`, `auditEvents`, `locations`, `itemCategories`, `items`, `itemFieldDefinitions`, `maintenancePlans`, `maintenanceLogs`, `itemLoans`, `itemLinks`, `projects`, `tasks`, `projectExpenses`, `metrics`, `metricReadings`, `datasets`, `datasetRows`, `attachments`.
- Produces: `writeAudit(actor: Actor, input: AuditInput): Promise<void>` where `AuditInput = { propertyId: string | null; action: string; entityType: AuditEntityType; entityId: string; diff?: unknown }`.
- `src/server/db/index.ts` exports `db` from `drizzle(pool, { schema })` using `pg.Pool` and `config.DATABASE_URL`.

- [ ] **Step 1: Write the failing integration tests**

```ts
import { afterAll, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/server/db";
import { properties } from "@/server/db/schema/properties";

it("creates every domain and auth table", async () => {
  const result = await db.execute(sql`
    select count(*)::int as n from information_schema.tables
    where table_schema = 'public' and table_name in (
      'user','session','account','verification','properties','property_members',
      'invitations','api_tokens','audit_events','locations','item_categories',
      'items','item_field_definitions','maintenance_plans','maintenance_logs',
      'item_loans','item_links','projects','tasks','project_expenses','metrics',
      'metric_readings','datasets','dataset_rows','attachments')`);
  expect(result.rows[0].n).toBe(25);
});

it("enforces unique property slugs", async () => {
  const row = { slug: "dup-test", name: "Dup", kind: "other" as const, currency: "USD" };
  await db.insert(properties).values(row);
  await expect(db.insert(properties).values(row)).rejects.toThrow();
});
```

`tests/integration/audit.test.ts` inserts a `writeAudit` row with `propertyId: null` and asserts one row exists with `entity_type = 'user'`.

- [ ] **Step 2: Run to verify failure**

Run: `docker compose up -d db` then `npm test -- tests/integration/schema.test.ts tests/integration/audit.test.ts`
Expected: FAIL because schema/migrations/audit do not exist.

- [ ] **Step 3: Implement schema and migrations**

Implement the auth table columns required by Better Auth plus admin plugin fields: `user(id text pk, name text, email text unique, emailVerified boolean, image text, createdAt timestamptz, updatedAt timestamptz, role text default 'user', banned boolean default false, banReason text, banExpires timestamptz)`, `session(..., impersonatedBy text)`, `account`, `verification`. Implement every domain table exactly as specified in `docs/superpowers/specs/2026-12-30-hearth-design.md` (Data model sections), using UUID PKs for domain tables, `text` for Better Auth IDs, text arrays for tags, `jsonb` for custom fields/diffs, timestamptz timestamps, and unique constraints noted there. Add `docker-compose.yml` with a `db` service (`postgres:16-alpine`, user/password/db `hearth`, port 5432, volume `pgdata`, healthcheck) and `docker/initdb/01-test-db.sql` creating `hearth_test`. Add `drizzle.config.ts` pointing at `src/server/db/schema/index.ts`, output `drizzle/`, dialect `postgresql`, dbCredentials from `DATABASE_URL`. Run `npm run db:generate` and `npm run db:migrate`.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/integration/schema.test.ts tests/integration/audit.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add drizzle drizzle.config.ts docker-compose.yml docker/initdb src/server/db src/server/services/audit.ts tests/integration package.json
git commit -m "feat: add Postgres schema, migrations, and audit service"
```

---

### Task 3: Better Auth, auth pages, bootstrap admin

**Files:**
- Create: `src/server/auth.ts`, `src/server/auth/types.ts`, `src/server/auth/users.ts`, `src/server/auth/bootstrap.ts`, `src/server/auth/actor.ts`, `src/lib/auth-client.ts`, `src/app/api/auth/[...all]/route.ts`, `src/app/(auth)/login/page.tsx`, `src/app/(auth)/signup/page.tsx`, `src/components/auth/login-form.tsx`, `src/components/auth/signup-form.tsx`, `src/instrumentation.ts`, `tests/unit/auth-providers.test.ts`, `tests/integration/auth.test.ts`

**Interfaces:**
- `Actor = { userId: string; isAdmin: boolean; token?: { scopes: ("read" | "write")[]; propertyId: string | null } }`.
- `auth` Better Auth instance; `authClient` client with `adminClient()`.
- `createCredentialUser(input: { email: string; name: string; password: string; role?: "user" | "admin" }): Promise<{ id: string; email: string; name: string; role: string }>`.
- `ensureInitialAdmin(): Promise<void>` — creates the user from `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` with role `admin` only when no user exists; idempotent.
- `getSessionActor(): Promise<Actor | null>` — reads Better Auth session from next `headers()`.
- `getActor(request: Request): Promise<Actor | null>` — session cookie first; Bearer API token branch added in Task 6.
- `buildSocialProviders(config: Config): Record<string, { clientId: string; clientSecret: string }>`.

- [ ] **Step 1: Write failing tests**

```ts
import { describe, expect, it } from "vitest";
import { buildSocialProviders } from "@/server/auth";
import { loadConfig } from "@/server/config";

it("enables a provider only when both credentials exist", () => {
  const base = loadConfig({ DATABASE_URL: "postgresql://x/y", BETTER_AUTH_SECRET: "x".repeat(32), BETTER_AUTH_URL: "http://localhost:3000" });
  expect(buildSocialProviders(base)).toEqual({});
  const withGoogle = loadConfig({ ...base, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" });
  expect(Object.keys(buildSocialProviders(withGoogle))).toEqual(["google"]);
});
```

Integration test: `ensureInitialAdmin()` called twice leaves exactly one admin; `auth.api.signInEmail({ body: { email, password } })` succeeds after bootstrap.

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/auth-providers.test.ts tests/integration/auth.test.ts`
Expected: FAIL because modules are missing.

- [ ] **Step 3: Implement**

Implement `auth.ts` with `betterAuth({ database: drizzleAdapter(db, { provider: "pg", schema }), emailAndPassword: { enabled: true, disableSignUp: !config.ALLOW_SIGNUP }, socialProviders: buildSocialProviders(config), plugins: [admin()], secret: config.BETTER_AUTH_SECRET, baseURL: config.BETTER_AUTH_URL })`. Add route handler with `toNextJsHandler(auth)`. Implement `createCredentialUser` using `const ctx = await auth.$context`, `ctx.password.hash(password)`, `ctx.internalAdapter.createUser(...)`, and `ctx.internalAdapter.linkAccount({ userId, providerId: "credential", accountId: userId, password: hash })`. Implement bootstrap and call from `src/instrumentation.ts` (`export async function register() { await ensureInitialAdmin(); }`), guarding `process.env.NEXT_RUNTIME === "nodejs"`.

Build login/signup client forms using `authClient.signIn.email`, `authClient.signUp.email`, and `authClient.signIn.social`; show provider buttons only for providers returned from a server component prop list. Style auth pages per the Design values: centered warm card on cream, Fraunces "Welcome home." heading, DM Sans form, provider buttons below the form, calm copy, no marketing imagery. Add `/invite/[token]` page in Task 5.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/unit/auth-providers.test.ts tests/integration/auth.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/auth* src/lib/auth-client.ts src/app/api/auth src/app/'(auth)' src/components/auth src/instrumentation.ts tests
git commit -m "feat: configure Better Auth, auth pages, and admin bootstrap"
```

---

### Task 4: Properties, memberships, authorization

**Files:**
- Create: `src/server/services/authorization.ts`, `src/server/services/properties.ts`, `src/app/api/v1/properties/route.ts`, `src/app/api/v1/properties/[propertyId]/route.ts`, `src/app/api/v1/properties/[propertyId]/members/route.ts`, `src/app/(app)/properties/page.tsx`, `src/app/(app)/properties/[propertyId]/settings/page.tsx`, `src/components/properties/property-form.tsx`, `src/components/properties/member-table.tsx`, `tests/integration/properties.test.ts`, `tests/unit/authorization-roles.test.ts`

**Interfaces:**
- `type PropertyRole = "owner" | "editor" | "viewer"`.
- `getEffectiveRole(actor: Actor, propertyId: string): Promise<PropertyRole | "admin" | null>` — app admin returns `"admin"`; token property scope must match; otherwise lookup `property_members`.
- `requirePropertyAccess(actor: Actor, propertyId: string, minRole?: PropertyRole, mode?: "read" | "write"): Promise<PropertyRole | "admin">` — throws `ForbiddenError`; evaluator checks token read/write scope.
- `listAccessibleProperties(actor: Actor): Promise<Property[]>` — admin gets all non-archived; others get memberships.
- `createProperty(actor, input: { slug?: string; name: string; kind: PropertyKind; address...; currency?: string; timezone?: string; notes?: string }): Promise<Property>` — app admin only; slug generated from name and unique; default `DEFAULT_CURRENCY`; creator gets owner membership.
- `updateProperty(actor, propertyId, input)`, `archiveProperty(actor, propertyId)` (owner/admin), `getPropertyBySlug(actor, slug)`.
- `listMembers(actor, propertyId)`, `addMember(actor, propertyId, userId, role)`, `removeMember(actor, propertyId, userId)` — owner/admin only; cannot remove last owner.

- [ ] **Step 1: Write failing tests**

```ts
it("allows viewers to read but not write and blocks non-members", async () => {
  // seed two properties and users via helpers
  await expect(requirePropertyAccess(viewer, propertyA, "viewer", "read")).resolves.toBe("viewer");
  await expect(requirePropertyAccess(viewer, propertyA, "editor", "write")).rejects.toThrow();
  await expect(requirePropertyAccess(outsider, propertyA, "viewer", "read")).rejects.toThrow();
  await expect(requirePropertyAccess(admin, propertyB, "owner", "write")).resolves.toBe("admin");
});
```

Also assert `listAccessibleProperties(outsider)` returns `[]` and `createProperty` rejects a non-admin.

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/integration/properties.test.ts tests/unit/authorization-roles.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement authorization and property services with Drizzle; generate slugs with `ulid` suffix on collision; hash/validate role. API routes parse with zod and call services; `GET /api/v1/properties` returns `listAccessibleProperties`; `POST` admin-only. Build `/properties` property cards and `/properties/[propertyId]/settings` General/Members tabs with role-aware controls. Write audit events for create/update/archive/member changes.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/integration/properties.test.ts tests/unit/authorization-roles.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/authorization.ts src/server/services/properties.ts src/app/api/v1/properties src/app/'(app)'/properties src/components/properties tests
git commit -m "feat: add properties, memberships, and property-role authorization"
```

---

### Task 5: Invitations and invite acceptance

**Files:**
- Create: `src/server/services/invitations.ts`, `src/app/api/v1/properties/[propertyId]/invitations/route.ts`, `src/app/api/v1/invitations/[token]/accept/route.ts`, `src/app/invite/[token]/page.tsx`, `src/components/auth/invite-accept-form.tsx`, `tests/integration/invitations.test.ts`

**Interfaces:**
- `createInvitation(actor: Actor, propertyId: string, input: { email: string; role: PropertyRole }): Promise<{ invitation: Invitation; token: string; url: string }>` — owner/admin, email normalized lowercase; token is `crypto.randomBytes(32).toString("base64url")`, stored as sha256 hex; expires 7 days; returns raw token once.
- `acceptInvitation(rawToken: string, input: { name: string; password: string }): Promise<{ userId: string; propertyId: string }>` — validates token/expiry/revoked/accepted/email; creates credential user if missing; inserts membership; marks accepted; returns.
- `revokeInvitation(actor, invitationId)`, `listInvitations(actor, propertyId)`.
- Acceptance bypasses `ALLOW_SIGNUP` only for the invited email.

- [ ] **Step 1: Write failing integration tests**

```ts
it("creates a user and membership from an invite, once", async () => {
  const { token, invitation } = await createInvitation(owner, propertyA.id, { email: "new@example.com", role: "editor" });
  expect(invitation.tokenHash).not.toBe(token);
  const accepted = await acceptInvitation(token, { name: "New Person", password: "correct horse battery" });
  expect(accepted.propertyId).toBe(propertyA.id);
  await expect(acceptInvitation(token, { name: "Again", password: "correct horse battery" })).rejects.toThrow();
  const user = await db.query.user.findFirst({ where: eq(user.email, "new@example.com") });
  expect(user?.role).toBe("user");
  expect(await db.query.propertyMembers.findFirst({ where: and(eq(propertyMembers.userId, user!.id), eq(propertyMembers.propertyId, propertyA.id)) })).toBeTruthy();
});

it("rejects expired, revoked, and wrong-email tokens", async () => {
  // seed invite with expiresAt in the past, revoked invite, and accept with mismatched email
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/integration/invitations.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement service with `date-fns` for expiry, constant-time hash comparison, and a transaction for accept. API route `/api/v1/invitations/[token]/accept` accepts `{ name, password }`, calls accept, then signs in via `auth.api.signInEmail({ body, asResponse: true })` and returns the response with the session cookie (or redirects to `/login?invited=1`). `/invite/[token]` page server-validates token metadata and shows the invite form; on success navigate to `/p/<slug>`. Add invitations tab to property settings listing status/expiry with revoke and copy-link actions.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/integration/invitations.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/invitations.ts src/app/api/v1 src/app/invite src/components/auth/invite-accept-form.tsx tests
git commit -m "feat: add property invitations and invite acceptance"
```

---

### Task 6: Admin users, sessions, API token keys

**Files:**
- Create: `src/server/services/users.ts`, `src/server/services/tokens.ts`, `src/app/api/v1/admin/users/route.ts`, `src/app/api/v1/admin/users/[userId]/route.ts`, `src/app/api/v1/tokens/route.ts`, `src/app/api/v1/tokens/[tokenId]/route.ts`, `src/app/(app)/admin/users/page.tsx`, `src/app/(app)/admin/invitations/page.tsx`, `src/app/(app)/admin/audit/page.tsx`, `src/app/(app)/admin/system/page.tsx`, `src/app/(app)/settings/page.tsx`, `src/components/admin/user-table.tsx`, `src/components/settings/token-keys.tsx`, `tests/integration/tokens.test.ts`, `tests/integration/admin-users.test.ts`

**Interfaces:**
- `adminListUsers(actor, query)`, `adminCreateUser(actor, { name, email, password, role })` (uses `createCredentialUser`), `adminSetRole(actor, userId, role)`, `adminBanUser(actor, userId, reason?)`, `adminRevokeSessions(actor, userId)` — app admin only; audit each.
- `createTokenKey(actor, { name, scopes: ("read" | "write")[], propertyId?: string | null, expiresAt?: Date | null }): Promise<{ token: string; record: ApiToken }>` — raw token `hsk_<base64url(32)>`, stored sha256 hash, prefix first 8 chars; gateway property scope must be one the actor can access.
- `listTokenKeys(actor)` — own keys, never includes hash.
- `revokeTokenKey(actor, tokenId)`.
- `verifyApiToken(raw: string): Promise<Actor | null>` — checks hash, revoked, expiry, banned user, updates `last_used_at`; returns `Actor` with scopes and propertyId.
- `getActor(request)` Bearer branch uses `verifyApiToken`.

- [ ] **Step 1: Write failing tests**

```ts
it("shows the key once and enforces scope/property/revocation", async () => {
  const { token, record } = await createTokenKey(editor, { name: "script", scopes: ["read"], propertyId: propertyA.id });
  expect(token.startsWith("hsk_")).toBe(true);
  expect(record.tokenHash).not.toBe(token);
  const actor = await verifyApiToken(token);
  expect(actor?.token?.scopes).toEqual(["read"]);
  await expect(requirePropertyAccess(actor!, propertyA.id, "viewer", "read")).resolves.toBe("editor");
  await expect(requirePropertyAccess(actor!, propertyA.id, "viewer", "write")).rejects.toThrow();
  await expect(requirePropertyAccess(actor!, propertyB.id, "viewer", "read")).rejects.toThrow();
  await revokeTokenKey(editor, record.id);
  expect(await verifyApiToken(token)).toBeNull();
});
```

Also assert non-admin cannot call `adminListUsers`, and banned user sessions are deleted.

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/integration/tokens.test.ts tests/integration/admin-users.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Admin services call Better Auth admin APIs or direct user table updates with audit; for ban/revoke sessions delete `session` rows. Token UI table displays name/prefix/scopes/property/last-used/expiry/status; create dialog displays raw token once with copy + warning. Admin pages: users table create/role/ban/reset/revoke; invitations list; audit table with filters and diff drawer; system page lists configured providers (booleans only). Settings tabs Profile/Sessions/Token keys.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/integration/tokens.test.ts tests/integration/admin-users.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/users.ts src/server/services/tokens.ts src/app/api/v1/admin src/app/api/v1/tokens src/app/'(app)'/admin src/app/'(app)'/settings src/components/admin src/components/settings tests
git commit -m "feat: add admin user management and API token keys"
```

---

### Task 7: App shell, grouped navigation, unified lists

**Files:**
- Create: `src/app/(app)/layout.tsx`, `src/components/app-shell.tsx`, `src/components/command-palette.tsx`, `src/components/nav.ts`, `src/app/(app)/page.tsx`, `src/app/(app)/inventory/page.tsx`, `src/app/(app)/projects/page.tsx`, `src/app/(app)/rooms/page.tsx`, `src/app/(app)/metrics/page.tsx`, `src/app/(app)/datasets/page.tsx`, `src/app/(app)/p/[propertySlug]/layout.tsx`, `src/app/(app)/p/[propertySlug]/page.tsx`, `src/lib/place-filter.ts`, `src/components/list/place-room-filter-bar.tsx`, `tests/unit/navigation.test.ts`, `tests/unit/place-filter.test.ts`

**Interfaces:**
- `visibleNavGroups(isAdmin: boolean): NavGroup[]` — groups `everything` (Overview, Inventory, Projects, Rooms, Pets, Sitting instructions, Metrics, Datasets, Booklets), `places` (Places), and `admin` (admins only); Settings is `visibleFooterNav()`.
- `navHref(href: string): string` — sidebar destinations are stable global routes (no property-slug rewriting).
- `resolvePlaceRoomFilter(...)`, `listFilterHref(...)`, `placeSelectionState(...)`, `roomSelectionState(...)`, `formatFilterCountLabel(...)` — optional `?place=<slug>` / `?room=<roomId>` narrowing with AND semantics, room implies place, clearing place clears room.
- Legacy `/p/<slug>/inventory` and `/p/<slug>/projects` redirect to `/inventory?place=<slug>` and `/projects?place=<slug>`; `/global` redirects to `/`.

- [ ] **Step 1: Write failing tests**

```ts
import { expect, it } from "vitest";
import { visibleNavGroups } from "@/components/nav";

it("groups navigation into Everything, Places, and Admin", () => {
  expect(visibleNavGroups(false).map((g) => g.key)).toEqual(["everything", "places"]);
  expect(visibleNavGroups(true).map((g) => g.key)).toEqual(["everything", "places", "admin"]);
});
it("hides Admin from non-admins", () => {
  expect(visibleNavGroups(false).at(-1)?.key).not.toBe("admin");
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/navigation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`(app)/layout.tsx` loads session; redirects to `/login` when absent; passes actor/admin flag to `AppShell`. Sidebar renders grouped navigation per spec (`visibleNavGroups`), top bar with breadcrumbs, search button, quick-add, alerts placeholder, user menu; no property dropdown or switcher. `command-palette.tsx` with cmdk (shadcn command) navigating the same sidebar labels, jumping to place overviews, and executing "New item/project/metric" placeholders (links to create routes). Property layout resolves `getPropertyBySlug` for actor, 404s if not accessible. Top-level lists render all accessible objects with ownership; Inventory and Projects add the page-level Place/Room filter bar. Style the shell per Design values: warm sidebar, honey active tint with clay indicator, Fraunces wordmark, DM Sans UI, friendly empty states with an accent icon circle and one action; no default neutral theme.

- [ ] **Step 4: Run tests and build**

Run: `npm test -- tests/unit/navigation.test.ts tests/unit/place-filter.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/'(app)' src/components/app-shell.tsx src/components/command-palette.tsx src/components/nav.ts src/components/list src/lib/place-filter.ts tests/unit/navigation.test.ts tests/unit/place-filter.test.ts
git commit -m "feat: add authenticated app shell and unified list navigation"
```

### Task 8: Inventory locations, categories, custom field definitions

**Files:**
- Create: `src/server/validation/inventory.ts`, `src/server/services/inventory/locations.ts`, `categories.ts`, `fieldDefinitions.ts`, `src/app/api/v1/properties/[propertyId]/locations/route.ts`, `locations/[locationId]/route.ts`, `categories/route.ts`, `categories/[categoryId]/route.ts`, `field-definitions/route.ts`, `field-definitions/[definitionId]/route.ts`, `src/components/inventory/location-tree.tsx`, `category-manager.tsx`, `field-definition-manager.tsx`, `tests/integration/inventory-taxonomy.test.ts`

**Interfaces:**
- `listLocations(actor, propertyId)`, `createLocation(actor, propertyId, { name, kind, parentId?, notes? })`, `updateLocation(actor, locationId, input)`, `archiveLocation(actor, locationId)`.
- `listCategories(actor, propertyId)`, `createCategory(actor, propertyId, { name, description?, color? })`, `updateCategory(actor, categoryId, input)`, `archiveCategory(actor, categoryId)`.
- `listFieldDefinitions(actor, propertyId)`, `createFieldDefinition(actor, propertyId, { key, label, type, options?, required? })`, `updateFieldDefinition(actor, definitionId, input)`.
- `validateCustomFields(propertyId: string, values: Record<string, unknown>): Promise<Record<string, unknown>>` — rejects unknown/required/typed-invalid values; `type` is `text | number | date | boolean | select`.
- Location parent and item/child must belong to the same property; reject cycles; category names unique per property; seed defaults (electronics, furniture, appliances, tools, documents, valuables, other) when a property is created.

- [ ] **Step 1: Write failing tests**

```ts
it("rejects a location cycle across properties and duplicates", async () => {
  const root = await createLocation(editor, propertyA.id, { name: "Garage", kind: "building" });
  const child = await createLocation(editor, propertyA.id, { name: "Shelf", kind: "storage", parentId: root.id });
  await expect(updateLocation(editor, root.id, { parentId: child.id })).rejects.toThrow(/cycle/i);
  await expect(createLocation(editor, propertyA.id, { name: "Boat", kind: "other", parentId: otherLocation.id })).rejects.toThrow();
  await expect(createCategory(editor, propertyA.id, { name: "Tools" })).rejects.toThrow();
});

it("validates typed custom fields", async () => {
  await createFieldDefinition(owner, propertyA.id, { key: "voltage", label: "Voltage", type: "number", required: true });
  await expect(validateCustomFields(propertyA.id, {})).rejects.toThrow();
  await expect(validateCustomFields(propertyA.id, { voltage: 120 })).resolves.toEqual({ voltage: 120 });
  await expect(validateCustomFields(propertyA.id, { voltage: "high" })).rejects.toThrow();
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/integration/inventory-taxonomy.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement services with Drizzle; scope every lookup by property and actor role; write audit events. Add validation schemas. UI: location tree with indentation/counts, add/edit/archive dialogs; category manager; field definition manager. Wire tabs into `/p/[propertySlug]/inventory` later in Task 9.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/integration/inventory-taxonomy.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/inventory src/server/validation/inventory.ts src/app/api/v1/properties/'[propertyId]' src/components/inventory tests/integration/inventory-taxonomy.test.ts
git commit -m "feat: add locations, categories, and custom field definitions"
```

---

### Task 9: Inventory items, search/views, item detail

**Files:**
- Create: `src/server/services/inventory/items.ts`, `src/server/validation/items.ts`, `src/app/api/v1/properties/[propertyId]/items/route.ts`, `src/app/api/v1/items/[itemId]/route.ts`, `src/app/api/v1/properties/[propertyId]/items/bulk/route.ts`, `src/app/(app)/p/[propertySlug]/inventory/page.tsx`, `src/app/(app)/p/[propertySlug]/inventory/items/[itemId]/page.tsx`, `src/components/inventory/item-table.tsx`, `item-gallery.tsx`, `item-filters.tsx`, `item-detail.tsx`, `item-form.tsx`, `bulk-action-bar.tsx`, `tests/integration/items.test.ts`

**Interfaces:**
- `ItemStatus = "owned" | "loaned" | "sold" | "disposed" | "lost"`; `ItemCondition = "new" | "good" | "fair" | "poor" | "unknown"`.
- `listItems(actor, propertyId, query: ItemListQuery): Promise<{ rows: Item[]; total: number }>` — `query` supports `q`, `locationId` (subtree), `categoryId`, `status`, `condition`, `tag`, `warrantyBefore`, `maintenanceDue`, `minValueCents`, `maxValueCents`, `hasAttachments`, `page`, `limit`, `sort`.
- `getItem(actor, itemId)`, `createItem(actor, propertyId, input)`, `updateItem(actor, itemId, input)`, `archiveItem(actor, itemId)`.
- `bulkUpdateItems(actor, propertyId, { ids: string[]; action: "move" | "tag" | "categorize" | "archive"; locationId?: string; tag?: string; categoryId?: string }): Promise<void>`.
- `purgeItem(actor: Actor, itemId: string): Promise<void>` — app admin only; permanently deletes the item and dependent rows after confirmation; writes audit.
- Item creation assigns `asset_tag` (Task 13 helper) when blank; `external_id` upsert when supplied; creator can set all metadata fields on the spec's item schema.

- [ ] **Step 1: Write failing tests**

```ts
it("filters items within access and returns 404 across properties", async () => {
  const a = await createItem(editor, propertyA.id, { name: "HVAC Unit", condition: "good", status: "owned", quantity: 1, purchaseCostCents: 420000, currentValueCents: 300000 });
  await createItem(editor, propertyB.id, { name: "Other HVAC", condition: "good", status: "owned", quantity: 1 });
  const res = await listItems(editor, propertyA.id, { q: "hvac", minValueCents: 100000, hasAttachments: false });
  expect(res.total).toBe(1);
  expect(res.rows[0].id).toBe(a.id);
  await expect(getItem(editor, otherPropertyItem.id)).rejects.toThrow();
});

it("rejects viewer writes and bulk edits across properties", async () => {
  await expect(createItem(viewer, propertyA.id, { name: "No", condition: "new", status: "owned", quantity: 1 })).rejects.toThrow();
  await expect(bulkUpdateItems(editor, propertyA.id, { ids: [otherPropertyItem.id], action: "archive" })).rejects.toThrow();
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/integration/items.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement service with Drizzle filters; use `ilike`/`to_tsvector` for `q`, recursive CTE or materialized path for location subtree, joins for attachments; pagination max 200. API routes: GET/POST `/properties/[propertyId]/items`, GET/PATCH/DELETE `/items/[itemId]` (DELETE archives), POST `/properties/[propertyId]/items/bulk`. Build inventory page with tabs (Items/Locations/Categories/Maintenance/Reports), toolbar, table/gallery/by-location views, filter chips, bulk action bar. Item detail header and tabs; Overview tab rendering every metadata group (identity, identifiers, location/containment, money, warranty, stock, custom fields, notes); other tabs show placeholders until Tasks 10–13. Bulk actions call API and invalidate data. Apply Design values: comfortable 44–48px table rows with warm hover, soft tinted status badges, one primary action (New item), calm empty states with a friendly next step, no spreadsheet-default density.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/integration/items.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/inventory/items.ts src/server/validation/items.ts src/app/api/v1/properties/'[propertyId]'/items src/app/api/v1/items src/app/'(app)'/p/'[propertySlug]'/inventory src/components/inventory tests/integration/items.test.ts
git commit -m "feat: add inventory items, search, views, and bulk actions"
```

---

### Task 10: Attachments, thumbnails, gallery UI

**Files:**
- Create: `src/server/storage/files.ts`, `src/server/storage/images.ts`, `src/server/services/inventory/attachments.ts`, `src/app/api/v1/attachments/route.ts`, `src/app/api/v1/attachments/[attachmentId]/route.ts`, `src/app/api/v1/attachments/[attachmentId]/thumbnail/route.ts`, `src/components/attachments/upload-dropzone.tsx`, `attachment-gallery.tsx`, `attachment-preview-dialog.tsx`, `tests/integration/attachments.test.ts`, `tests/unit/image-processing.test.ts`

**Interfaces:**
- `validateUpload(file: { size: number; type: string }): void` — allow MIME `image/jpeg|png|webp|gif`, `application/pdf`, `text/plain`, `text/csv`, `application/json`; max `MAX_UPLOAD_MB`.
- `saveUpload(actor, input: { propertyId: string; entityType: AttachmentEntityType; entityId: string; kind: AttachmentKind; file: File; caption?: string }): Promise<Attachment>` — verifies entity belongs to property and actor can write; stores random key `UPLOAD_DIR/<propertyId>/<uuid>`; for images creates thumbnail and strips EXIF; rejects invalid.
- `getAttachment(actor, attachmentId): Promise<Attachment>`; `readAttachmentFile(actor, attachmentId): Promise<{ attachment: Attachment; stream: ReadableStream }>`; `deleteAttachment(actor, attachmentId)`; `setPrimaryPhoto(actor, itemId, attachmentId)`.
- `stripExif(input: Buffer): Promise<{ buffer: Buffer; thumbnail: Buffer }>` using sharp `.rotate().withMetadata({ orientation: 1 })` then `.jpeg()`.
- Export `EntityType = "item" | "maintenance_log" | "item_loan" | "project" | "task" | "project_expense" | "metric" | "dataset_row"`.

- [ ] **Step 1: Write failing tests**

```ts
it("rejects disallowed and oversized uploads", () => {
  expect(() => validateUpload({ size: 100, type: "text/html" })).toThrow();
  expect(() => validateUpload({ size: (26 * 1024 * 1024), type: "image/png" })).toThrow();
  expect(() => validateUpload({ size: 100, type: "image/png" })).not.toThrow();
});
it("serves an attachment only to users with access to its property", async () => {
  const att = await saveUpload(editor, { propertyId: propertyA.id, entityType: "item", entityId: itemA.id, kind: "photo", file: fixturePng, caption: "Front" });
  const got = await readAttachmentFile(outsider, att.id);
  // expect rejection; editor gets stream
});
it("strips EXIF metadata from images", async () => {
  const { buffer } = await stripExif(await readFile("tests/fixtures/gps-photo.jpg"));
  const meta = await sharp(buffer).metadata();
  expect(meta.exif).toBeUndefined();
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/image-processing.test.ts tests/integration/attachments.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement `files.ts` with `fs/promises` storage, `crypto.randomUUID()`, path traversal guard; `images.ts` with sharp for thumbnails (max 320px) and EXIF strip. Service checks owning entity via domain-specific lookup (item, maintenance log, loan, project, task, expense, metric, dataset row). Upload route uses `request.formData()`, validates, calls service. Download route returns file with `Content-Type`, `Content-Disposition: inline` for images/PDF and `attachment` otherwise; authorization before stream. Thumbnail route streams thumbnail. UI: drag-and-drop upload progress, gallery grid with kind badges, captions, primary star, preview dialog/lightbox, file list/download/delete; style per Design values (soft tinted kind badges, warm card frames, calm upload errors, empty state with one action).

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/unit/image-processing.test.ts tests/integration/attachments.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/storage src/server/services/inventory/attachments.ts src/app/api/v1/attachments src/components/attachments tests
git commit -m "feat: add authenticated attachments, thumbnails, and photo gallery"
```

---

### Task 11: Maintenance plans, completion logs, alerts

**Files:**
- Create: `src/server/services/inventory/maintenance.ts`, `src/app/api/v1/properties/[propertyId]/maintenance/plans/route.ts`, `plans/[planId]/route.ts`, `plans/[planId]/logs/route.ts`, `src/app/(app)/p/[propertySlug]/inventory/maintenance/page.tsx`, `src/components/maintenance/maintenance-section.tsx`, `maintenance-plan-form.tsx`, `completion-dialog.tsx`, `src/server/services/overview.ts` (alert query), `tests/unit/maintenance-dates.test.ts`, `tests/integration/maintenance.test.ts`

**Interfaces:**
- `type IntervalUnit = "days" | "weeks" | "months" | "years"`.
- `computeNextDue(plan: { intervalValue: number; intervalUnit: IntervalUnit; lastPerformedOn: Date | null; createdAt: Date }, now?: Date): Date` — uses calendar arithmetic; month-end clamps (Jan 31 + 1 month = Feb 28); if never performed, base is `createdAt`.
- `listPlans(actor, propertyId, filter: "all" | "overdue" | "upcoming" | "active")`, `createPlan(actor, propertyId, input: { itemId, name, instructions?, partsNeeded?, provider?, contact?, intervalValue, intervalUnit, estimatedCostCents? })`, `updatePlan(actor, planId, input)`, `archivePlan(actor, planId)`.
- `logMaintenance(actor, planId, input: { performedOn: Date; costCents?: number; notes?: string }): Promise<{ log: MaintenanceLog; plan: MaintenancePlan }>` — one transaction; updates `last_performed_on` and `next_due_on`; creates audit + log.
- `getAlerts(actor, propertyId): Promise<Alert[]>` — maintenance overdue/upcoming, warranty expiry, item expiry, low stock, overdue loans; `Alert = { kind: "maintenance" | "warranty" | "expiry" | "low_stock" | "loan"; severity: "overdue" | "warning"; entityType: string; entityId: string; title: string; dueOn?: string }`.

- [ ] **Step 1: Write failing tests**

```ts
it("clamps month-end next-due dates", () => {
  expect(format(computeNextDue({ intervalValue: 1, intervalUnit: "months", lastPerformedOn: new Date("2026-01-31T12:00:00Z"), createdAt: new Date("2025-01-01T00:00:00Z") }), "yyyy-MM-dd")).toBe("2026-02-28");
});
it("logs completion and advances the plan in one transaction", async () => {
  const plan = await createPlan(editor, propertyA.id, { itemId: itemA.id, name: "Change filter", intervalValue: 3, intervalUnit: "months" });
  const { plan: updated } = await logMaintenance(editor, plan.id, { performedOn: new Date("2026-03-15"), costCents: 4500, notes: "MERV 11" });
  expect(updated.lastPerformedOn?.toISOString().slice(0, 10)).toBe("2026-03-15");
  expect(await getAlerts(editor, propertyA.id)).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "maintenance" })]));
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/maintenance-dates.test.ts tests/integration/maintenance.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement `computeNextDue` with `date-fns` (`addDays/addWeeks/addMonths/addYears`); use `startOfDay` UTC normalization. Service queries grouped by due state; alerts compute windows from config. API routes; UI maintenance tab with summary cards, table, completion dialog; item detail Maintenance tab uses same section; overview alert query used in Task 17. Add `/inventory/maintenance` page and tab link.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/unit/maintenance-dates.test.ts tests/integration/maintenance.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/inventory/maintenance.ts src/server/services/overview.ts src/app/api/v1/properties/'[propertyId]'/maintenance src/app/'(app)'/p/'[propertySlug]'/inventory/maintenance src/components/maintenance tests
git commit -m "feat: add maintenance plans, logs, and household alerts"
```

---

### Task 12: Item loans, containers, typed item links

**Files:**
- Create: `src/server/services/inventory/loans.ts`, `links.ts`, `src/app/api/v1/properties/[propertyId]/loans/route.ts`, `src/app/api/v1/loans/[loanId]/return/route.ts`, `src/app/api/v1/items/[itemId]/links/route.ts`, `src/app/api/v1/items/[itemId]/loans/route.ts`, `src/components/inventory/loan-section.tsx`, `related-items.tsx`, `tests/integration/loans-links.test.ts`

**Interfaces:**
- `createLoan(actor, itemId, { borrowerName, borrowerContact?, dueOn?, notes? })` — sets item `status = "loaned"`; rejects an already-open loan.
- `returnLoan(actor, loanId, { returnedOn?: Date; notes?: string })` — sets `returned_on`; sets item status `owned` when no other open loan.
- `listLoans(actor, itemId)`.
- `linkItems(actor, itemId, { relatedItemId, relation: "accessory_of" | "component_of" | "spare_for" | "related", notes? })`; `unlinkItem(actor, linkId)`; `listLinks(actor, itemId)`.
- `updateItemParent(actor, itemId, { parentItemId: string | null })` — cycles rejected; same property enforced.

- [ ] **Step 1: Write failing tests**

```ts
it("tracks open/returned loans and rejects duplicates", async () => {
  const loan = await createLoan(editor, itemA.id, { borrowerName: "Sam", dueOn: new Date("2026-01-10") });
  expect((await getItem(editor, itemA.id)).status).toBe("loaned");
  await expect(createLoan(editor, itemA.id, { borrowerName: "Alex" })).rejects.toThrow();
  await returnLoan(editor, loan.id, {});
  expect((await getItem(editor, itemA.id)).status).toBe("owned");
});

it("rejects self, cross-property, and cyclic links", async () => {
  await expect(linkItems(editor, itemA.id, { relatedItemId: otherPropertyItem.id, relation: "related" })).rejects.toThrow();
  await expect(linkItems(editor, itemA.id, { relatedItemId: itemA.id, relation: "related" })).rejects.toThrow();
  await expect(updateItemParent(editor, parentA.id, { parentItemId: childA.id })).rejects.toThrow(/cycle/i);
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/integration/loans-links.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement services with transaction for loan status; item links validate same property and relation enum; parent cycle check walks ancestors. Add audit events. UI on item detail: Loans tab with current loan + history + return dialog; Related items tab with container and links; add loan/link dialogs.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/integration/loans-links.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/inventory/loans.ts src/server/services/inventory/links.ts src/app/api/v1 src/components/inventory/loan-section.tsx src/components/inventory/related-items.tsx tests/integration/loans-links.test.ts
git commit -m "feat: add item loans, containers, and typed item links"
```

---

### Task 13: Asset tags, QR labels, valuation/insurance report

**Files:**
- Create: `src/server/services/inventory/labels.ts`, `reports.ts`, `src/app/api/v1/items/[itemId]/label/route.ts`, `src/app/api/v1/properties/[propertyId]/reports/insurance/route.ts`, `src/app/(app)/p/[propertySlug]/inventory/reports/page.tsx`, `src/components/inventory/qr-label-dialog.tsx`, `insurance-report.tsx`, `tests/integration/labels-reports.test.ts`

**Interfaces:**
- `ensureAssetTag(propertyId: string, itemId: string): Promise<string>` — if missing, assigns `H-` + zero-padded 6-digit sequence per property; unique constraint retry; returns tag.
- `getItemLabel(actor, itemId): Promise<{ itemId: string; assetTag: string; url: string; qrDataUrl: string }>` — URL is `${APP_URL}/p/${slug}/inventory/items/${id}`; QR via `qrcode.toDataURL`.
- `getInsuranceReport(actor, propertyId, filters: { locationId?: string; categoryId?: string; status?: ItemStatus; missingDocuments?: boolean }): Promise<{ totalsByCurrency: Record<string, { count: number; purchaseCostCents: number; currentValueCents: number; replacementCostCents: number; insuredValueCents: number }>; groups: Array<{ key: string; items: Item[] }>; missingPhotoCount: number; missingReceiptCount: number }>`.

- [ ] **Step 1: Write failing tests**

```ts
it("assigns unique asset tags and builds the item deep link", async () => {
  const item = await createItem(editor, propertyA.id, { name: "Camera", condition: "good", status: "owned", quantity: 1 });
  const tag = await ensureAssetTag(propertyA.id, item.id);
  expect(tag).toMatch(/^H-\d{6}$/);
  const label = await getItemLabel(editor, item.id);
  expect(label.url).toContain(`/p/${propertyA.slug}/inventory/items/${item.id}`);
  expect(label.qrDataUrl).toMatch(/^data:image\/png;base64,/);
});

it("groups insurance totals by currency and finds missing documents", async () => {
  const report = await getInsuranceReport(editor, propertyA.id, { missingDocuments: true });
  expect(report.totalsByCurrency.USD.count).toBeGreaterThan(0);
  expect(report.missingReceiptCount).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/integration/labels-reports.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement asset tag allocation in a transaction with retry on unique violation; label route returns QR data URL. Report service aggregates by currency and requested grouping, counts items without photo/receipt attachments, enforces property access. UI: QR dialog with printable label (asset tag + QR + name), print CSS; Reports tab with filters, totals cards, preview table, Print button (`window.print()`), CSV/JSON export links. Add audit for label generation? optional but audit export.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/integration/labels-reports.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/inventory/labels.ts src/server/services/inventory/reports.ts src/app/api/v1/items/'[itemId]'/label src/app/api/v1/properties/'[propertyId]'/reports src/app/'(app)'/p/'[propertySlug]'/inventory/reports src/components/inventory/qr-label-dialog.tsx src/components/inventory/insurance-report.tsx tests
git commit -m "feat: add QR asset labels and insurance/valuation report"
```

---

### Task 14: Projects, tasks, expenses backend

**Files:**
- Create: `src/server/validation/projects.ts`, `src/server/services/projects.ts`, `src/app/api/v1/properties/[propertyId]/projects/route.ts`, `src/app/api/v1/projects/[projectId]/route.ts`, `src/app/api/v1/projects/[projectId]/tasks/route.ts`, `src/app/api/v1/tasks/[taskId]/route.ts`, `src/app/api/v1/projects/[projectId]/expenses/route.ts`, `tests/integration/projects.test.ts`

**Interfaces:**
- `listProjects(actor, propertyId, query)`, `getProject(actor, projectId)`, `createProject(actor, propertyId, input)`, `updateProject(actor, projectId, input)`, `archiveProject(actor, projectId)`.
- `createTask(actor, projectId, input: { title, description?, status?, assigneeId?, dueDate?, estimatedCostCents?, sortOrder? })`, `updateTask(actor, taskId, input)`, `archiveTask(actor, taskId)`.
- `createExpense(actor, projectId, { description, amountCents, incurredOn, category?, taskId?, attachmentId? })`, `listExpenses(actor, projectId)`.
- `getProjectSummary(actor, projectId): Promise<{ budgetCents: number; actualCents: number; remainingCents: number; percentUsed: number; overBudget: boolean }>` — `actualCents` is the sum of `project_expenses.amount_cents`.

- [ ] **Step 1: Write failing tests**

```ts
it("computes budget summary from expenses and scopes tasks", async () => {
  const project = await createProject(editor, propertyA.id, { name: "Kitchen remodel", status: "active", priority: "high", budgetCents: 1000000 });
  await createExpense(editor, project.id, { description: "Cabinets", amountCents: 250000, incurredOn: new Date("2026-02-01") });
  const summary = await getProjectSummary(editor, project.id);
  expect(summary.actualCents).toBe(250000);
  expect(summary.remainingCents).toBe(750000);
  expect(summary.overBudget).toBe(false);
  await expect(createTask(editor, project.id, { title: "Demo", assigneeId: outsider.id })).rejects.toThrow();
});
```

Also assert viewer cannot create a project and cross-property `getProject` rejects.

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/integration/projects.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement services with Drizzle; validate status/priority enums; assignee must have property access; expense attachment must belong to project property; audit all mutations. API routes under `/api/v1`. Money is integer cents.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/integration/projects.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/projects.ts src/server/validation/projects.ts src/app/api/v1 tests/integration/projects.test.ts
git commit -m "feat: add projects, tasks, expenses, and budget summaries"
```

---

### Task 15: Projects UI

**Files:**
- Create: `src/app/(app)/p/[propertySlug]/projects/page.tsx`, `src/app/(app)/p/[propertySlug]/projects/[projectId]/page.tsx`, `src/components/projects/project-table.tsx`, `project-form.tsx`, `project-summary-cards.tsx`, `task-board.tsx`, `task-list.tsx`, `expense-table.tsx`, `tests/unit/project-display.test.ts`

**Interfaces:**
- `budgetState(budgetCents: number, actualCents: number): { percent: number; tone: "ok" | "warning" | "over" }` — `over` when actual > budget, `warning` when percent >= 80, else `ok`.
- `groupTasksByStatus(tasks: Task[]): Record<"todo" | "in_progress" | "blocked" | "done", Task[]>`.

- [ ] **Step 1: Write failing tests**

```ts
it("classifies budget tone", () => {
  expect(budgetState(1000, 799).tone).toBe("ok");
  expect(budgetState(1000, 800).tone).toBe("warning");
  expect(budgetState(1000, 1001).tone).toBe("over");
});
it("groups tasks without dropping statuses", () => {
  expect(groupTasksByStatus([task("todo", "a"), task("done", "b")]).done).toHaveLength(1);
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/project-display.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Build projects list with table/card toggle, filters, budget bars; project detail with summary cards and tabs Overview/Tasks/Expenses/Files/History; task board/list toggle and create/edit dialogs; expense table with receipt attachments; file tab reuses attachment gallery; history uses audit timeline. Wire actions to API routes and show toasts. Apply Design values: warm cards, soft-tinted status/priority badges, budget bars in sage/honey/brick tones, comfortable task cards, calm empty states, no dense default table.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/unit/project-display.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/'(app)'/p/'[propertySlug]'/projects src/components/projects tests/unit/project-display.test.ts
git commit -m "feat: add project management UI with tasks and expenses"
```

### Task 16: Metrics, readings, aggregation backend

**Files:**
- Create: `src/server/validation/metrics.ts`, `src/server/services/metrics.ts`, `src/app/api/v1/properties/[propertyId]/metrics/route.ts`, `src/app/api/v1/metrics/[metricId]/route.ts`, `src/app/api/v1/metrics/[metricId]/readings/route.ts`, `tests/unit/metrics-aggregation.test.ts`, `tests/integration/metrics.test.ts`

**Interfaces:**
- `MetricKind = "measurement" | "currency" | "count" | "ratio"`; `Aggregation = "sum" | "avg" | "last" | "max" | "min"`.
- `aggregateReadings(values: number[], aggregation: Aggregation): number | null` — empty returns `null`; `last` is the value with the latest `recordedOn`.
- `listMetrics(actor, propertyId)`, `createMetric(actor, propertyId, input: { name, description?, kind, unit, category?, aggregation, targetValue?, isActive? })`, `updateMetric(actor, metricId, input)`, `archiveMetric(actor, metricId)`.
- `addReading(actor, metricId, { value, recordedOn, notes? })` — for `kind = "currency"`, validate/round to 2 decimals before insert; `listReadings(actor, metricId, { from?, to? })`.
- `getMetricSeries(actor, metricId, { from, to, bucket: "day" | "week" | "month" }): Promise<Array<{ bucketStart: string; value: number | null }>>` — buckets readings, applies metric aggregation.

- [ ] **Step 1: Write failing tests**

```ts
it("aggregates by every supported mode", () => {
  expect(aggregateReadings([1, 2, 3], "sum")).toBe(6);
  expect(aggregateReadings([1, 2, 3], "avg")).toBe(2);
  expect(aggregateReadings([1, 2, 3], "max")).toBe(3);
  expect(aggregateReadings([1, 2, 3], "min")).toBe(1);
  expect(aggregateReadings([], "avg")).toBeNull();
});
it("rounds currency readings and applies target", async () => {
  const m = await createMetric(editor, propertyA.id, { name: "Electric bill", kind: "currency", unit: "USD", aggregation: "sum", targetValue: 180 });
  const r = await addReading(editor, m.id, { value: 123.456, recordedOn: new Date("2026-03-01") });
  expect(r.value).toBe(123.46);
  const series = await getMetricSeries(editor, m.id, { from: new Date("2026-03-01"), to: new Date("2026-03-31"), bucket: "month" });
  expect(series[0].value).toBe(123.46);
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/metrics-aggregation.test.ts tests/integration/metrics.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement metric and reading services with Drizzle; `numeric` values parsed to number; `getMetricSeries` groups by `date_trunc(bucket, recorded_on)` and applies aggregation in app code or SQL; property scoping; audit each mutation. API routes with zod validation; list returns metric cards with latest reading and target delta. Integration tests also cover cross-property `getMetricSeries` rejection.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/unit/metrics-aggregation.test.ts tests/integration/metrics.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/metrics.ts src/server/validation/metrics.ts src/app/api/v1 tests/unit/metrics-aggregation.test.ts tests/integration/metrics.test.ts
git commit -m "feat: add metrics, readings, and aggregation"
```

---

### Task 17: Metrics UI and property overview dashboard

**Files:**
- Modify: `src/server/services/overview.ts` (add `getOverview`)
- Create: `src/app/(app)/p/[propertySlug]/metrics/page.tsx`, `src/app/(app)/p/[propertySlug]/metrics/[metricId]/page.tsx`, `src/app/(app)/p/[propertySlug]/page.tsx` (replace placeholder), `src/app/(app)/page.tsx` (portfolio), `src/components/metrics/metric-cards.tsx`, `metric-chart.tsx`, `reading-table.tsx`, `reading-form.tsx`, `src/components/overview/kpi-cards.tsx`, `alert-queue.tsx`, `recent-activity.tsx`, `portfolio-cards.tsx`, `tests/unit/overview.test.ts`, `tests/integration/overview.test.ts`

**Interfaces:**
- `getOverview(actor, propertyId): Promise<Overview>` — `{ inventoryCount, totalsByCurrency: Record<string, { count; currentValueCents; purchaseCostCents }>, activeProjects, overdueTasks, maintenanceDue, warrantiesExpiring, expiringItems, lowStock, openLoans, alerts: Alert[], recentAudit: AuditEvent[] }`.
- `getPortfolioOverview(actor): Promise<{ properties: Array<{ id; slug; name; kind; inventoryCount; activeProjects; openAlertCount; totalsByCurrency: Record<string, { currentValueCents: number; count: number }> }>; alerts: Alert[] }>` — cross-property cards, money grouped by currency.
- `buildChartSeries(readings: Reading[], from: Date, to: Date, bucket: string): ChartPoint[]` (used by metric chart).
- `formatMetricDelta(latest: number | null, target: number | null, aggregation: Aggregation): { value: number | null; tone: "ok" | "warn" | "none" }`.

- [ ] **Step 1: Write failing tests**

```ts
it("counts overview alerts for a property only", async () => {
  const overview = await getOverview(editor, propertyA.id);
  expect(overview.inventoryCount).toBeGreaterThan(0);
  expect(overview.totalsByCurrency.USD).toBeTruthy();
  expect(overview.alerts.every((a) => a.entityId !== otherPropertyItem.id)).toBe(true);
});
it("marks target overruns", () => {
  expect(formatMetricDelta(250, 200, "sum").tone).toBe("warn");
  expect(formatMetricDelta(150, 200, "sum").tone).toBe("ok");
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/overview.test.ts tests/integration/overview.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Add `getOverview` and `getPortfolioOverview` querying counts and alerts with property access; metric pages show cards with latest value/target delta/sparkline, metric detail with range selector, chart (`MetricChart` using shadcn chart/Recharts) with data-table fallback, readings table and inline add/edit. Property overview page renders KPI cards, alert queue grouped by severity with record links, recent audit list, metric chart cards. Replace `/p/[propertySlug]` placeholder and implement `/` as property cards with per-property summaries and currency-grouped totals. Apply Design values: "Your home at a glance" framing, warm chart ramp, calm alert wording ("3 things need a little attention"), soft-tinted severity badges, generous spacing, no bento dashboard.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/unit/overview.test.ts tests/integration/overview.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/overview.ts src/app/'(app)'/p/'[propertySlug]' src/components/metrics src/components/overview tests
git commit -m "feat: add metrics UI and property overview dashboard"
```

---

### Task 18: Datasets and typed rows backend

**Files:**
- Create: `src/server/validation/datasets.ts`, `src/server/services/datasets.ts`, `src/app/api/v1/properties/[propertyId]/datasets/route.ts`, `src/app/api/v1/datasets/[datasetId]/route.ts`, `src/app/api/v1/datasets/[datasetId]/rows/route.ts`, `src/app/api/v1/datasets/[datasetId]/rows/[rowId]/route.ts`, `src/app/api/v1/datasets/[datasetId]/columns/route.ts`, `tests/unit/dataset-validation.test.ts`, `tests/integration/datasets.test.ts`

**Interfaces:**
- `ColumnDef = { key: string; label: string; type: "text" | "number" | "date" | "boolean" | "select" | "url"; required?: boolean; options?: string[] }`.
- `validateDatasetRow(columns: ColumnDef[], data: Record<string, unknown>): Record<string, unknown>` — rejects unknown keys, missing required, wrong type, select value not in options, invalid date/url/number.
- `listDatasets(actor, propertyId)`, `createDataset(actor, propertyId, { name, description?, columns: ColumnDef[] })`, `updateDataset(actor, datasetId, input)`, `archiveDataset(actor, datasetId)`.
- `listRows(actor, datasetId, query)`, `createRow(actor, datasetId, { data, externalId? })`, `updateRow(actor, rowId, input)`, `archiveRow(actor, rowId)`.
- `updateColumns(actor, datasetId, columns: ColumnDef[])` — column `key`s immutable once rows exist (only labels/options/required may change; adding new keys allowed).

- [ ] **Step 1: Write failing tests**

```ts
it("validates row values against column definitions", () => {
  const columns = [
    { key: "title", label: "Title", type: "text" as const, required: true },
    { key: "level", label: "Level", type: "select" as const, options: ["low", "high"] },
    { key: "amount", label: "Amount", type: "number" as const },
  ];
  expect(() => validateDatasetRow(columns, { title: "A", level: "high", amount: 2 })).not.toThrow();
  expect(() => validateDatasetRow(columns, { level: "medium" })).toThrow();
  expect(() => validateDatasetRow(columns, { title: "A", extra: 1 })).toThrow();
});
it("rejects removing a column key once rows exist", async () => {
  const ds = await createDataset(editor, propertyA.id, { name: "Books", columns: [{ key: "title", label: "Title", type: "text", required: true }] });
  await createRow(editor, ds.id, { data: { title: "Dune" } });
  await expect(updateColumns(editor, ds.id, [{ key: "name", label: "Name", type: "text", required: true }])).rejects.toThrow(/immutable/i);
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/dataset-validation.test.ts tests/integration/datasets.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement validation and services with Drizzle; row `data` jsonb validated on every write; `external_id` unique per dataset; property scoping; audit mutations. API routes for datasets, rows, columns. Integration tests include cross-property access and viewer write rejection.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/unit/dataset-validation.test.ts tests/integration/datasets.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/datasets.ts src/server/validation/datasets.ts src/app/api/v1 tests/unit/dataset-validation.test.ts tests/integration/datasets.test.ts
git commit -m "feat: add typed datasets and row validation"
```

---

### Task 19: Datasets grid UI

**Files:**
- Create: `src/app/(app)/p/[propertySlug]/datasets/page.tsx`, `src/app/(app)/p/[propertySlug]/datasets/[datasetId]/page.tsx`, `src/components/datasets/dataset-grid.tsx`, `column-editor.tsx`, `row-sheet.tsx`, `dataset-form.tsx`, `tests/unit/dataset-display.test.ts`

**Interfaces:**
- `cellInputType(type: ColumnDef["type"]): "text" | "number" | "date" | "checkbox" | "url"`.
- `formatCellValue(value: unknown, type: ColumnDef["type"]): string` — booleans `Yes/No`, dates `yyyy-MM-dd`, null/undefined `""`.

- [ ] **Step 1: Write failing tests**

```ts
it("formats booleans, dates, and empty cells", () => {
  expect(formatCellValue(true, "boolean")).toBe("Yes");
  expect(formatCellValue(new Date("2026-03-05T00:00:00Z"), "date")).toBe("2026-03-05");
  expect(formatCellValue(null, "text")).toBe("");
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/dataset-display.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Build datasets list with row/column counts; dataset page with TanStack Table grid, inline typed editing, add-row row, filter/sort/pagination, row sheet, column editor validating immutable keys, highlighted validation errors, empty state with CSV import link. Wire to API. Apply Design values: warm grid chrome, comfortable rows, honey-tinted selection, brick validation text, one primary action, and calm helper copy; keep the grid scannable rather than harsh.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/unit/dataset-display.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/'(app)'/p/'[propertySlug]'/datasets src/components/datasets tests/unit/dataset-display.test.ts
git commit -m "feat: add datasets grid and column editor UI"
```

---

### Task 20: CSV export/import with dry-run and atomic commit

**Files:**
- Create: `src/server/services/importExport/csv.ts`, `import.ts`, `src/app/api/v1/export/[propertyId]/csv/[module]/route.ts`, `src/app/api/v1/import/[propertyId]/route.ts`, `src/server/validation/import.ts`, `src/components/import-export/import-dialog.tsx`, `export-menu.tsx`, `tests/unit/csv.test.ts`, `tests/integration/import-export.test.ts`

**Interfaces:**
- `parseCsv(text: string): string[][]` — RFC 4180 quoting, CRLF/LF; `stringifyCsv(rows: unknown[][]): string`.
- `exportModuleCsv(actor, propertyId, module: ExportModule): Promise<{ filename: string; csv: string }>` — modules: `items`, `maintenance_plans`, `maintenance_logs`, `item_loans`, `item_links`, `item_field_definitions`, `projects`, `tasks`, `expenses`, `metrics`, `readings`, `dataset_rows`, `audit`. Dataset rows require `datasetId` query.
- `mapHeaders(headers: string[], module: ExportModule): { mapped: Record<string, string>; unknown: string[] }` — canonical names plus documented aliases; unknown reported.
- `dryRunImport(actor, propertyId, input: { module: ImportModule; csv: string; datasetId?: string; onConflict?: "skip" | "update" }): Promise<{ counts: { total; valid; invalid }; errors: Array<{ row: number; field?: string; message: string }>; preview: unknown[]; previewToken: string }>` — no writes.
- `commitImport(actor, propertyId, input: { module; csv; datasetId?; onConflict?; previewToken: string }): Promise<{ inserted: number; updated: number; skipped: number; errors: [] }>` — verifies token, transaction, applies. Token is HMAC-SHA256 over `module|propertyId|actor.userId|sha256(csv)`, using `BETTER_AUTH_SECRET`.
- Limits: `IMPORT_MAX_ROWS`; reject over limit entirely. Unknown columns error. No partial writes on any row error.

- [ ] **Step 1: Write failing tests**

```ts
it("round-trips quoted CSV with commas and newlines", () => {
  const csv = 'name,notes\n"HVAC, unit","line one\nline two"\n';
  const rows = parseCsv(csv);
  expect(rows[1]).toEqual(["HVAC, unit", "line one\nline two"]);
  expect(stringifyCsv([["a", "b,c"]])).toBe('"a","b,c"\n');
});
it("dry-run writes nothing; commit applies once", async () => {
  const csv = "name,status,condition,quantity\nTest item,owned,good,1\n";
  const csvText = "name,condition,status,quantity\nTest item,good,owned,1\n";
  const dry = await dryRunImport(editor, propertyA.id, { module: "items", csv: csvText });
  expect(dry.counts).toEqual({ total: 1, valid: 1, invalid: 0 });
  expect(await countItems(editor, propertyA.id)).toBe(before);
  await expect(commitImport(editor, propertyA.id, { module: "items", csv: csvText, previewToken: dry.previewToken })).resolves.toMatchObject({ inserted: 1 });
  expect(await countItems(editor, propertyA.id)).toBe(before + 1);
});
it("rolls back all rows when one row fails", async () => {
  const csv = "name,condition,status,quantity\nGood,good,owned,1\nBad,bogus,owned,1\n";
  const dry = await dryRunImport(editor, propertyA.id, { module: "items", csv });
  expect(dry.counts.invalid).toBe(1);
  expect(await countItems(editor, propertyA.id)).toBe(before);
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/csv.test.ts tests/integration/import-export.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement CSV parser/serializer; module import handlers validating with existing zod schemas; `external_id` conflict `skip` default, `update` when requested; dry-run returns preview of normalized values and HMAC preview token; commit verifies HMAC + row limit, runs one transaction; audit import/export. Export fetches scoped rows, serializes stable headers, never includes secrets. Add a shared import dialog (drop CSV, header mapping, preview counts/errors, dry-run then commit) and export menu to the module pages.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/unit/csv.test.ts tests/integration/import-export.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/importExport src/server/validation/import.ts src/app/api/v1/export src/app/api/v1/import tests
git commit -m "feat: add CSV export and atomic dry-run import pipeline"
```

---

### Task 21: JSON bundle export/import and attachment zip

**Files:**
- Create: `src/server/services/importExport/bundle.ts`, `src/app/api/v1/export/[propertyId]/route.ts`, `tests/integration/bundle.test.ts`

**Interfaces:**
- `exportBundle(actor, propertyId, options: { includeAttachmentsZip?: boolean }): Promise<{ bundle: Bundle; zip?: NodeJS.ReadableStream }>` — bundle includes `schemaVersion: 1`, `exportedAt`, `property`, locations, categories, items, itemLoans, itemLinks, itemFieldDefinitions, maintenancePlans, maintenanceLogs, projects, tasks, expenses, metrics, readings, datasets, datasetRows, attachments metadata.
- `importBundle(actor, propertyId, bundle: Bundle, options: { updateProperty?: boolean; onConflict?: "skip" | "update" }): Promise<{ counts: Record<string, { inserted: number; updated: number; skipped: number }> }>`.
- `GET /api/v1/export/[propertyId]` returns JSON bundle; `?attachments=zip` returns `application/zip` stream with `manifest.json` and `uploads/<attachment storageKey>` files; attachment paths sanitized.
- Import bundle ignores `property` block unless `updateProperty=true`; attachments metadata skipped (v1); `schemaVersion` must be 1; validation/transaction.

- [ ] **Step 1: Write failing tests**

```ts
it("round-trips a bundle and keeps the property block unless opted in", async () => {
  const { bundle } = await exportBundle(editor, propertyA.id, {});
  const beforeName = propertyA.name;
  const imported = await importBundle(editor, propertyB.id, { ...bundle, property: { ...bundle.property, name: "Changed" } });
  expect((await getProperty(editor, propertyB.id)).name).not.toBe("Changed");
  expect(imported.counts.items.inserted).toBeGreaterThan(0);
});
it("zip export refuses path traversal keys", async () => {
  // attachment with storageKey "../etc/passwd" is rejected/sanitized
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/integration/bundle.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Implement bundle export with scoped queries; JSON response or archiver zip stream with sanitized relative paths; import validates schema version and module arrays, resolves cross-references (locations, categories, items) with `external_id`/asset tags, applies in one transaction; audit export/import. Add link/CSV export buttons in UI.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/integration/bundle.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/importExport/bundle.ts src/app/api/v1/export/'[propertyId]' tests/integration/bundle.test.ts
git commit -m "feat: add versioned JSON bundle export/import with attachment zip"
```

---

### Task 22: API hardening, envelopes, rate limits, docs

**Files:**
- Create: `src/server/http/api.ts`, `src/server/http/rate-limit.ts`, `src/app/docs/api/page.tsx`, `tests/unit/api-envelope.test.ts`, `tests/integration/api-errors.test.ts`
- Modify: all `/api/v1` route handlers to use `apiHandler`

**Interfaces:**
- `apiHandler(handler: (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>): (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>` — catches `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ValidationError`, returns `{ error: { code, message, details? } }` with 401/403/404/400/429/500; logs request id; no stack leaks.
- `ok(data, meta?)` returns `{ data, meta? }`.
- `rateLimit({ key: string; limit: number; windowMs: number }): Promise<void>` — in-memory token window sufficient for single instance; auth/import/token routes use it.
- `GET /docs/api` renders endpoint documentation (handwritten, with auth header and examples).

- [ ] **Step 1: Write failing tests**

```ts
it("maps domain errors to envelope status codes", async () => {
  const res = await apiHandler(async () => { throw new ForbiddenError("no access"); })(new Request("http://x"), { params: Promise.resolve({}) });
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({ error: { code: "forbidden", message: "no access" } });
});
it("rejects a read-scope token on write endpoints", async () => {
  // token with scopes ["read"] POSTs an item; expect 403 envelope
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/api-envelope.test.ts tests/integration/api-errors.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Create error classes in `src/server/http/errors.ts` (or the services module) and wrapper; add request-id generation and pino logging; wrap all `/api/v1` handlers; add rate limit to `/api/auth` (Better Auth built-in where available), import, and token routes; add docs page. Ensure 404 for inaccessible property resources without leaking existence.

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/unit/api-envelope.test.ts tests/integration/api-errors.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/http src/app/docs src/app/api/v1 tests
git commit -m "fix: harden API errors, envelopes, rate limits, and docs"
```

---

### Task 23: Playwright end-to-end suite

**Files:**
- Create: `playwright.config.ts`, `tests/e2e/global-setup.ts`, `tests/e2e/auth-properties.spec.ts`, `inventory.spec.ts`, `import-export.spec.ts`, `permissions.spec.ts`
- Modify: `package.json` (`test:e2e`)

**Interfaces:**
- E2E uses seed helpers to create admin via `INITIAL_ADMIN_EMAIL/PASSWORD`, test DB `hearth_test`, and resets tables between specs.
- Flows pinned: login, create property, invite second user and accept, grouped sidebar navigation, unified lists show place ownership and Place/Room filters narrow, CRUD item with metadata, upload photo and receipt with primary photo, maintenance plan + completion log, import dry-run + commit, export bundle/CSV, token-key API call, reader cannot see admin nav, outsider gets 404.

- [ ] **Step 1: Write the failing E2E specs**

```ts
test("admin creates a property and adds an item with maintenance", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/properties");
  await createProperty(page, "Oak Street");
  await page.goto("/p/oak-street/inventory");
  await page.getByRole("button", { name: "New item" }).click();
  await fillItem(page, { name: "HVAC Unit", condition: "good", purchaseCost: "4200" });
  await expect(page.getByText("HVAC Unit")).toBeVisible();
  await expect(page.getByText("H-")).toBeVisible();
});
```

Tests must assert visible behaviors and status codes, not implementation details.

- [ ] **Step 2: Verify failure**

Run: `npm run test:e2e -- tests/e2e/auth-properties.spec.ts`
Expected: FAIL while flows are missing/broken.

- [ ] **Step 3: Implement missing wiring discovered by E2E; add test helpers**

Add global setup that migrates/reset test DB and bootstraps admin; helper login/createProperty/fillItem; ensure server starts with test env (`webServer` in config). Fix UI flows and accessible names.

- [ ] **Step 4: Run the full E2E suite**

Run: `npm run test:e2e`
Expected: PASS for all primary flows.

- [ ] **Step 5: Commit**

```bash
git add playwright.config.ts tests/e2e package.json
git commit -m "test: add Playwright end-to-end coverage for core flows"
```

---

### Task 24: Production Docker, backup script, README, final acceptance

**Files:**
- Create: `Dockerfile`, `docker-compose.yml` (add app service), `scripts/backup.sh`, `README.md`, `AGENTS.md`, `tests/unit/env-example.test.ts`
- Modify: `.env.example`, `package.json`, `.github/workflows/ci.yml`

**Interfaces:**
- `Dockerfile` multi-stage build: node:22-alpine deps → build → runtime, non-root user, `npm start`, migrations run in entrypoint before start.
- `docker-compose.yml`: `db` and `app` services; app depends on healthy db, mounts uploads volume, passes env; healthcheck `/api/health`.
- `scripts/backup.sh <backup-dir>`: `pg_dump` + tar of `UPLOAD_DIR` into timestamped files, exit nonzero on failure.
- `.env.example` contains every config key (test asserts).

- [ ] **Step 1: Write the failing env coverage test**

```ts
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { configKeys } from "@/server/config";

it("documents every config key in .env.example", () => {
  const example = readFileSync(".env.example", "utf8");
  for (const key of configKeys) expect(example).toContain(`${key}=`);
});
```

- [ ] **Step 2: Verify failure**

Run: `npm test -- tests/unit/env-example.test.ts`
Expected: FAIL because `.env.example` or `configKeys` is incomplete.

- [ ] **Step 3: Implement**

Export `configKeys` from config schema. Complete `.env.example` with descriptions and safe placeholders. Add production Dockerfile and compose app service; write README covering local dev, env setup, OAuth callback URLs, docker compose, first-admin bootstrap, backups/restore, API docs, test commands. Write backup script; set executable. Write `AGENTS.md` with project conventions and commands. Update CI to run Postgres service, migrations, tests, build. Run a final visual-consistency pass against the spec's Design values across every primary screen (warm tokens, Fraunces/DM Sans, friendly copy, no default neutral theme) and include screenshots of key screens in the PR.

- [ ] **Step 4: Verify build and compose**

Run: `npm test -- tests/unit/env-example.test.ts && npm run build && docker compose config >/dev/null && docker build -t hearth:test .`
Expected: PASS, build succeeds, compose config valid, image builds.

- [ ] **Step 5: Commit**

```bash
git add Dockerfile docker-compose.yml scripts/backup.sh README.md AGENTS.md .env.example package.json .github/workflows/ci.yml src/server/config.ts tests/unit/env-example.test.ts
git commit -m "chore: add production Docker, backups, docs, and env checks"
```

---

## Execution notes

- Run `docker compose up -d db` before integration tests; use `hearth_test` database for tests.
- Each task's tests are the acceptance gate; do not mark a task done on manual inspection alone.
- The kanban board `hearth` mirrors these 24 tasks with dependency links; cards stay unassigned until execution starts.

