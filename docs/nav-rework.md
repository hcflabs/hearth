# Navigation rework

Status: ready to implement. Supersedes the sidebar sections of
`docs/superpowers/specs/2026-12-30-hearth-design.md` and
`2027-01-01-unified-sidebar-and-filter-design.md` (their filter design still
applies).

## 1. Summary

- The sidebar group `EVERYTHING` becomes **Household**.
- Each person can pin, reorder, and hide Household items. Hidden items live
  under **More**.
- The layout is stored per user on the server.
- The `PLACES` group goes away. Managing places moves to **Admin → Places** and
  is app-admin only.

## 2. Naming

| Option | For | Against |
| --- | --- | --- |
| **Household** (chosen) | Plain word, matches "single household app", covers things, pets, and instructions alike | Slightly formal |
| Your home | Warm | Wrong for rentals, storage, and vehicles; reads like the Places or Overview destination |
| Browse | Neutral and short | Describes an action, not what is in the group; cold |

## 3. Information architecture

```
Hearth (logo, links to /)
PINNED        only when something is pinned
HOUSEHOLD     Overview, Inventory, Projects, Rooms, Pets,
              Sitting instructions, Metrics, Datasets, Booklets
More (n) ▸    only when something is hidden
───────
ADMIN         Admin            (app admins only)
───────
Settings, account menu         (fixed)
```

Render labels uppercase with the existing group-label style; store them in
sentence case (`"Household"`, `"Pinned"`, `"Admin"`).

### Copy and label changes

| Where | Old | New |
| --- | --- | --- |
| `nav.ts` group | key `everything`, `EVERYTHING` | key `household`, `Household` |
| Breadcrumbs (`app-shell.tsx`) | root crumb `Everything` | no root crumb (below) |
| `/inventory` title | Everything you own | Things you own |
| `/` overview description | Everything you look after across every property — … | What you look after across every property — … |
| `/projects` title | Everything you're working on | What you're working on |
| Filter reset buttons (`item-table`, `project-table`, `place-room-filter-bar`) | Show everything | Show all |
| Invalid-filter warnings (`place-room-filter-bar`) | …we're showing everything. | …we're showing all of them. |
| Export menu | Everything as JSON / Everything with files (zip) | All data as JSON / All data with files (zip) |

Rename the internal `clearEverything` functions to `clearFilters`. Ordinary
sentences that use "everything" in body copy (for example "Everything looks
settled for now", API key help text) are not navigation and stay.

Breadcrumbs: global routes start at the section (`Inventory`,
`Inventory > …`). `/` shows the single crumb `Overview`. Admin place routes show
`Admin > Places > <place name>`; change the label map so `places` → `Places`
and remove the `properties` entry. `/p/<slug>/…` crumbs are unchanged.

No route, query parameter, translation key, analytics key, or feature flag
contains "everything", so the rename needs no redirect. There is no i18n layer.

Acceptance search (must return nothing):

```bash
grep -rnE "EVERYTHING|\"everything\"|clearEverything|Show everything|Everything you|Everything as|Everything with|label: \"Everything\"" src
```

## 4. Nav model

Each customizable item gets a stable `id`. Ids are persisted, so never rename or
reuse one.

`overview`, `inventory`, `projects`, `rooms`, `pets`, `sitting-instructions`,
`metrics`, `datasets`, `booklets` (that is also the default order).

Admin, Settings, the account menu, and the logo are fixed: no pin, move, or hide.

### Layout state

New pure module `src/lib/nav-layout.ts` (no React, no server imports):

```ts
export interface NavLayout {
  version: 1;
  pinned: string[]; // ids, display order
  order: string[];  // every unpinned id, visible or hidden, display order
  hidden: string[]; // subset of order
}
```

`DEFAULT_NAV_LAYOUT`: `pinned: []`, `order: <default order>`, `hidden: []`.

`normalizeNavLayout(input: unknown, knownIds): NavLayout`, applied on every read
and write:

1. Not an object with `version === 1` and three arrays → default.
2. Drop non-strings, unknown ids, and duplicates.
3. Remove pinned ids from `order` and `hidden`. Pinned wins over hidden.
4. Drop `hidden` ids not in `order` before step 5.
5. Insert each known id missing from both `pinned` and `order` into `order`
   after the nearest preceding default-order id that is in `order`, else at the
   start. It is visible. This is how future nav items appear for existing users.

Derived: pinned section = `pinned`; Household = `order` minus `hidden`; More =
`order` filtered to `hidden`.

Operations (pure, each returns a new layout):

| Operation | Behaviour |
| --- | --- |
| `pin(id)` | Remove from `order` and `hidden`, append to `pinned`. |
| `unpin(id)` | Remove from `pinned`, put at the start of `order`, visible. |
| `hide(id)` | If pinned, unpin first. Add to `hidden`; keep its place in `order`. |
| `show(id)` | Remove from `hidden`; it returns to its old place. |
| `move(id, section, index)` | Move within or between `pinned`, Household, More. `index` counts only that section's items. Crossing sections applies the matching pin or hide change. |

## 5. Interaction design

### Components

| Component (`src/components/sidebar/`) | Job |
| --- | --- |
| `sidebar-nav.tsx` | The `<nav aria-label="Main">`: three sections, drag state, live region |
| `sidebar-item.tsx` | Link, drag handle, options button, menu |
| `sidebar-more.tsx` | Disclosure for hidden items |
| `use-nav-layout.ts` | Layout state, optimistic save, undo, reset |

Call `useNavLayout` once in `AppShell` and pass it to both the desktop sidebar
and the mobile sheet. `nav.ts` adds `id` to `NavItem` for the nine items and
keeps `visibleNavGroups` returning default order. `isNavActive` is unchanged.

`tests/unit/app-shell-layout.test.ts` reads `app-shell.tsx` as text and expects
the `<nav aria-label="Main" … overflow-y-auto>` there. Move that assertion to
`sidebar-nav.tsx`.

The command palette always lists every page in default order, including hidden
ones. Layout never affects access.

### Row affordances

- At rest a row looks as it does today (icon and label).
- On row hover or `focus-within`: a grip handle replaces the icon, and a `⋯`
  button (`aria-label="Options for Inventory"`) appears at the right.
- On coarse pointers (`pointer-coarse:`): `⋯` is always visible and the grip
  sits beside it; the icon stays. Touch targets are at least 40px.
- Keep the `⋯` button in the DOM and focusable; hide it with opacity, not
  `display: none`.
- The menu opens from `⋯` and from right-click on the row (`preventDefault` the
  native menu; Shift+F10 and the Menu key fire the same event). Use the
  existing `DropdownMenu` primitive in controlled mode.

| Section | Menu items |
| --- | --- |
| Pinned | Unpin, Move up, Move down, Hide |
| Household | Pin to top, Move up, Move down, Hide |
| More | Show in sidebar, Pin to top |

Disable Move up on the first row and Move down on the last.

### Drag and drop

- No new dependency. Use pointer events on the grip only, with
  `touch-action: none` on it, so the list still scrolls by touch.
- Start after 4px of movement. Show the dragged row lifted and a 2px
  `bg-primary` insertion line. Escape or `pointercancel` aborts.
- While dragging, show empty targets: "Drop here to pin" above Household when
  nothing is pinned, and "Drop here to hide" at the bottom when More is empty.
- Dropping on the More header hides the item.
- Save once, on drop. The grip is `aria-hidden` and `tabIndex={-1}`; keyboard
  users use the menu or shortcuts.
- A click on the grip must not follow the link.

### Telling states apart

Never by colour alone:

- **Pinned:** its own section headed "Pinned", with a small filled pin icon
  (`size-3`, `text-muted-foreground`, `aria-hidden`) at the right of each row,
  replaced by `⋯` on hover or focus.
- **Active:** unchanged (accent background and left bar).
- **Hidden:** only under More, `text-muted-foreground`, indented `pl-6`.

### More

A button with `aria-expanded` and `aria-controls`, labelled `More (3)` with a
chevron. Collapsed on each load; its open state is not saved. It opens
automatically when the current page is a hidden item. Selecting a hidden item
navigates and leaves the layout alone.

### Empty states

| Case | Shown |
| --- | --- |
| Nothing pinned | No Pinned heading or placeholder (drop target only while dragging) |
| Nothing hidden | No More row |
| Household empty, items pinned | Omit the Household rows; keep its heading for Reset |
| All nine hidden | Under Household: "Your sidebar is clear. Open More to bring things back." |

### Reset

The Household heading has its own `⋯` ("Sidebar options") with **Reset
sidebar**, visible on hover, focus, and coarse pointers. It is disabled when the
layout equals the default. No confirmation; show a toast "Sidebar reset" with
**Undo** that restores the previous layout. `<Toaster />` is not mounted yet:
mount `@/components/ui/sonner` once in `AppShell`.

### Keyboard and accessibility

- Each section is a `<ul>` labelled by its heading, with `<li>` rows holding
  ordinary links. Do not use `listbox` or `application` roles.
- Tab order per row: link, then `⋯`. Menus follow Base UI keyboard behaviour.
- `Alt+ArrowUp` / `Alt+ArrowDown` on a focused row moves it within its section
  (Pinned or Household) and calls `preventDefault`. Announce it on the links
  with `aria-describedby` text: "Alt plus up or down arrows to reorder."
- After a move, pin, or show, keep focus on that item. After hide, focus the
  More button.
- A polite live region announces results: "Inventory moved up, position 2 of
  7.", "Inventory pinned.", "Inventory hidden. It's under More."
- Reorder and disclosure animations use `motion-safe:` only.
- Check light and dark themes.

## 6. Persistence

### Schema

New file `src/server/db/schema/preferences.ts`, exported from the schema index,
migration generated with `npm run db:generate`:

```ts
export const userNavLayouts = pgTable("user_nav_layouts", {
  userId: text("user_id").primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  layout: jsonb("layout").$type<NavLayout>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
```

No row means default. The table is per user, not per property. Leave it out of
exports and imports.

### Service and API

`src/server/services/navLayout.ts`: `getNavLayout(actor)`,
`saveNavLayout(actor, input)`, `resetNavLayout(actor)`. All act only on
`actor.userId`. All throw `ForbiddenError` if `actor.token` is set: this is a
browser preference, not part of the token API.

Route `src/app/api/v1/account/sidebar/route.ts`, using `apiHandler`:

| Method | Body | Response |
| --- | --- | --- |
| GET | none | `{ "layout": NavLayout }` |
| PUT | `NavLayout` | `{ "layout": NavLayout }` (normalized) |
| DELETE | none | `{ "layout": DEFAULT_NAV_LAYOUT }`; deletes the row |

No session → 401. API token → 403. PUT validates shape with zod in
`src/server/validation/navLayout.ts` (`version: 1`; each array at most 50
strings of at most 64 characters) → 400 on failure; unknown ids are dropped, not
rejected, so a stale tab still saves. PUT and DELETE call `writeAudit`
(`user.sidebar` / `user.sidebar_reset`, `propertyId: null`,
`entityType: "user"`). There is no new config key.

### Loading and saving

- `src/app/(app)/layout.tsx` calls `getNavLayout` and passes it to `AppShell`,
  so there is no flash and no client fetch on load.
- Changes apply immediately. Send one request at a time; if more changes arrive
  while one is in flight, send only the latest afterwards. Last write wins
  across tabs and devices.
- On failure, restore the last saved layout and toast "That sidebar change
  didn't save. Try again."
- Demo build: confirm the demo database setup picks up the new migration and
  that `npm run build:static` succeeds. Changes need only last until reload.

## 7. Places under Admin

"Places configuration" means listing, creating, editing, archiving places, and
managing their members and invitations.

### Routes

| Old | New |
| --- | --- |
| `/properties` | `/admin/places` |
| `/properties/[propertyId]/settings` | `/admin/places/[propertyId]` |

- Move the page files; delete the old ones. Keep the content. Use the "Household
  admin" eyebrow, title "Places", and `<AdminNav />`. Move
  `generateStaticParams` with the settings page.
- Add `{ href: "/admin/places", label: "Places" }` as the **first** tab in
  `admin-nav.tsx`. `/admin` still redirects to `/admin/users`. The sidebar has no
  separate Places link.
- Remove the `places` group from `nav.ts` and `/properties` from `visibleNav`.
- Permanent redirects in `next.config.ts`, in the non-static branch only (static
  export does not support `redirects()`):
  `/properties` → `/admin/places`, and
  `/properties/:propertyId/settings` → `/admin/places/:propertyId`.
- Update links: overview "Add a property" button and empty-state action
  (`src/app/(app)/page.tsx`), `router.push("/properties")` in `property-form`,
  and the settings links on the list page.
- `/p/<slug>` place pages stay, open to members as before. People reach them
  from Overview cards and the command palette's Places group.

### Permission

App admin (`actor.isAdmin`) only. **This removes a capability property owners
have today:** a non-admin owner can no longer edit or archive a place or manage
its members and invitations. Their access to the place's data does not change,
and no stored roles change.

Add `requireAppAdmin(actor)` to `services/authorization.ts` (throws
`ForbiddenError("Only app admins can manage places.")`). Call it first, before
any lookup, in:

- `updateProperty`, `archiveProperty`, `listMembers`, `addMember`,
  `removeMember` (`services/properties.ts`)
- `createInvitation`, `listInvitations`, `revokeInvitation`
  (`services/invitations.ts`)

Keep the existing `requirePropertyAccess` calls, which enforce token scopes and
property binding. `createProperty` and booklet import are already admin-only.
`canManageProperty` returns false for non-admins.

Reading stays as it is: `GET /api/v1/properties`,
`GET /api/v1/properties/{id}`, the service functions behind them, and invite
acceptance. Other owner-level actions (for example data import) are unchanged.

Affected endpoints, all returning `403 {"error":{"code":"forbidden",…}}` to
non-admins: `PATCH`/`DELETE /api/v1/properties/{id}`, every method on
`…/members` and `…/invitations`.

### Page access

- Non-admins never see the Admin group.
- `/admin/places*` for a signed-in non-admin returns HTTP 403 with a calm
  in-shell panel ("Only admins can manage places", link to Overview). Signed out
  → `/login`.
- `admin/layout.tsx` currently redirects non-admins to `/`, which would pre-empt
  the panel. Remove that one line (keep the signed-out redirect). The four
  existing admin pages each already redirect non-admins themselves, so their
  behaviour does not change.
- Each Places page checks `actor.isAdmin` before fetching and renders the panel.
- For the real status code, extend `src/proxy.ts` (matcher `/admin/places` and
  `/admin/places/:path*`) using the same re-fetch-with-bypass-header technique
  as the existing 404 handling, with status 403. Do not enable the experimental
  `forbidden()` flag. Client-side navigations need no status handling.

## 8. Migration for existing users

Nothing stores a sidebar layout today (no table, no local storage), so there is
no data migration. The new table starts empty, every user sees the default, and
the default order matches today's. Visible changes on upgrade: the group name,
and Places moving under Admin. `version` allows later layout shape changes.
Property data, memberships, and invitations are untouched. Note the owner
permission change in the PR description and release notes.

## 9. Implementation order and tests

These touch the same files (`nav.ts`, `app-shell.tsx`,
`navigation.test.ts`), so do them one after another.

1. **Rename** (`t_76f55ad0`): section 3. Keep the Places group for now.
2. **Places to Admin** (`t_008e9f5a`): section 7. Tests: each listed service
   throws for a non-admin owner and works for an admin; API 403 envelope; page
   and proxy 403; redirects; `visibleNavGroups(false)` has only `household`.
   Update existing tests that rely on owners managing members or settings.
   Update `README.md`, `docs/development.md`, and API key docs where they
   describe owner management.
3. **Customizable sidebar** (`t_3652739e`): sections 4–6 and 8. Tests: unit
   tests for `normalizeNavLayout` and every operation; integration tests for the
   API (auth, token rejection, normalization, reset, per-user isolation). In a
   browser: drag, touch, keyboard only, reload, second session, both themes.

Each change updates the design spec's sidebar and route sections for what it
ships.
