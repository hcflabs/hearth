# Moving share booklet schema (v1)

This document defines the JSON contract, validation rules, redaction policy,
and forward-compatibility rules for a **Hearth moving share booklet**: a
deliberately narrow snapshot of a property that the current owners can hand to
the next owners as JSON (for importing as a new house) or render as a printed
PDF.

Implementations:

- Machine-readable structural schema:
  [`docs/schemas/share-booklet.v1.schema.json`](schemas/share-booklet.v1.schema.json)
- Validation, cross-field rules, redaction allowlists, and redaction helpers:
  [`src/server/validation/share-booklet.ts`](../src/server/validation/share-booklet.ts)
- Valid and invalid fixtures:
  [`tests/fixtures/share-booklet/`](../tests/fixtures/share-booklet/)
- Schema and redaction tests:
  [`tests/unit/share-booklet-schema.test.ts`](../tests/unit/share-booklet-schema.test.ts)
- Selection workflow, draft service, preview/export document hook, JSON
  export/import services, and HTTP routes:
  [`src/server/services/booklets.ts`](../src/server/services/booklets.ts),
  [`src/server/services/bookletImport.ts`](../src/server/services/bookletImport.ts),
  [`src/server/validation/booklets.ts`](../src/server/validation/booklets.ts),
  and [`src/app/api/v1/properties/[propertyId]/booklets`](../src/app/api/v1/properties/[propertyId]/booklets/route.ts)
- User-facing workflow at `/booklets`:
  [`src/components/booklets/booklet-builder.tsx`](../src/components/booklets/booklet-builder.tsx),
  [`src/components/booklets/booklet-import.tsx`](../src/components/booklets/booklet-import.tsx)

This is separate from the full property export bundle (`GET
/api/v1/export/:propertyId/json`). The full bundle is a backup/restore format;
the share booklet is a selected, redacted handover document. A booklet must
never be produced by dumping the full bundle.

## File identity and versioning

```json
{
  "schemaVersion": 1,
  "kind": "hearth.share-booklet",
  "manifest": {},
  "rooms": [],
  "metrics": [],
  "ownerNotes": {},
  "exportMetadata": {}
}
```

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Integer major version. Currently `1`. |
| `kind` | Constant `"hearth.share-booklet"`. Distinguishes a booklet from the full export bundle and future formats. |
| `manifest` | Versioned booklet identity, source property metadata, selection declaration, and redaction declaration. |
| `rooms` | Selected room snapshots and selected room-design page fields. |
| `metrics` | Selected metric snapshots and their readings. |
| `ownerNotes` | Optional owner-authored notes, present only when selected. |
| `exportMetadata` | Format, export timestamp, and generator identity. |

### Version compatibility contract

1. Readers must require `kind === "hearth.share-booklet"`.
2. Readers must check `schemaVersion` before structural validation:
   - `schemaVersion: 1` — parse with the v1 contract.
   - a lower supported version — migrate to v1, then parse.
   - a higher version — fail with a clear incompatible-version message such
     as `"This booklet version isn't supported. Expected schemaVersion 1."`;
     do not guess or partially import it.
3. `schemaVersion` is the major contract version. Any structural change
   (adding, removing, renaming, or changing the type/meaning of a field)
   increments it and ships a migration into the next version. v1 readers are
   intentionally closed: unknown properties are rejected rather than ignored,
   so private or future fields cannot slip through unnoticed.
4. Future readers must keep accepting v1 booklets through an explicit
   migration path. Future writers must keep emitting v1 until a migration is
   available; a v2 reader is expected to accept both v1 and v2.
5. `manifest.redaction.policyVersion` is independent of `schemaVersion`. If
   the shareable/private field classification changes, bump both the redaction
   policy version and (for structural changes) `schemaVersion`.

The validator reports kind/version errors before structural errors so import
UIs can surface an actionable compatibility message.

## Manifest

`manifest` is required and strict.

```json
"manifest": {
  "bookletId": "5f0c9d2e-1b7a-4c3d-9e2f-8a1b2c3d4e5f",
  "title": "Maple Street house handbook",
  "createdAt": "2026-12-31T18:00:00.000Z",
  "locale": "en-US",
  "sourceProperty": {},
  "selection": {},
  "redaction": {}
}
```

| Field | Type / rule | Notes |
| --- | --- | --- |
| `bookletId` | UUID | Generated for the booklet, not copied from a database record. |
| `title` | string, 1–200 | Human title shown on the cover. |
| `createdAt` | ISO 8601 date-time with offset | Booklet creation time, generated. |
| `locale` | BCP 47-style tag (e.g. `en-US`) | Formatting locale for PDF/UI labels. |
| `sourceProperty` | object | Shareable property metadata; see below. |
| `selection` | object | Declares what the owner chose and must match the body. |
| `redaction` | object | Declares the redaction policy and applied categories. |

### `sourceProperty` (shareable property metadata)

All ten fields are required; address components and `timezone` are nullable
when the source property has none.

| Field | Type / rule | Shareable? |
| --- | --- | --- |
| `name` | string, 1–160 | Yes |
| `kind` | `primary_residence`, `rental`, `secondary`, `land`, `storage`, `vehicle`, `other` | Yes |
| `addressLine1`, `addressLine2` | string/null, ≤ 200 each | Yes |
| `city`, `region` | string/null, ≤ 120 each | Yes |
| `postalCode` | string/null, ≤ 32 | Yes |
| `country` | string/null, ≤ 80 | Yes |
| `timezone` | string/null, ≤ 100 | Yes |
| `currency` | three uppercase letters (`^[A-Z]{3}$`) | Yes |

`properties.notes` is **not** copied automatically. Raw property notes can
contain gate codes, alarm instructions, or other sensitive text; if owners
want that content shared, they must copy the intended text into `ownerNotes`.

### `selection`

```json
"selection": {
  "roomCount": 2,
  "metricCount": 1,
  "roomDesignFields": ["notes", "paintColor", "paintColorHex", "paintBrand", "paintFinish", "paintCode", "changes"],
  "includeOwnerNotes": true
}
```

| Field | Type / rule | Semantic rule |
| --- | --- | --- |
| `roomCount` | integer 0–100 | Must equal `rooms.length`. |
| `metricCount` | integer 0–100 | Must equal `metrics.length`. |
| `roomDesignFields` | unique array of design-field names | Every key present in any room's `design` object must appear here, and each listed name must be one of the seven allowlisted fields below. If no rooms are included, this array must be empty. |
| `includeOwnerNotes` | boolean | `true` requires `ownerNotes`; `false` forbids `ownerNotes`. |

At least one piece of content must be present: a room, a metric, or owner
notes. `roomCount`/`metricCount` are declarations, not replacements for the
arrays; a mismatch is a validation error.

| `roomDesignFields` value | Source field on the room-design page |
| --- | --- |
| `notes` | `rooms.notes` |
| `paintColor` | `rooms.paint_color` |
| `paintColorHex` | `rooms.paint_color_hex` |
| `paintBrand` | `rooms.paint_brand` |
| `paintFinish` | `rooms.paint_finish` |
| `paintCode` | `rooms.paint_code` |
| `changes` | Selected `room_changes` rows (shareable subset) |

The room-design catalog is defined in `src/server/db/schema/rooms.ts`; the
`roomType` enum in the booklet mirrors `rooms.room_type`. Keep those lists in
sync if the room-design catalog changes.

### `redaction`

```json
"redaction": {
  "policyVersion": "1",
  "mode": "omit",
  "excludedCategories": [
    "account_identity",
    "credentials_and_tokens",
    "memberships_and_invitations",
    "audit_and_security_logs",
    "internal_identifiers",
    "source_timestamps_and_ownership",
    "attachment_storage",
    "private_inventory_and_finance",
    "projects_and_datasets",
    "raw_property_notes"
  ]
}
```

- `policyVersion` is `"1"`.
- `mode` is `"omit"`: redacted values are absent, not replaced with
  `"[redacted]"` or placeholder strings.
- `excludedCategories` is a non-empty unique list from the enum above. It
  records which categories were applied; it never contains values from the
  source data.

## Selected rooms and room-design fields

```json
{
  "ref": "room-kitchen",
  "name": "Kitchen",
  "roomType": "kitchen",
  "design": {
    "notes": "South-facing window over the sink.",
    "paintColor": "Sage",
    "paintColorHex": "#A7B39A",
    "paintBrand": "Benjamin Moore",
    "paintFinish": "Eggshell",
    "paintCode": "OC-123",
    "changes": [
      {
        "title": "Repaint upper cabinets",
        "description": "Cream lacquer with soft-close hinges.",
        "status": "planned"
      }
    ]
  }
}
```

| Field | Rule |
| --- | --- |
| `ref` | Local reference matching `^[a-z0-9][a-z0-9._-]{0,63}$`; unique among rooms. Not a database id. |
| `name` | string, 1–120 |
| `roomType` | 13-value enum mirrored from `rooms.room_type`: `living_room`, `bedroom`, `kitchen`, `dining_room`, `bathroom`, `office`, `hallway`, `laundry`, `garage`, `basement`, `attic`, `outdoor`, `other` |
| `design` | Optional strict object; must be non-empty if present; keys must be a subset of `manifest.selection.roomDesignFields`. |

`design` fields:

| Field | Rule |
| --- | --- |
| `notes` | string/null, ≤ 5000 |
| `paintColor` | string/null, ≤ 120 |
| `paintColorHex` | six-digit hex colour `#RRGGBB` or null |
| `paintBrand` | string/null, ≤ 120 |
| `paintFinish` | string/null, ≤ 120 |
| `paintCode` | string/null, ≤ 64 |
| `changes` | array of at most 50 room changes |

Room change (`changes[]`): strictly `title` (1–160), `description`
(string/null, ≤ 5000), and `status` (`dreaming`, `planned`, `in_progress`,
`done`). Linked project ids/names, room ids, `createdBy`, timestamps, and
attachments are intentionally omitted. A room-design page can display linked
projects, inventory items, and attachments; those belong to excluded
categories in v1.

Limits: at most 100 rooms and 50 changes per room.

## Selected metrics

```json
{
  "ref": "metric-electricity",
  "name": "Electricity use",
  "description": "Monthly meter reading in kilowatt-hours.",
  "kind": "measurement",
  "unit": "kWh",
  "category": "Utilities",
  "aggregation": "sum",
  "targetValue": 900,
  "readings": [
    { "recordedOn": "2026-10-01", "value": 712.5, "notes": null }
  ]
}
```

| Field | Rule |
| --- | --- |
| `ref` | Local reference, same pattern as room `ref`; unique among metrics. |
| `name` | string, 1–200 |
| `description` | string/null, ≤ 5000 |
| `kind` | `measurement`, `currency`, `count`, `ratio` |
| `unit` | string, 1–50 |
| `category` | string/null, ≤ 120 |
| `aggregation` | `sum`, `avg`, `last`, `max`, `min` |
| `targetValue` | finite number or null; ±1,000,000,000,000 |
| `readings` | array of at most 2000 readings; may be empty |

Metric reading (`readings[]`): strictly `recordedOn` (`YYYY-MM-DD`, valid
calendar date), `value` (finite number, ±1,000,000,000,000), `notes`
(string/null, ≤ 2000). Metric ids, property ids, `isActive`, `createdBy`,
`updatedBy`, `createdAt`, `updatedAt`, and `archivedAt` are omitted.

## Owner notes

`ownerNotes` is present exactly when `manifest.selection.includeOwnerNotes` is
true. When present it must contain either a non-empty `intro` or at least one
entry.

| Field | Rule |
| --- | --- |
| `intro` | string, 1–5000, optional |
| `entries` | array of at most 100 entries, optional |

Each entry is strictly `{ "title": string(1–160), "body": string(1–5000) }`.
Owner notes are free text. They are the intended place for handover
instructions, quirks, and maintenance tips; the schema cannot detect secrets
typed into them, so the selection flow must show a preview and the owner must
review before export.

## Export metadata

```json
"exportMetadata": {
  "format": "json",
  "exportedAt": "2026-12-31T18:05:00.000Z",
  "generator": { "name": "hearth", "version": "0.1.0" }
}
```

| Field | Rule |
| --- | --- |
| `format` | constant `"json"` |
| `exportedAt` | ISO 8601 date-time with offset, generated at export |
| `generator.name` | constant `"hearth"` |
| `generator.version` | semantic version of Hearth that produced the file |

PDF output is a rendering of the same validated booklet and must follow the
same redaction rules; it is not a separate JSON format. `exportedAt` and
`generator` are generated metadata, never copied from a source row.

## Shareable vs private field classification

Redaction is **allowlist-first**: only the fields listed as shareable are
copied by the `redact*` helpers. The table below records the source-to-booklet
mapping and everything that must remain private.

### Shareable fields (require explicit selection/approval)

| Source area | Shareable fields | Selection requirement |
| --- | --- | --- |
| Property metadata | `name`, `kind`, `addressLine1`, `addressLine2`, `city`, `region`, `postalCode`, `country`, `timezone`, `currency` | Included in `manifest.sourceProperty` as the booklet's source metadata. |
| Room identity | `name`, `roomType` | The room must be selected; `ref` is generated locally. |
| Room-design fields | `notes`, `paintColor`, `paintColorHex`, `paintBrand`, `paintFinish`, `paintCode`, `changes` | Each field must be listed in `manifest.selection.roomDesignFields`. |
| Room changes | `title`, `description`, `status` | Only when `changes` is selected; only selected changes are copied. |
| Metrics | `name`, `description`, `kind`, `unit`, `category`, `aggregation`, `targetValue` | The metric must be selected. |
| Metric readings | `recordedOn`, `value`, `notes` | Readings of a selected metric; included as the metric snapshot. |
| Owner notes | `intro`, `entries[].title`, `entries[].body` | Only when owner notes are selected and reviewed; present iff `includeOwnerNotes` is true. |

### Private fields (never exported)

These are always omitted from JSON and PDF, even if present on the source
record or supplied in a selection payload.

| Category | Fields / data |
| --- | --- |
| Account identity | `user.id`, user display name/email/email verification/avatar, account role/ban fields |
| Credentials and tokens | password hashes, session tokens, OAuth access/refresh/id tokens, account/provider ids, 2FA/TOTP secrets, API token prefixes/hashes/scopes, verification values |
| Memberships and invitations | property member lists and roles, invitation emails, invite token hashes, inviter ids, invitation expiry/acceptance fields |
| Audit and security logs | audit events, actor ids, diffs, IP addresses, user agents |
| Internal identifiers | database UUIDs (`id`, `propertyId`, `roomId`, `locationId`, `metricId`, `readingId`, `datasetId`, `rowId`, `projectId`, `attachmentId`, `entityId`), `externalId`, `slug` |
| Source timestamps and ownership | `createdBy`, `updatedBy`, `createdAt`, `updatedAt`, `archivedAt` on source rows (booklet timestamps are generated) |
| Attachment storage | `storageKey`, `thumbnailStorageKey`, `uploadedBy`, `downloadUrl`, `archivePath`, binary files, thumbnails |
| Private inventory/finance | serial numbers, barcodes, asset tags, purchase/current/replacement/insured values, receipt numbers, borrower names/contacts, custom fields, item loans and maintenance records |
| Projects and datasets | project/task/expense records, linked-project details on room changes, dataset definitions and rows |
| Raw property notes | `properties.notes` is not copied automatically; only owner-authored `ownerNotes` are shareable |

### Redaction mechanics

- The `redact*` helpers in `src/server/validation/share-booklet.ts` copy only
  allowlisted fields. `redactRoomForBooklet` also applies the selected
  room-design field set and maps room changes down to
  `{ title, description, status }`.
- `findPrivateFieldPaths` scans the whole document for forbidden keys as a
  second line of defense; `validateShareBooklet` rejects a booklet containing
  any of them, even if the strict schema would otherwise have caught them.
- Missing values are omitted or `null` where the schema requires a nullable
  field. Redacted fields are never serialized as `"[redacted]"`, empty
  placeholders, or sentinel values that could be mistaken for real data.
- The manifest records the redaction policy version, mode, and applied
  categories, never the redacted values or counts of omitted private records.
- **Free-text caveat:** `notes`, `description`, `intro`, and entry `body`
  fields are owner-authored text. The schema validates shape, not secrets;
  selection/preview UI must let the owner review and edit text before export,
  and default selections must not auto-copy raw property notes or audit text.

## Validation rules

Validation has two layers plus a privacy scan:

1. **JSON Schema (draft-07)** — structural shape: strict objects
   (`additionalProperties: false`), required keys, constants (`kind`,
   `schemaVersion`, policy version, format, generator name), enums, patterns,
   formats (`uuid`, `date`, `date-time`), string lengths, array limits,
   numeric ranges, and owner-notes presence/content rules.
2. **Zod (`shareBookletSchema`)** — the same structure plus cross-field
   invariants:
   - `selection.roomCount === rooms.length`
   - `selection.metricCount === metrics.length`
   - `ownerNotes` present iff `selection.includeOwnerNotes` is true, and it
     must have an intro or at least one entry
   - at least one of rooms, metrics, or owner notes is present
   - `roomDesignFields` is unique, contains only allowed fields, is empty
     when there are no rooms, and is a superset of every key actually present
     in any room's `design`
   - room `ref` values are unique; metric `ref` values are unique
3. **Private-field scan** — `findPrivateFieldPaths` reports any forbidden key
   path (for example `$.rooms[0].createdBy`), and validation fails with those
   issues in addition to schema issues.

Limits enforced: 100 rooms, 100 metrics, 50 changes per room, 2000 readings
per metric, 100 owner-note entries, and the per-field length/number limits
listed above. Import implementations should also honor `IMPORT_MAX_ROWS` /
upload-size limits at the request boundary.

Error handling: `validateShareBooklet(input)` returns
`{ ok: true, booklet }` or `{ ok: false, issues }` where `issues` is a map of
path/key to message. `parseShareBooklet(input)` throws a `ValidationError`
carrying the first message and the aggregated `issues`. Unsupported versions
and wrong `kind` are reported before structural validation.

### Fixture coverage

Run the schema tests with:

```bash
./node_modules/.bin/vitest run tests/unit/share-booklet-schema.test.ts
```

Valid fixtures (`tests/fixtures/share-booklet/valid/`):

| Fixture | Coverage |
| --- | --- |
| `full-json-export.json` | Two rooms with full design fields and changes, one metric with readings, owner notes, all redaction categories. |
| `minimal-valid.json` | One room with no design fields, no metrics, no owner notes. |
| `metrics-and-notes-only.json` | No rooms, one metric (empty readings, null target), intro-only owner notes. |

Invalid fixtures (`tests/fixtures/share-booklet/invalid/`):

| Area | Fixtures |
| --- | --- |
| Version/file identity | `unsupported-version.json` (schemaVersion 2), `wrong-kind.json`, `missing-schema-version.json` |
| Strict structure | `unknown-top-level-field.json`, `missing-manifest-title.json`, `missing-room-name.json`, `bad-booklet-id.json`, `invalid-locale.json`, `invalid-property-kind.json`, `invalid-room-type.json`, `invalid-currency.json` |
| Format/range | `invalid-paint-hex.json`, `invalid-room-change-status.json`, `invalid-date.json` (`2026-02-30`) |
| Privacy | `private-property-fields.json` (`createdBy`, `slug`, `archivedAt`), `private-room-fields.json` (`createdBy`, `propertyId`, `updatedAt`), `unknown-design-field.json` (`createdBy` in design), `private-metric-fields.json` (`createdBy`, `propertyId`) |
| Selection invariants | `room-count-mismatch.json`, `metric-count-mismatch.json`, `undeclared-design-field.json`, `duplicate-room-ref.json`, `duplicate-metric-ref.json`, `room-design-fields-without-rooms.json`, `room-design-empty.json` |
| Owner notes | `owner-notes-missing.json`, `owner-notes-unexpected.json`, `owner-notes-empty.json` |
| Empty/malformed | `empty-booklet.json`, `malformed.json` (not valid JSON) |

The tests assert that both validation layers accept all valid fixtures, every
invalid fixture is rejected with issues, structural invalid fixtures fail the
JSON Schema specifically, semantic/cross-field fixtures fail through Zod, and
the redaction helpers strip private fields while producing a booklet that
validates.

## Selection workflow and draft storage

The `/booklets` page lets an owner choose a property, tick rooms, room-design
fields, metrics, and owner notes, preview the validated booklet, and save or
revise a draft selection. Drafts live in `share_booklets`: they store only the
selection (`room_ids`, `room_design_fields`, `metric_ids`, owner-note inclusion
and owner-authored text) plus title/locale and audit metadata. The booklet
document itself is rebuilt from live source rows with the `redact*` helpers on
every preview or export, so only selected, shareable fields appear and stale
source data cannot be smuggled through the draft.

HTTP routes under `/api/v1/properties/:propertyId/booklets`:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/booklets` | List this property's saved drafts. |
| `POST` | `/booklets` | Create a draft selection (editor/owner). |
| `GET` | `/booklets/source` | Shareable room, room-design, metric, and property options. |
| `POST` | `/booklets/preview` | Preview an unsaved selection; returns `{ ok, booklet }` or `{ ok: false, issues }`. |
| `GET` | `/booklets/:bookletId` | Read one draft. |
| `PATCH` | `/booklets/:bookletId` | Revise title, selection, or owner notes. |
| `GET` | `/booklets/:bookletId/preview` | Preview a saved draft. |
| `GET` | `/booklets/:bookletId/export/json` | Download the validated, redacted JSON booklet (viewer read). |
| `GET` | `/booklets/:bookletId/export/pdf` | Download the same validated booklet as a print-safe A4 PDF (viewer read). |

Global booklet import route:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/v1/booklets/import` | Import a booklet JSON document as a new property (app-admin only, matching property creation). |

`GET /api/v1/booklets/:bookletId/export/json` calls `exportBookletJson`, which
wraps `buildShareBookletForExport` and records a `share_booklet.export` audit
event. It rebuilds the redacted document, runs the full v1 validation
(including the private-field scan), and returns a validated `ShareBooklet`. A
draft that is incomplete (for example owner notes selected with no text) throws
a `ValidationError` with the same `issues` shown in preview.

`GET /api/v1/booklets/:bookletId/export/pdf` calls `exportBookletPdf`, which
calls the same `buildShareBookletForExport` document hook, renders it with
`renderShareBookletPdf` (`src/lib/booklets-pdf.ts`), and audits the export with
`format: "pdf"`. The PDF is a fixed-margin A4 document with a cover page
(booklet title, property summary, selection declaration, redaction statement),
property summary, selected rooms and selected design fields, selected metrics
and readings, optional owner notes, and a footer page indicator on every page.
The renderer reads only allowlisted fields on the validated booklet, wraps long
text, paginates explicitly, and replaces characters outside the PDF standard
font encoding with `?` so print never drops glyphs. Unselected content is
absent because it never exists on the booklet document passed to the renderer.

`POST /api/v1/booklets/import` passes the request body to
`importBookletAsNewHouse(actor, input)` in
`src/server/services/bookletImport.ts`, which validates the whole booklet,
checks `IMPORT_MAX_ROWS` and request size (`MAX_UPLOAD_MB`), and writes the
property, membership, default categories, rooms, room changes, metrics, metric
readings, owner notes, and audit events in one transaction. Only allowlisted
fields are copied; refs, booklet ids, source UUIDs, timestamps, and generator
metadata are ignored on import.

`src/server/db/schema/rooms.ts` defines the room-design catalog tables
(`rooms`, `room_changes`, `room_projects`) that the selection workflow reads;
the room-type and design-field lists must stay in sync with the schema contract.

## Import-as-new-house mapping (compatibility)

An import of a v1 booklet creates a **new property** and must not reuse source
database identifiers. `ref` values are export-local handles only; they are
ignored after import and new ids are generated.

| Booklet path | Target on import |
| --- | --- |
| `manifest.sourceProperty` | New property: `name`, `kind`, address fields, `timezone`, `currency`; generate a new `id` and `slug`. |
| `rooms[].name`, `roomType` | New room row with `propertyId` set to the new property; generate a new room id. |
| `rooms[].design.notes`, paint fields | Copy selected fields onto the new room row; omitted fields stay null. |
| `rooms[].design.changes[]` | New room-change rows linked to the new room; preserve `title`, `description`, `status`; project links are not carried. |
| `metrics[]` | New metric row with `name`, `description`, `kind`, `unit`, `category`, `aggregation`, `targetValue`; generate a new metric id. |
| `metrics[].readings[]` | New metric-reading rows linked to the new metric; preserve `recordedOn`, `value`, `notes`. |
| `ownerNotes` | Import into the new property's `notes` field as handover notes: preserve the intro and each titled entry as readable text; do not merge into unrelated property fields or audit data. |
| `manifest`/`exportMetadata` | Bookkeeping only; `schemaVersion`/`kind` control parsing. `bookletId`, timestamps, and generator metadata are not copied into domain rows. |

Import rules:

- Reject unsupported `schemaVersion` or wrong `kind` with a clear
  incompatible-file error; do not partially import.
- Run full validation (including semantic rules and private-field scan) before
  any writes, and apply writes in one transaction.
- Ignore source UUIDs, `slug`, `createdBy`, and timestamps; assign new ids and
  the importing actor as owner/creator.
- Do not carry over any field marked private in this document. The JSON
  Schema's strictness plus the private-field scan is the enforcement point.
- Conflict/duplicate handling: a v1 booklet is designed for **import as a new
  house**, so refs are not globally unique merge keys. Each import generates a
  new property id and, if the source name's slug is already used, a unique
  suffixed slug. Importing the same booklet more than once creates separate
  houses with independent rows; it never merges into or overwrites an existing
  property. Duplicate room/metric refs inside one file are rejected by
  validation, and the import runs in one transaction so failed imports leave no
  partial rows behind.
- Limits in this schema apply on import; additionally enforce the app's
  request/row limits and return actionable `ValidationError` issues.

## Out of scope for v1

- Attachment binaries, thumbnails, download URLs, and storage keys (room
  design inspiration/photos are omitted; if added in a future version, only
  selected metadata/binary handling with the same storage redaction rules may
  be introduced).
- Inventory items, loans, maintenance plans/logs, projects, tasks, expenses,
  and datasets.
- Memberships, invitations, API tokens, sessions, and audit events.
- Automatic copying of `properties.notes`; owners must explicitly author
  `ownerNotes`.

Any future addition is a schema change: define the shareable/private
classification, add fixtures, bump `schemaVersion`, and provide a migration
so older booklets remain importable.
