# Validation report — unified view, filters, permissions, and sidebar

- **Date:** 2027-01-01
- **Task:** `t_cc7cce4b` (validation of `t_c0fb9d07`)
- **Tested commit:** `4fbc205` (`feat(pets): make sitting instructions global with per-pet notes (#113)`), whose history includes the unified-list change `d5a4d18` from PR #112
- **Verdict:** **PASS** — all 62 browser acceptance checks passed, 0 console/page errors, full local validation suite passed. No critical regressions found. One low-severity, pre-existing defect (`t_3fb2f4ef`) was filed with reproduction steps.

## Scope

Regression and acceptance validation of the unified projects/inventory (plus rooms/metrics/datasets) lists, optional Place/Room narrowing, complete removal of the sidebar property dropdown, permission enforcement across places, and desktop/mobile sidebar navigation.

## Environment

- Node.js `v26.15.1`, Next.js `16.5.3`, production build (`npm run build` -> `next start`), local Postgres 16 on `localhost:5432` with a dedicated `hearth_validation_cc7cce4b` database and fresh seed data.
- Seeded scenario: admin (implicit all-property access), owner (member of Maple House and Lake Cabin), viewer (Maple House viewer only), outsider (no memberships), 2 places, 4 rooms (two named Kitchen to test ambiguity), 5 items, 3 projects, 2 metrics, 2 datasets. Unauthenticated flows checked in a separate context.
- Browser QA: headless Chromium via Playwright, desktop `1440x900`/`1280x900` and mobile `390x844`, light theme plus a dark-theme smoke pass.

## Automated validation results

| Check | Result |
| --- | --- |
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npm run db:migrate` | PASS |
| `npm test` | PASS — 86 files / 707 tests (includes `tests/integration/unified-lists.test.ts` and `tests/unit/place-filter.test.ts`) |
| `npm run build` | PASS |

## Acceptance results

### 1. Unified default lists render all accessible objects with ownership — PASS

| Scenario | Result | Evidence |
| --- | --- | --- |
| Inventory default (admin) | PASS | 5 items across 2 places; `Maple House` and `Lake Cabin` in the Place column; room names Kitchen/Dock shown; count line `5 items across 2 places` |
| Projects default (admin, cards) | PASS | 3 projects across 2 places; place badges `Maple House` / `Lake Cabin` on cards; room badges shown |
| Projects table view | PASS | Place and Room columns present with real values |
| Rooms default | PASS | Lists rooms from both places with place badges |
| Metrics default | PASS | Lists metrics from both places with place badges |
| Datasets default | PASS | Lists datasets from both places with place badges |
| Owner coverage | PASS | Owner sees all 5 items / 3 projects across both member places |
| Gallery ownership | PASS (code review + rendered table/gallery wiring) | `item-gallery.tsx` renders `propertyName` fallback in card meta and links use `item.propertySlug` |

### 2. Place/Room filters narrow correctly — PASS

| Scenario | Result | Evidence |
| --- | --- | --- |
| Place filter narrows inventory | PASS | `?place=maple-house` shows Maple items only, hides Lake items; count `3 of 5 items`; removable chip `Remove Place: Maple House` |
| Room popover scoped to selected place | PASS | When Maple House is selected, room options are only `Kitchen at Maple House` and `Living Room at Maple House`; no Lake rooms listed |
| Place + Room narrows further | PASS | `?place=maple-house&room=<mapleKitchenId>` shows only `Maple Stand Mixer`; count `1 of 5 items`; room chip shown |
| Clear all restores default | PASS | Clean `/inventory` URL and full 5-item unified list |
| AND semantics on mismatch | PASS | `?place=lake-cabin&room=<mapleKitchenId>` -> 0 of 5 items; title `Nothing matches those filters`; copy `No items in Kitchen at Lake Cabin.`; actions `Clear room` and `Show everything` visible |
| Room without place implies its place | PASS | `?room=<lakeDockId>` displays `Place: Lake Cabin` trigger and `Remove Place: Lake Cabin` chip; shows `Lake Dock Rope` only (`1 of 5 items`) |
| Invalid place / invalid room | PASS | Warning copy shown (`That place wasn't found, so we're showing everything.` / room equivalent) and all accessible items shown without leaking invalid ids |
| Projects place/room filters | PASS | Lake Cabin place filter -> `1 of 3 projects`; Dock room filter further narrows; mismatch shows `0 of 3 projects` with filtered empty state |
| Mobile filter sheet | PASS | `Filters` opens bottom sheet with Place/Room options; selecting Maple House narrows and closes sheet; chip removal restores default |
| URL round-trip / Back stack | PASS | Filters are `?place=<slug>&room=<roomId>`; chip and clear actions update the URL cleanly |
| Legacy redirects | PASS | `/global` -> `/`; `/p/maple-house/inventory` -> `/inventory?place=maple-house` with Maple items only; `/p/lake-cabin/projects` -> `/projects?place=lake-cabin` with Lake project only |

### 3. Sidebar property dropdown fully removed — PASS

- Desktop sidebar DOM contains no property combobox/`<select>` and no `Place: Any place` control; the old `PropertyFilter` component and `src/lib/property-filter.ts` are gone from the codebase; grep finds only historical design-spec references.
- Sidebar links are stable global routes with no property prefix: `/`, `/inventory`, `/projects`, `/rooms`, `/pets`, `/metrics`, `/datasets`, `/booklets`, `/properties`, `/admin`.
- Command palette no longer has "switch property" scope actions; it keeps page jumps, Places links to `/p/<slug>`, and create actions.
- Sidebar groups: `EVERYTHING` (Overview, Inventory, Projects, Rooms, Pets, Metrics, Datasets, Booklets), `PLACES` (Places), `ADMIN` (admins only), with Settings pinned in the footer above the user menu.

### 4. Permission enforcement — PASS

| Actor / request | Result | Evidence |
| --- | --- | --- |
| Owner (both places) | PASS | Unified inventory 5 items / 2 places; projects 3 / 2 places |
| Viewer (Maple only) | PASS | `/inventory` shows 3 items across 1 place, no Lake items; place popover lists only Maple House; `/projects` 2 projects across 1 place; rooms/metrics/datasets exclude Lake |
| Viewer requests inaccessible place URL | PASS | `/inventory?place=lake-cabin` shows warning and only accessible Maple items; no Lake names leak |
| Viewer filtered list | PASS | `place=maple-house&room=mapleKitchen` -> `1 of 3 items`, only Maple Stand Mixer |
| Viewer direct inaccessible item URL | PASS | Renders global not-found UI, no item data leaked (`t_3fb2f4ef` tracks HTTP status 200 vs 404) |
| Viewer direct inaccessible project URL | PASS | Renders global not-found UI, no project data leaked |
| Viewer sidebar | PASS | No `ADMIN` group shown |
| Outsider | PASS | Inventory `Nothing here yet`, projects `No projects yet`, rooms/metrics/datasets empty states; filtered URL leaks no place or objects |
| Unauthenticated | PASS | `/inventory` and `/projects` redirect to `/login` |
| API token scope | PASS | Covered by passing integration tests in `tests/integration/unified-lists.test.ts` (token scoped to property A returns only property A items/projects even without explicit place filter) |

### 5. Sidebar navigable on desktop and mobile — PASS

| Scenario | Result | Evidence |
| --- | --- | --- |
| Desktop sidebar links | PASS | All 11 links (Inventory, Projects, Rooms, Pets, Metrics, Datasets, Booklets, Places, Admin -> `/admin/users`, Settings, Overview) navigate and render non-empty page content with no application errors |
| Desktop sidebar groups/footer | PASS | EVERYTHING / PLACES / ADMIN grouping and Settings footer present; no sidebar property dropdown |
| Mobile drawer opens | PASS | `Open navigation` opens dialog sheet with grouped sidebar including Settings |
| Mobile drawer navigation | PASS | Tapping Projects navigates to `/projects` and closes drawer; page content rendered |
| Mobile overflow | PASS | `documentElement.scrollWidth === innerWidth` (390) on `/inventory` and `/projects` |
| Mobile Place/Room filter | PASS | Bottom filter sheet narrows inventory and projects and closes on selection |
| Dark theme smoke | PASS | `/inventory` rendered without errors or layout breakage under dark color scheme |

## Defects

### D1 — Missing/inaccessible item and project detail pages return HTTP 200 instead of 404 (Low, pre-existing; filed as `t_3fb2f4ef`)

- **URL:** `/p/<propertySlug>/inventory/items/<itemId>` and `/p/<propertySlug>/projects/<projectId>`
- **Steps to reproduce:**
  1. Sign in as a viewer who belongs only to Maple House.
  2. Open a Lake Cabin item detail URL (`/p/lake-cabin/inventory/items/<lake-item-id>`) or Lake Cabin project URL.
  3. Observe the response status: HTTP 200, while the page title/body renders the global `404: This page could not be found.` UI with no Lake data leaked.
  4. Repeat with a random UUID item id under an accessible place; same result.
- **Expected:** HTTP 404 status for missing/inaccessible detail pages.
- **Actual:** HTTP 200 with 404 UI; content authorization is still enforced (no data leak).
- **Notes:** Detail routes were not changed by PR #112, so this is a pre-existing Next.js streaming/Suspense behavior, not a regression from the unified view. No functional or security leak.

## Other observations (non-blocking)

- Mobile top-bar breadcrumb wraps awkwardly (`Everything >` above `Inventory`) at 390px width; still readable and functional.
- Mobile inventory shows both a `Filters` button (Place/Room) and a `More filters` button (module filters); hierarchy is slightly redundant but functional and tested.
- Documentation that still describes the old property switcher/`/global` destination is handled by the separate docs card `t_2c9e1846`.
- No console errors or unhandled page errors were recorded across all browser runs.

## Evidence

- Machine-readable browser results: `qa_results.json` (62/62 passed, 0 console errors).
- Screenshots: `screenshots/desktop-01-overview.png`, `desktop-02-inventory-unified.png`, `desktop-03-inventory-place-filtered.png`, `desktop-04-inventory-place-room-filtered.png`, `desktop-05-inventory-and-empty.png`, `desktop-06-projects-unified.png`, `desktop-07-projects-filtered.png`, `desktop-08-inventory-dark.png`, `desktop-09-viewer-inventory.png`, `mobile-01-inventory.png`, `mobile-02-drawer-open.png`, `mobile-03-filter-sheet.png`, `mobile-04-inventory-filtered.png`, `mobile-05-projects-filtered.png`, `viewer-lake-item-detail.png`.
- Automated validation log: `npm test` 86 files / 707 tests passed; `npm run build` succeeded.
