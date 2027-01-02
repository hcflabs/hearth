# Unified sidebar and filter UX — design spec

> **Historical; superseded by the design spec.** The shipped behaviour now lives
> in `docs/superpowers/specs/2026-12-30-hearth-design.md` § "UI navigation and
> data presentation". This file is retained only for the alternatives analysis
> and review screenshots; do not treat it as a source of truth.

Status: Implemented — shipped via PR #112 (squash-merged to main as `d5a4d18`)
Date: 2027-01-01
Card: `t_986c6bc0` (design), `t_c0fb9d07` (implementation), parent `t_8babbefa`
Companion artifact: [`2027-01-01-unified-sidebar-and-filter-mockup.html`](./2027-01-01-unified-sidebar-and-filter-mockup.html)
Amends: `docs/superpowers/specs/2026-12-30-hearth-design.md` § "UI navigation and data presentation" (App shell, Route map, Command palette)

## Review screenshots

Generated from the companion mockup (light/dark, desktop/phone). The mockup's
review bar switches scenarios; the screenshots below are the key states.

| Default — everything, ownership visible | Narrowed — Place + Room chips |
| --- | --- |
| ![Inventory default view: all items across places with a Place column](./assets/2027-01-01-unified-sidebar-filter/inventory-everything.jpg) | ![Inventory narrowed to Lowell House and Kitchen with removable chips](./assets/2027-01-01-unified-sidebar-filter/inventory-narrowed.jpg) |

| Projects — everything | Empty — filters match nothing |
| --- | --- |
| ![All projects across places with place badges on every card](./assets/2027-01-01-unified-sidebar-filter/projects-everything.jpg) | ![Nothing matches those filters with Clear room and Show everything](./assets/2027-01-01-unified-sidebar-filter/no-matches.jpg) |

| Phone — everything, stacked cards | Dark — narrowed |
| --- | --- |
| ![Phone layout with one Filters button and stacked item cards](./assets/2027-01-01-unified-sidebar-filter/phone-everything.jpg) | ![Dark theme parity for the narrowed inventory view](./assets/2027-01-01-unified-sidebar-filter/inventory-narrowed-dark.jpg) |

| Phone — filter sheet (Place + Room) |
| --- |
| ![Phone bottom sheet with Place list, grouped Room list, Show everything and Done](./assets/2027-01-01-unified-sidebar-filter/phone-filters-sheet.jpg) |

## 1. Problem and intent

Before this change, the sidebar's **property filter** was the app's scope
control. Picking a place navigated to `/global?property_id=…` or rewrote module
links to `/p/<slug>/*`, so Inventory and Projects showed one place at a time. A
household with a main house, a cabin, a rental, and a storage unit had to switch
places to answer "what's open across everything?" and "which place owns this?".
The dropdown also made the sidebar move: the same item pointed at different
URLs depending on where you were. Both the dropdown and `/global` view were
removed by this design.

**Intent: see everything, then zoom in.**

- Default = one flat list of every object the household can access, with the
  owning place visible on each row or card.
- Narrowing = an optional, removable page-level filter by **Place** and **Room**.
  Applying a filter never changes what a sidebar item means.
- The sidebar is organised around what you track (everywhere) and where it lives
  (places), with no scope dropdown.

This is the workflow the user asked for: "i want to be able to see everything
and then 'zoom in' on issues rather than sectioning everything off."

## 2. Goals, non-goals, anti-goals

**Goals**

- Remove the dropdown property filter from the chrome and from navigation.
- Make every existing section reachable from the sidebar in one click, on
  desktop and mobile, with no regression in role-based visibility.
- Make ownership legible by default (place badge/column on every list item).
- Make narrowing by Place or Room obvious, reversible, bookmarkable, and never
  the default.
- Define empty, loading, error, and disabled states for the new controls.

**Non-goals**

- No new modules, no new routes beyond query parameters on list routes.
- No change to data model or authorization semantics in this card.
- No default grouping of lists by place, no "current place" mode.

**Anti-goals**

- A place switcher in the sidebar or top bar.
- A sidebar that expands places into per-place copies of every module.
- Separating lists into per-place sections by default.
- A modal chain for routine narrowing; filtering must stay inline.
- Hiding which place owns an object when a filter is not applied.

## 3. Vocabulary (information architecture)

| Term | Meaning | UI word |
| --- | --- | --- |
| Residence / property | A `properties` row (house, cabin, rental, storage). Authorization is scoped by it. | **Place** (existing UI already says "Your places", "Places you keep") |
| Room | A space inside a place. For things this is the room-level location in that place's location tree; for projects it is the linked catalog room. Exact table backing per module follows the audit in `t_2f5ed731`. | **Room** |
| Ownership | The place that holds an object (`property_id`). | Shown as the place name badge/column |

Rules:

- The Room filter only ever offers rooms that belong to an accessible place,
  grouped under that place. A room can never be selected without its place.
- Choosing a Room while Place is "Any place" also sets Place to that room's
  place; two chips appear.
- Clearing Place clears Room. Clearing Room keeps Place.
- Objects with no room still appear in the unfiltered list and under a Place
  filter; they are matched by "Any room" only.

## 4. Sidebar design

### 4.1 What is removed

- The `PropertyFilter` popover at the top of the sidebar (`src/components/property-filter.tsx`
  and its call site in `src/components/app-shell.tsx`).
- Property-prefixed sidebar hrefs (`navHref`'s `currentSlug`/`fallbackSlug`
  rewriting). Sidebar links become stable global destinations.
- The "All properties / switch property" palette items that acted as scope
  switches. Places remain jump targets (they open a place's overview), not a
  mode.

### 4.2 New structure (top → bottom)

| Block | Label | Items (sentence case) |
| --- | --- | --- |
| Brand | — | Hearth wordmark → `/` |
| Group | `EVERYTHING` | Overview, Inventory, Projects, Rooms, Pets, Sitting instructions, Metrics, Datasets, Booklets |
| Group | `PLACES` | Places (`/properties`) |
| Group (app admins only) | `ADMIN` | Admin (`/admin`), separated by a warm border |
| Footer | — | Settings pinned at the bottom, GitHub links, user menu (unchanged) |

- Group labels use the existing label style: DM Sans 500, `0.65rem`, uppercase,
  `0.18em` tracking, `text-muted-foreground`, `px-3 pb-2`.
- No counts or badges in the sidebar in v1; the sidebar stays quiet.
- No active "place" indicator anywhere in the chrome. Scope lives in the page
  header copy and the filter chips.

### 4.3 Why this grouping

- `EVERYTHING` names the default: each item is a cross-place view of one kind
  of object. Overview is the everything-at-a-glance dashboard.
- `PLACES` isolates the one destination that is *about* places themselves
  (manage places, members, settings). It is a lens, not a scope.
- `ADMIN` and the footer remain exactly as today.
- Active state: the honey tint, clay left indicator, and `aria-current="page"`
  are unchanged; matching is prefix-based on the global route. Legacy
  `/p/<slug>/<module>` URLs, if kept working, also light the matching section.

### 4.4 Labels for navigation

| Route (shipped) | Sidebar label | Notes |
| --- | --- | --- |
| `/` | Overview | Portfolio overview (places, alerts, activity) |
| `/inventory` | Inventory | All things across places; optional `?place=&room=` narrowing |
| `/projects` | Projects | All projects across places; optional `?place=&room=` narrowing |
| `/rooms` | Rooms | Room design catalog across places |
| `/pets` | Pets | Household-level, already global |
| `/sitting-instructions` | Sitting instructions | Household-level house-sitting and pet-sitting instructions; reachable in one click from the Pets page header |
| `/metrics` | Metrics | All metrics across places |
| `/datasets` | Datasets | All datasets across places |
| `/booklets` | Booklets | Already global |
| `/properties` | Places | Page heading stays "Places you keep" |
| `/admin` | Admin | Admins only |
| `/settings` | Settings | Footer |

### 4.5 Alternatives considered

| Option | Description | Trade-off |
| --- | --- | --- |
| **A — Everything / Places / Admin (recommended, chosen)** | Flat object list under `EVERYTHING`; `PLACES` as one destination; no dropdown; list-level narrowing. | Slight learning curve on first sight of the `EVERYTHING` label; directly matches the see-everything-then-zoom model. |
| B — Flat list, no labels | Simply delete the dropdown and prefixing; keep one unlabeled list. | Smallest diff but the place/object relationship stays implicit; nothing teaches the zoom-in path. |
| C — Place tree in the sidebar | Each place expands to its own Inventory/Projects links. | Reintroduces sectioning and duplicate navigation the brief asks to remove. |

## 5. Page-level narrowing controls

### 5.1 Placement

On list pages (Inventory, Projects first; Metrics, Datasets, Rooms, Pets can adopt
the same bar later), directly beneath the page header and above the list:

```
Everything you own                                   Import ▾  [New item]
Every place you look after, in one list. Narrow by place or room when you want.

┌────────────────────────────────────────────────────────────────────────┐
│ [Place: Any place ▾] [Room: Any room ▾] [More filters]  14 items across 3 places │
└────────────────────────────────────────────────────────────────────────┘
(Lowell House ×) (Kitchen ×)  Clear all                 4 of 14 items
```

- The **Place** trigger opens a popover titled "Narrow by place" with
  "Any place" first, then each place with its object count, a check mark on the
  current choice, and a search field when there are more than six places (the
  mockup always shows the field for layout review).
- The **Room** trigger opens a popover titled "Narrow by room". With "Any place"
  active, rooms are grouped under small place headings; with a place active,
  only that place's rooms appear. "Any room" is first.
- **More filters** preserves the module's existing filter panel
  (Inventory: category, status, condition, tag, warranty, maintenance due,
  attachments, value range; Projects: status, priority, archived).
- The **count line** is right-aligned, tabular numerals:
  - no filter: `14 items across 3 places`
  - filtered: `2 of 14 items`
- **Applied chips** render under the bar as removable honey-tinted pills, each
  with an `×` button labelled `Remove Place: Lowell House` etc., followed by a
  `Clear all` text button. With no filters, no chips row appears.

### 5.2 Why not put Place/Room in the sidebar

The sidebar is navigation; filters are a view of the current list. Keeping the
controls in the page means: they are clearly optional, they can be removed
without leaving the page, they never change what other sidebar items point to,
and the mobile sheet can reuse the same pattern.

### 5.3 URL and state (shipped)

- Filters are query parameters on the list route: `?place=<property-slug>` and
  `?room=<roomId>` (constants `PLACE_PARAM`/`ROOM_PARAM` in
  `src/lib/place-filter.ts`). Blank values are omitted.
- Default list URL has neither parameter. Bookmark and Back/Forward restore the
  narrowed view exactly.
- Choosing a room also carries its place slug (`room implies place`); clearing
  the place clears the room, and clearing the room keeps the place.
- Selecting a sidebar item navigates to the bare list route (default
  everything). Filters do not stick across sections in v1.
- Legacy deep links `/p/<slug>/inventory` and `/p/<slug>/projects` redirect to
  `/inventory?place=<slug>` and `/projects?place=<slug>`; detail routes stay
  under `/p/<slug>/...`.
- `/global` redirects to `/`; its cross-place project/metric content is now
  served by the unified Projects and Metrics lists, and `/api/v1/global`
  remains for API/MCP callers.
- A place's overview "Inventory"/"Projects" shortcut resolves to the unified
  list with `?place=<slug>` — the zoom-in from a place card. Breadcrumbs stay
  location-based: `Everything › Inventory`; the narrowing is carried by chips,
  not by the breadcrumb.

### 5.4 Ownership in lists

- **Inventory table:** columns `Item`, `Place`, `Room`, `Status`, `Condition`,
  `Value`. `Place` is always present, plain text (place name, no colour coding
  by place). `Room` is the room-level location or `—`. Rows are one flat list,
  sorted by the chosen sort (default recently updated) — no per-place sections.
- **Inventory gallery:** each card carries the place name in its meta line.
  **By location:** group by place → building → room, since that view is
  explicitly spatial.
- **Projects:** cards and table rows show a quiet `Place` badge (secondary tint
  with the home icon) and the linked Room as an outline tag when present.
- Empty ownership never renders as blank: show `—` in table cells and omit the
  badge only in the gallery when the object has no place (API ensures every
  object has one).

### 5.5 Empty, loading, and error states

| State | When | Presentation |
| --- | --- | --- |
| Nothing exists | Zero objects, no filters | Existing `EmptyState`: e.g. "Nothing here yet — add your first item." Primary "New item". If the household has no places: "Add a place first" → Places. |
| Filtered to nothing | Filters applied, zero matches | Filter icon; title "Nothing matches those filters"; copy names the narrowing ("No items in Hallway at Riverside Duplex."); actions **Clear room** (or clear the most specific chip) and **Show everything**. Never "Nothing here yet". |
| Narrowed to an empty place/room | Place/room exists but has no objects | "Nothing in Kitchen yet"; copy invites widening or adding here; **Show everything** + **Add an item here** (pre-fills place/room on the create form). |
| Loading | Server fetch | Existing page skeletons; the narrow bar renders a disabled skeleton state so layout does not jump. |
| Error | Validation or fetch failure | Inline `role="alert"` block with Retry and **Show everything**; invalid filter values fall back to the unfiltered list with a notice. |

### 5.6 Accessibility

- Count changes are announced through an `aria-live="polite"` region
  (`2 of 14 items`).
- Popover triggers use `aria-haspopup="dialog"`/`aria-expanded`; Base UI popover
  focus management and Esc-to-close are retained. Chips are buttons; Backspace or
  Delete on a focused chip removes it.
- Place is never conveyed by colour alone: names are always written out.
- Focus rings, 4.5:1 contrast, reduced motion, and dark parity follow the
  existing design system.

## 6. Responsive behaviour

| Width | Sidebar | Narrow bar | List |
| --- | --- | --- | --- |
| `≥1024px` | Persistent 256px sidebar; collapsible as today | One row: Place, Room, More filters, count | Table with sticky-feeling header; horizontal scroll contained in the card |
| `768–1023px` | Sidebar collapses to a sheet (menu button) | Place + Room stay side by side; More filters and count wrap to a second row; chips wrap | Table becomes horizontally scrollable; generous row height |
| `<640px` | Sheet with the same grouped list | Page header shows primary action; **Filters** button (with active count badge) opens a bottom sheet containing Place list, Room list, and More filters; footer has **Show everything** and **Done**. Chips scroll horizontally beneath the header | Stacked cards; place badge on every card; chip remove buttons get a larger touch target |

The mobile filter sheet is the same interaction model, not a different one: it
lists places as radio-style rows ("Any place", each place) and rooms grouped
under the selected place. No new dropdown chrome is added to the sidebar or top
bar.

## 7. Interaction notes

1. **See everything.** Open Inventory from the sidebar → all items across every
   accessible place, flat list, Place column visible, count "14 items across 3
   places". No dropdown in the sidebar.
2. **Zoom to a place.** Place → Lowell House → URL `?place=lowell-house`; rows
   narrow to Lowell House; chip `Lowell House ×`; count "7 of 14 items". The
   sidebar keeps Inventory active and every other item unchanged.
3. **Zoom to a room.** Room → Kitchen (under Lowell House) → both chips appear
   (`Lowell House ×`, `Kitchen ×`); count "4 of 14 items". Choosing a room from
   "Any place" sets its place implicitly. Clearing Place also clears Room.
4. **Widen.** Remove one chip (×) or `Clear all` → default everything view. Browser
   Back returns to the previous narrowed state from history.
5. **From a place page.** Places → open Lowell House → its Inventory link lands on
   the unified Inventory list with `?place=lowell-house` already applied. Detail
   pages (`/p/<slug>/inventory/items/<id>`) remain unchanged.
6. **No matches.** Riverside Duplex › Hallway (empty) → "Nothing matches those
   filters" with **Clear room** and **Show everything**; the filter bar stays
   visible so the user can edit the chips directly.
7. **Quick add.** Top-bar Add is enabled everywhere; if the list is narrowed to one
   place, the create form defaults to that place; otherwise the form asks for a
   place. Never dead-end on a missing current property.
8. **Command palette.** Pages group shows the same sidebar labels. The Places
   group jumps to a place overview (`/p/<slug>`) — a destination, not a scope
   change. "All properties" is removed. Search across items stays global.
9. **Keyboard.** Tab reaches Place, Room, More filters, chips, Clear all; arrows
   move inside popovers; Esc closes; Enter/Space select; removing a chip keeps
   focus on the chip row.

## 8. Visual specification

- Reuse existing tokens only: `bg-card` narrow bar with
  `ring-1 ring-foreground/10 rounded-[1rem]`, outline triggers at `h-9`,
  honey-tinted chips (`bg-accent text-accent-foreground`), muted group labels,
  clay primary only for the page's single primary action.
- Typography: Fraunces for the page title, DM Sans for controls, chips, counts,
  and table cells; tabular numerals on counts and money.
- Active sidebar item: honey tint + 0.5px clay indicator (unchanged).
- Motion: existing 150ms ease-out transitions; reduced-motion respected.
- No new colours, no colour-coded places, no badge clutter.

## 9. Implementation record (shipped in PR #112)

1. **Sidebar:** `src/components/nav.ts` exposes `visibleNavGroups(isAdmin)`
   with groups `everything`, `places`, and `admin`; `navHref` no longer rewrites
   hrefs by place slug. The old `PropertyFilter` component and
   `src/lib/property-filter.ts` were deleted. Active matching still accepts
   legacy `/p/<slug>/<module>` URLs through their redirects.
2. **Unified list routes:** `/inventory`, `/projects`, `/rooms`, `/metrics`, and
   `/datasets` render all accessible objects for the actor; Metrics, Datasets,
   and Rooms show the owning place badge but do not yet carry the Place/Room
   filter bar. `/p/<slug>/inventory` and `/p/<slug>/projects` redirect to the
   unified route with `?place=<slug>`; `/global` redirects to `/`.
3. **Filtering:** `src/lib/place-filter.ts` owns `PLACE_PARAM`/`ROOM_PARAM`,
   `resolvePlaceRoomFilter`, `listFilterHref`, selection semantics, and the
   count label. `src/components/list/place-room-filter-bar.tsx` renders the
   Place/Room popovers, removable chips, live count, invalid-filter notice,
   and mobile bottom-sheet filter panel. Both filters combine with AND
   semantics; room implies place; clearing place clears room.
4. **Ownership display:** inventory table has `Place` and `Room` columns;
   gallery cards show place and room/location; project cards/table rows show a
   Place badge and Room tags; metric, dataset, and room cards show the owning
   place.
5. **Authorization:** `listItemsForActor` and `listProjectsForActor` resolve
   `listAccessibleProperties`, enforce token scope (`propertyId` binding), and
   constrain room links to accessible property IDs. Invalid or inaccessible
   filter values fall back to the unfiltered list with a notice.
6. **States and create actions:** existing empty state when nothing exists;
   filtered-to-nothing copy names the narrowing and offers Clear room/place and
   Show everything; New item/project resolves to the effective place when
   writable, otherwise the first writable place.
7. **Tests:** `tests/unit/place-filter.test.ts`, `tests/unit/navigation.test.ts`,
   and `tests/integration/unified-lists.test.ts` cover group labels, Admin
   visibility, place+room combination, room→place implication, clear
   semantics, URL round-trip, no property-filter control in the shell, and
   permission isolation on filtered lists.
8. **Docs:** `t_2c9e1846` updated the design spec, route map, README, DESIGN.md,
   PRODUCT.md, development guide, screenshots, and this spec.

## 10. Builder decisions (resolved)

- **Query parameters / legacy URLs:** `?place=<property-slug>` and
  `?room=<roomId>`; legacy `/p/<slug>/{inventory,projects}` redirect to the
  unified list with `?place=<slug>`; detail routes stay under `/p/<slug>/...`.
- **Room option backing:** rooms come from `listSelectableRooms(actor)`
  (accessible houses and their rooms); the Room filter groups options under
  their place and only offers accessible rooms.
- **Per-place counts:** the Place popover counts come from the same base list
  query's `propertyCounts` aggregate as the unfiltered list.
