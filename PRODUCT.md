# Product

<!-- impeccable:product-schema 1 -->

_Headless capture: every fact below is derived from repository documentation (`docs/superpowers/specs/2026-12-30-hearth-design.md`, the 2026-12-31 pet-tracker spec, `README.md`, and `AGENTS.md`) rather than a live interview. The spec wins on any conflict._

## Platform

web

## Users

A single household — owners, household members (editors), viewers, and household app admins — self-hosting Hearth for their own properties. They use it in the moment (at a shelf, a garage, a repair, or a move) and at a desk when reviewing what the household owns, what needs care, and what they are working on. Primary job: keep an honest, current record of a home without enterprise inventory jargon.

## Product Purpose

Hearth is a private household operations hub for everything a household owns, cares for, and works on: inventory and locations, maintenance, loans, warranties, projects and budgets, metrics, datasets, rooms, booklets, and pets. Success is a calm, trustworthy record that is quick to update, impossible to lose, and surfaces what needs attention without nagging.

## Positioning

Self-hosted, private-by-default household software with warm, plain household language and a coherent warm visual system. No third-party SaaS dependency, no enterprise asset-management vocabulary, no growth mechanics.

## Operating Context

- Self-hosted Next.js 16 App Router app with PostgreSQL 16, local upload storage, Docker/Helm deployment, and GitHub Pages demo build.
- Used by a small household across desktop and mobile browsers, with per-property roles and an app-admin role; property access is invite-only.
- Import/export, printable reports and QR labels, scoped API token keys, and a scope-gated MCP server support occasional bulk work and local integrations.
- Every mutation is audited; archiving replaces destructive deletes; exports exclude secrets.

## Capabilities and Constraints

- Inventory: items, locations, categories, custom fields, attachments, warranty/expiry/maintenance/loan tracking, QR labels, insurance/valuation reports.
- Projects: projects, tasks (board and list), expenses and budgets; metrics: readings, charts, data tables; datasets: typed grids with column editor and row sheet; rooms and pets modules.
- Unified cross-place lists: top-level Inventory, Projects, Rooms, Metrics, and Datasets show every object the household can access with its owning place visible; Inventory and Projects offer optional, removable Place/Room narrowing (`?place=<slug>&room=<roomId>`) without changing sidebar destinations.
- Sidebar groups navigation into EVERYTHING (Overview, Inventory, Projects, Rooms, Pets, Sitting instructions, Metrics, Datasets, Booklets), PLACES (Places), and ADMIN (admins only), with Settings in the footer; there is no sidebar property dropdown or switcher.
- Multi-property members/invitations, admin users, audit log, system status, profile/sessions/token keys settings.
- Technical constraints: shadcn/ui (base-ui) primitives only, Tailwind v4 tokens in `src/app/globals.css`, Fraunces + DM Sans via `next/font`, WCAG AA, keyboard operable dialogs/menus, reduced-motion support, no business logic in pages or route handlers, config only through `src/server/config.ts`.
- Undecided: none material for this UI audit; visual and interaction decisions defer to the 2026-12-30 design spec.

## Brand Commitments

- Name: **Hearth**.
- Voice: calm, plain, specific, second person, household words ("home", "things", "care", "projects"). No exclamation marks, corporate filler, or blame.
- Visual commitments: warm cream/clay/sage OKLCH palette, espresso text (never pure black), Fraunces headings + DM Sans UI, soft radii, thin warm borders, flat calm surfaces, no gradients/glass/neon in authenticated views, no emoji/mascots/gamification, one primary action per screen.
- Binding reference: `docs/superpowers/specs/2026-12-30-hearth-design.md` §"Design values and visual direction" and §"UI navigation and data presentation", as amended by `docs/superpowers/specs/2027-01-01-unified-sidebar-and-filter-design.md`.

## Evidence on Hand

- Design spec: `docs/superpowers/specs/2026-12-30-hearth-design.md`
- Unified sidebar and filter spec: `docs/superpowers/specs/2027-01-01-unified-sidebar-and-filter-design.md`
- Implementation plan: `docs/superpowers/plans/2026-12-30-hearth-implementation.md`
- Pet tracker spec: `docs/superpowers/specs/2026-12-31-pet-tracker-data-model-and-api.md`
- README screenshots: `docs/screenshots/home-overview.jpg`, `inventory.jpg`, `projects.jpg`, `dataset-detail.jpg`; unified UX states: `docs/superpowers/specs/assets/2027-01-01-unified-sidebar-filter/*.jpg`
- No user interviews, analytics, or usability study data exist in the repository.

## Product Principles

1. **Every element earns its place.** Calm and scannable by default; filters, columns, and detail appear on demand.
2. **One clear primary action per screen.** Secondary actions stay in overflow menus.
3. **Warm facts, never loud decoration.** Severity and status are stated in words and colour; red is reserved for genuinely overdue or destructive states.
4. **Fully matured states.** Every list, form, and control has purposeful loading, empty, error, disabled, and focus states.
5. **Private by default.** Property-scoped authorization everywhere; no leaking existence of another property.

## Accessibility & Inclusion

WCAG AA (4.5:1 body, 3:1 large/graphics), visible terracotta focus rings, keyboard-operable dialogs/menus with trapped focus, colour never the sole signal, reduced-motion support, and live-region announcements for async results. Light and dark themes must have parity.
