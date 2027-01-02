<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Hearth project conventions

## What this is

Hearth is a self-hosted household operations app (inventory, maintenance,
projects, metrics, datasets) for a single household. It is not a public SaaS.
The design spec lives at `docs/superpowers/specs/2026-12-30-hearth-design.md`
and the navigation rework at `docs/nav-rework.md`; read the relevant section
before changing architecture, data model, or UI patterns.

## Commands

```bash
npm ci                 # install locked dependencies
npm run dev            # Next.js dev server
npm run lint
npm run typecheck
npm run db:migrate     # apply Drizzle migrations to DATABASE_URL
npm test               # unit + integration (needs Postgres hearth_test)
npm run build
docker compose config  # validate compose stack
docker build -t hearth:test .
scripts/backup.sh /var/backups/hearth
```

## Commit authorship

Commit with the repository's configured git identity — Cj Buresch
<cj@haltcatchfire.io>. Do not set `user.name`/`user.email` locally, and never
commit as an agent identity such as "Hearth Agent".

## Worktree cleanup

Work in an isolated worktree under `.worktrees/<task_id>` on branch
`wt/<task_id>`. After your PR is squash-merged (and you have confirmed the
merge commit on `main`), remove both from the primary checkout:

```bash
cd /opt/data/code/hearth
git worktree remove --force ".worktrees/<task_id>" 2>/dev/null || rm -rf ".worktrees/<task_id>"
git worktree prune
git branch -D "wt/<task_id>"
```

Commit first — the force remove discards untracked files. Never leave a
finished card's worktree or branch behind.

## Architecture rules

- One Next.js App Router app serves both UI and `/api/v1/*`. Route handlers and
  Server Components call the same `src/server/services/*` functions — put
  business logic there, never in pages or route handlers directly.
- Every query is scoped by `property_id` and authorized for the actor
  (`src/server/services/authorization.ts`). Never leak the existence of another
  property; admins have implicit read/write but audit as `admin`. Attachments
  require the same entity-level check.
- Drizzle schema lives in `src/server/db/schema/`. Generate migrations with
  `npm run db:generate` and commit them under `drizzle/`; never hand-edit
  applied migrations.
- Config only through `src/server/config.ts` (zod-validated). Add any new key
  to `envSchema`, `.env.example`, and `docker-compose.yml`;
  `tests/unit/env-example.test.ts` enforces example coverage.
- Errors follow `{ "error": { "code", "message" } }` via `src/server/http`;
  every response carries `x-request-id`. Audit mutations through
  `writeAudit`.
- Archiving (`archived_at`) replaces destructive deletes; permanent purge is
  admin-only and audited.
- Imports must dry-run and preview before commit. Exports must never include
  password hashes, sessions, API tokens, or other secrets.

## Design conventions

Follow the design spec's "Design values and visual direction": warm
cream/clay/sage OKLCH tokens in `src/app/globals.css`, Fraunces (`font-display`)
+ DM Sans, soft radii, calm human microcopy, plain household language, one
primary action per screen, no cold generic shadcn neutral theme. Use the shared
`src/components/ui/*` primitives and existing semantic tokens (`bg-card`,
`text-muted-foreground`, `border-border`, `bg-primary`) instead of ad-hoc
colors. Test both light and dark themes.

## Security and secrets

- Never commit `.env` files or real credentials; `.env.example` holds safe
  placeholders only.
- OAuth callback URLs: `${APP_URL}/api/auth/callback/<provider>`.
- Uploaded files live under `UPLOAD_DIR` outside the web root and are served
  only through authorized routes. Enforce `MAX_UPLOAD_MB` and allowed MIME
  types.

## Verification expectations

Run `npm run lint`, `npm run typecheck`, `npm run db:migrate`, `npm test`, and
`npm run build` before claiming a change is done. Integration tests share the
`hearth_test` database on `localhost:5432` and run serially; clean up rows you
seed. For UI changes, check rendered screens in both themes.
