# Room design catalog — data model

Status: implemented schema for the per-house room design catalog.
Date: 2026-12-31
Migration: `drizzle/0003_room_design_catalog.sql` (rollback: `drizzle/rollbacks/0003_room_design_catalog.down.sql`)
Schema source: `src/server/db/schema/rooms.ts`

## House mapping

Hearth's existing `properties` table is the house record. There is no separate
`houses` table: every catalog row carries `property_id`, scoped and authorized
through `requirePropertyAccess` like other property data. A room must reference
a property (`rooms.property_id NOT NULL`).

## Tables

| Table | Purpose | Key fields |
| --- | --- | --- |
| `rooms` | A room in a house and its finish record. | `property_id` FK → `properties.id`, `name`, `room_type` (`RoomType`), `notes`, `paint_color`, `paint_color_hex`, `paint_brand`, `paint_finish`, `paint_code`, `sort_order`, `archived_at` |
| `room_changes` | Design entries / ideas and recorded changes for a room. | `property_id`, `room_id` FK → `rooms.id`, `title`, `description`, `status` (`dreaming` \| `planned` \| `in_progress` \| `done`), optional `project_id` |
| `room_media_assets` | Uploaded photos for a room. | `property_id`, `room_id`, `category` (`inspiration` \| `other`), `filename`, `caption`, `mime_type`, `size_bytes`, `storage_key`, `thumbnail_storage_key`, `sort_order`, `uploaded_by`, `archived_at` |
| `room_projects` | Links a room to an internal project or an external project URL. | `property_id`, `room_id`, nullable `project_id` FK → `projects.id`, nullable `url`, `title`; check enforces exactly one target |
| `item_room_links` | Inventory selection: links an inventory item to a catalog room. | `property_id`, `item_id` FK → `items.id`, `room_id` FK → `rooms.id`, `created_by`; unique `(item_id, room_id)` prevents duplicate links |

All four catalog tables cascade from `properties`; `room_changes`, `room_media_assets`,
and `room_projects` cascade from `rooms`. `room_changes.project_id` sets null on
project deletion; `room_projects.project_id` cascades on project deletion.
`item_room_links` cascades from both its item and its room so an archived or
deleted catalog room never leaves a dangling inventory link.

## Indexes and constraints

- Rooms by house: `rooms_property_idx` (`property_id`) and
  `rooms_property_archived_idx` (`property_id`, `archived_at`).
- Design entries by house/room: `room_changes_property_idx`,
  `room_changes_room_idx`, plus active-row composites
  `room_changes_property_archived_idx` and `room_changes_room_archived_idx`.
- Media by room/category: `room_media_assets_room_category_idx`
  (`room_id`, `category`, `archived_at`); `room_media_assets_property_idx`;
  unique `room_media_assets_storage_key_unique`; check restricts `category` to
  `inspiration`/`other`.
- Links: unique `(room_id, project_id)` for internal links, partial unique
  `(room_id, url) WHERE url IS NOT NULL` for external links,
  `room_projects_room_idx` for per-room listing, and
  `room_projects_one_target_check` requiring exactly one of `project_id` or
  `url`.

## Downstream API guidance

- House-scoped list endpoints filter `rooms.property_id = :propertyId` and, by
  default, `archived_at IS NULL`; use the composite indexes above.
- A room detail payload composes the `rooms` row with active `room_changes`
  (design entries), `room_media_assets` grouped by category into
  `inspirationPhotos` and `otherPhotos`, and `room_projects` links (internal
  project summaries or external `{ url, title }`).
- `storage_key` / `thumbnail_storage_key` are internal-only; serve photo bytes
  through authorized routes and never serialize the keys.
- Validate `category`, link targets, URLs, and upload type/size at the API
  boundary; the DB check/unique constraints backstop them.
- Deleting media/links follows the mutation path chosen by the API service;
  `archived_at` on `rooms`, `room_changes`, and `room_media_assets` supports
  soft removal while `room_projects` links are hard-deleted join rows.
- External links and media are intentionally omitted from share-booklet
  exports; see `docs/share-booklet-schema.md` for that contract.

## Migration and rollback

`drizzle/0003_room_design_catalog.sql` adds `room_media_assets`, extends
`room_projects` for external links, and adds the active-row indexes. The
rollback script in `drizzle/rollbacks/0003_room_design_catalog.down.sql`
removes `room_media_assets`, deletes external-only link rows (the prior schema
cannot represent them), drops the new columns/indexes/constraints, and restores
`room_projects.project_id NOT NULL`. `tests/integration/room-catalog-schema.test.ts`
exercises apply/rollback/re-apply inside a transaction.
