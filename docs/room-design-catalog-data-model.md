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

## API behaviour

Service: `src/server/services/rooms.ts` (room design catalog) and
`src/server/services/inventory/rooms.ts` (item ↔ room links); validation in
`src/server/validation/rooms.ts`.

- **Authorization:** every read requires property access as `viewer`; every
  write requires `editor`. `listRooms` and detail reads also require the
  property to be active. Lists exclude archived rows unless
  `includeArchived=true`, and use the composite indexes above.
- **Room detail payload:** `GET /api/v1/rooms/:roomId` calls `getRoomDesign`,
  which composes the `rooms` row with active `designEntries`, active
  `room_media_assets` split into `inspirationPhotos` and `otherPhotos`, and
  `projectLinks` (internal project summaries or external `{ url, title }`).
- **Routes:**
  - `GET` / `POST /api/v1/properties/:propertyId/rooms` — list and create rooms.
  - `GET` / `PATCH` / `DELETE /api/v1/rooms/:roomId` — detail, update, and
    archive (`DELETE` sets `archived_at`).
  - `GET` / `POST /api/v1/rooms/:roomId/design-entries` — list (optional
    `status`, `includeArchived`) and create entries.
  - `GET` / `PATCH` / `DELETE /api/v1/design-entries/:entryId` — entry detail,
    update, and archive.
  - `GET` / `POST /api/v1/rooms/:roomId/media` — list media (optional
    `category`, `includeArchived`) and upload a photo as `multipart/form-data`
    (`file`, `category`, `caption`).
  - `GET` / `PATCH` / `DELETE /api/v1/rooms/:roomId/media/:mediaId` — media
    metadata, caption update, and deletion (archives the row and removes the
    stored file and thumbnail).
  - `GET /api/v1/rooms/:roomId/media/:mediaId/content` and `.../thumbnail` —
    authenticated binary streams (`Cache-Control: private, no-store`).
  - `GET` / `POST /api/v1/rooms/:roomId/projects` and
    `DELETE /api/v1/rooms/:roomId/projects/:linkId` — list, create, and
    hard-delete project links.
  - `GET` / `POST /api/v1/items/:itemId/rooms` and
    `DELETE /api/v1/items/:itemId/rooms/:linkId` — list, link, and unlink
    inventory items (`{ rooms, total }` on list).
  - `GET /api/v1/rooms/selectable` — accessible rooms for pickers and the
    unified list Room filter.
- **Serialization:** `serializeRoomMedia` strips `storage_key` and
  `thumbnail_storage_key`; photo bytes are served only through the authorized
  content/thumbnail routes and the keys are never serialized.
- **Validation and removal:** `category`, link targets, URLs, and upload
  type/size are validated at the API boundary with the DB constraints as
  backstop. `rooms`, `room_changes`, and `room_media_assets` use `archived_at`
  for soft removal; `room_projects` links and `item_room_links` are
  hard-deleted join rows. Every mutation is audited.
- **Share booklets:** external links and media are intentionally omitted from
  share-booklet exports; see `docs/share-booklet-schema.md` for that contract.

## Migration and rollback

`drizzle/0003_room_design_catalog.sql` adds `room_media_assets`, extends
`room_projects` for external links, and adds the active-row indexes. The
rollback script in `drizzle/rollbacks/0003_room_design_catalog.down.sql`
removes `room_media_assets`, deletes external-only link rows (the prior schema
cannot represent them), drops the new columns/indexes/constraints, and restores
`room_projects.project_id NOT NULL`. `tests/integration/room-catalog-schema.test.ts`
exercises apply/rollback/re-apply inside a transaction.
