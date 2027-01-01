# Pet tracker — canonical data model, sensitivity registry, storage plan, and REST API contract

Status: **normative design** (implementation may begin from this document alone).
Date: 2026-12-31
Kanban card: `t_effe27ab`
Related design: `docs/superpowers/specs/2026-12-30-hearth-design.md`
Downstream cards: `t_323d91c9` (persistence + API), `t_41394a96` (Pets UI), `t_42a84e0f` (redacted sitter export), `t_193ae0c8` (E2E + security review).

This document is the single source of truth for the pets tracker. Field names, nullability,
sensitivity tags, table names, routes, and response shapes defined here are normative; do not
rename or re-interpret them in downstream work. If something is missing, add it here first.

## 1. Scope and product constraints

- Pets are **household-level records**. They are **not** owned by a property and must not have a
  `property_id` column or be nested under `/p/[propertySlug]/...`.
- The Pets feature is a top-level area alongside Inventory and Projects (`/pets`, `/pets/[petId]`).
- The six required domains are:
  1. Pet core metadata + time-series weight log
  2. Health procedures and attached documents/photos
  3. Vaccinations with due/booster dates
  4. Insurance policies
  5. Emergency vet contacts
  6. Handling instructions for sitters, including owner/backup contact details
- The **redacted sitter handoff** is generated from an **allowlist** of fields tagged
  `sitter-safe`. Fields tagged `public` or `sensitive` are not included. The allowlist is exact:
  `sensitivity === "sitter-safe"`. This is never a denylist.
- All pet endpoints are authenticated. There is no unauthenticated/public pet endpoint.
- Soft-delete convention follows Hearth: `DELETE` sets `archived_at`; lists exclude archived rows
  unless `includeArchived=true`; permanent purge is app-admin-only and audited.

## 2. Sensitivity classification

Every persisted column and every API field has exactly one tag.

| Tag | Meaning | In redacted sitter handoff? |
|---|---|---|
| `public` | Non-confidential metadata or plumbing (IDs, timestamps, basic descriptors). Safe to show in any authenticated household view and safe in ordinary non-redacted exports. | **No** (not explicitly allowlisted) |
| `sitter-safe` | Explicitly cleared for a pet sitter / caregiver. Leaves the household only through the redacted handoff flow. | **Yes** |
| `sensitive` | Household-member-only data (medical history, identifiers, insurance, weight history, uploaded files). Must never appear in preview, print, download, or email handoff output. | **No** |

Rules:

- A field has one tag, never multiple. Medical/insurance identifiers are `sensitive`; the basic
  identity and care instructions a sitter needs are `sitter-safe`; plumbing is `public`.
- The export allowlist is computed only from `sitter-safe` entries. Do not hand-maintain a second
  list in the export code; import the shared registry below.
- Server-side filtering is mandatory. The client preview renders only what the handoff endpoint
  returns; it never receives the full pet object and hides fields locally.
- Full CRUD/list endpoints require authenticated household access (section 4). Sensitive fields
  are omitted from `GET /api/v1/pets` list summaries and returned only from detail/entity
  endpoints, which are still gated server-side.
- `storageKey` and `thumbnailStorageKey` are internal-only: never serialized in any API response.

## 3. Canonical schema

Conventions:

- PostgreSQL 16+, UUID primary keys (`gen_random_uuid()`), `timestamptz` for timestamps, `date`
  for calendar dates (API format `YYYY-MM-DD`, no timezone).
- Enumerations are stored as `text` with TypeScript union types, matching existing Hearth tables.
  Values are enforced by Zod at the API boundary. Drizzle/DB check constraints are optional; if
  added they must use exactly the value sets below.
- `created_by`, `updated_by`, `uploaded_by` reference `user.id` with `ON DELETE SET NULL`.
- All pet tables have `created_at timestamptz NOT NULL DEFAULT now()`; mutable tables have
  `updated_at timestamptz NOT NULL DEFAULT now()` updated explicitly by the service layer.
- `archived_at timestamptz NULL` exists on every pet entity except `pet_files` (files are
  physically deleted with their blob, matching existing attachment behavior).
- API JSON uses lowerCamelCase field names. Database columns use snake_case as shown.

### 3.1 Shared union types

```ts
export type Sensitivity = "public" | "sitter-safe" | "sensitive";

export type PetSex = "male" | "female" | "unknown";

export type WeightUnit = "g" | "kg" | "oz" | "lb";

export type HealthProcedureType =
  | "checkup"
  | "vaccination"
  | "surgery"
  | "dental"
  | "injury"
  | "illness"
  | "allergy"
  | "parasite_treatment"
  | "lab_test"
  | "imaging"
  | "hospitalization"
  | "other";

export type PetFileKind = "photo" | "document" | "medical_record" | "insurance" | "other";

export type VaccinationStatus = "overdue" | "due_soon" | "ok";
```

`species` is a free-text string (1–60 characters) so unusual pets are not blocked. The UI may offer
common suggestions (`dog`, `cat`, `bird`, `rabbit`, `reptile`, `fish`, `small_mammal`, `horse`,
`other`) but the API does not restrict it to that list.

### 3.2 `pets` — core metadata

Table: `pets`. No `property_id`. Soft-delete via `archived_at`.

| DB column | API field | Type | Null | Default | Sensitivity | Validation / notes |
|---|---|---|---|---|---|---|
| `id` | `id` | uuid | no | `gen_random_uuid()` | `public` | Primary key |
| `name` | `name` | text | no | — | `sitter-safe` | Trimmed, 1–80 chars |
| `species` | `species` | text | no | — | `sitter-safe` | Trimmed, 1–60 chars |
| `breed` | `breed` | text | yes | null | `sitter-safe` | Trimmed, ≤120 chars; empty → null |
| `sex` | `sex` | text (`PetSex`) | no | `"unknown"` | `public` | `male`, `female`, `unknown` only |
| `birth_date` | `birthDate` | date | yes | null | `public` | `YYYY-MM-DD`; must not be after UTC today |
| `birth_date_is_estimated` | `birthDateIsEstimated` | boolean | no | `false` | `public` | True when age/date is approximate |
| `microchip_number` | `microchipNumber` | text | yes | null | `sensitive` | Trimmed, 5–64 chars, `^[A-Za-z0-9-]+$`; empty → null; unique where not null; conflict → 409 |
| `color_markings` | `colorMarkings` | text | yes | null | `public` | Trimmed, ≤200 chars; empty → null |
| `created_by` | `createdBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `updated_by` | `updatedBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `created_at` | `createdAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `updated_at` | `updatedAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `archived_at` | `archivedAt` | timestamptz | yes | null | `public` | ISO-8601 UTC |

Indexes:

- `pets_archived_idx` on `(archived_at)`.
- `pets_name_idx` on `(name)`.
- Unique partial index `pets_microchip_number_unique` on `(microchip_number) WHERE microchip_number IS NOT NULL`.

Derived API fields (never stored):

| API field | Shape | Sensitivity | Rule |
|---|---|---|---|
| `age` | `{ years: number; months: number; days: number } \| null` | `public` | Computed from `birthDate` to UTC today; `null` when `birthDate` is null. Compute with `date-fns` `intervalToDuration({ start: parseISO(birthDate), end: parseISO(todayDateOnly()) })` and take `years ?? 0`, `months ?? 0`, `days ?? 0`; `birthDateIsEstimated` is on the pet. |
| `currentWeight` | `WeightEntry \| null` | `sensitive` | Latest **non-archived** `pet_weight_entries` row for this pet ordered by `measured_on DESC, created_at DESC, id DESC`. There is no stored `current_weight` column; this is the single source of truth. |
| `primaryPhoto` | `{ fileId: uuid; contentUrl: string; thumbnailUrl: string \| null } \| null` | `public` | Active `pet_files` row with `pet_id = pet.id`, `health_record_id IS NULL`, `kind = 'photo'`, `is_primary = true`; otherwise `null`. `contentUrl = /api/v1/pets/{petId}/files/{fileId}/content`, `thumbnailUrl = .../thumbnail` when a thumbnail exists. |
| `counts` | `{ weightEntries; healthRecords; vaccinations; insurancePolicies; emergencyVets; files }` (integers) | `public` | Counts of non-archived rows (all files for `files`). Detail endpoint only. |

Creating a pet accepts no `currentWeight` or `currentPhoto` fields. Set weight through
`POST /api/v1/pets/{petId}/weights`; set the profile photo through the multipart file endpoint
with `kind=photo`, `isPrimary=true`, and no `healthRecordId`.

### 3.3 `pet_weight_entries` — time-series weight log

Table: `pet_weight_entries`.

| DB column | API field | Type | Null | Default | Sensitivity | Validation / notes |
|---|---|---|---|---|---|---|
| `id` | `id` | uuid | no | `gen_random_uuid()` | `public` | Primary key |
| `pet_id` | `petId` | uuid | no | — | `public` | FK → `pets.id` `ON DELETE CASCADE` |
| `measured_on` | `measuredOn` | date | no | — | `sensitive` | `YYYY-MM-DD`; must not be after UTC today |
| `weight_value` | `value` | numeric(9,3) | no | — | `sensitive` | JSON number > 0 and ≤ 999999.999; max 3 decimals. Drizzle returns numeric as a string; the service converts with `Number(row.weightValue)` and serializes as a JSON number. |
| `weight_unit` | `unit` | text (`WeightUnit`) | no | — | `sensitive` | `g`, `kg`, `oz`, `lb` |
| `notes` | `notes` | text | yes | null | `sensitive` | ≤1000 chars; empty → null |
| `created_by` | `createdBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `updated_by` | `updatedBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `created_at` | `createdAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `updated_at` | `updatedAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `archived_at` | `archivedAt` | timestamptz | yes | null | `public` | ISO-8601 UTC |

Index: `pet_weight_entries_pet_date_idx` on `(pet_id, measured_on)`.
Query default order: `measured_on DESC, created_at DESC, id DESC`.

Derived API field `normalizedGrams`: JSON number, sensitivity `sensitive`. Computed as:
`g → value`, `kg → value × 1000`, `oz → value × 28.349523125`, `lb → value × 453.59237`,
rounded to 3 decimal places. It is returned alongside `value`/`unit` for chart comparison and is
never stored.

### 3.4 `pet_health_records` — procedures, documents, photos

Table: `pet_health_records`.

| DB column | API field | Type | Null | Default | Sensitivity | Validation / notes |
|---|---|---|---|---|---|---|
| `id` | `id` | uuid | no | `gen_random_uuid()` | `public` | Primary key |
| `pet_id` | `petId` | uuid | no | — | `public` | FK → `pets.id` `ON DELETE CASCADE` |
| `procedure_type` | `procedureType` | text (`HealthProcedureType`) | no | — | `sensitive` | One of the union values |
| `procedure_name` | `procedureName` | text | yes | null | `sensitive` | Trimmed, ≤120 chars; precise procedure title |
| `performed_on` | `performedOn` | date | no | — | `sensitive` | `YYYY-MM-DD`; must not be after UTC today |
| `vet_name` | `vetName` | text | yes | null | `sensitive` | Trimmed, ≤120 chars |
| `clinic_name` | `clinicName` | text | yes | null | `sensitive` | Trimmed, ≤120 chars |
| `notes` | `notes` | text | yes | null | `sensitive` | ≤5000 chars; empty → null |
| `created_by` | `createdBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `updated_by` | `updatedBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `created_at` | `createdAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `updated_at` | `updatedAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `archived_at` | `archivedAt` | timestamptz | yes | null | `public` | ISO-8601 UTC |

Index: `pet_health_records_pet_date_idx` on `(pet_id, performed_on)`.
Default order: `performed_on DESC, created_at DESC, id DESC`.

Derived field `fileCount` (integer, `public`): count of `pet_files` where
`health_record_id = record.id`. The single-record response includes `files: PetFile[]` (all
sensitive content fields per section 3.8).

Documents and photos attach to a health record through `pet_files.health_record_id`.

### 3.5 `pet_vaccinations` — vaccination log and boosters

Table: `pet_vaccinations`.

| DB column | API field | Type | Null | Default | Sensitivity | Validation / notes |
|---|---|---|---|---|---|---|
| `id` | `id` | uuid | no | `gen_random_uuid()` | `public` | Primary key |
| `pet_id` | `petId` | uuid | no | — | `public` | FK → `pets.id` `ON DELETE CASCADE` |
| `vaccine_name` | `vaccineName` | text | no | — | `sensitive` | Trimmed, 1–120 chars |
| `administered_on` | `administeredOn` | date | yes | null | `sensitive` | `YYYY-MM-DD`; not after UTC today |
| `due_on` | `dueOn` | date | yes | null | `sensitive` | `YYYY-MM-DD` |
| `administered_by` | `administeredBy` | text | yes | null | `sensitive` | Trimmed, ≤120 chars (vet/clinic) |
| `notes` | `notes` | text | yes | null | `sensitive` | ≤2000 chars; empty → null |
| `created_by` | `createdBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `updated_by` | `updatedBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `created_at` | `createdAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `updated_at` | `updatedAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `archived_at` | `archivedAt` | timestamptz | yes | null | `public` | ISO-8601 UTC |

Validation rules:

- At least one of `administeredOn` or `dueOn` must be non-null.
- When both are present, `dueOn >= administeredOn`.
- `administeredOn` must not be after UTC today.

Indexes: `pet_vaccinations_pet_due_idx` on `(pet_id, due_on)`, `pet_vaccinations_due_idx` on
`(due_on)`.

Derived API fields (computed against UTC `today` and the effective alert window):

| API field | Type | Sensitivity | Rule |
|---|---|---|---|
| `status` | `VaccinationStatus` | `sensitive` | If `dueOn` is null → `ok`. If `dueOn < today` → `overdue`. If `dueOn <= today + alertDays` → `due_soon`. Else `ok`. |
| `daysUntilDue` | integer \| null | `sensitive` | Signed day difference `dueOn − today`; `null` when `dueOn` is null. Negative means overdue. |

`alertDays` is `VACCINATION_ALERT_DAYS` (default 30) unless the request supplies
`withinDays` (integer 1–365).

### 3.6 `pet_insurance_policies` — insurance

Table: `pet_insurance_policies`. Multiple policies per pet are allowed; at most one active
policy may be primary.

| DB column | API field | Type | Null | Default | Sensitivity | Validation / notes |
|---|---|---|---|---|---|---|
| `id` | `id` | uuid | no | `gen_random_uuid()` | `public` | Primary key |
| `pet_id` | `petId` | uuid | no | — | `public` | FK → `pets.id` `ON DELETE CASCADE` |
| `provider` | `provider` | text | no | — | `sensitive` | Trimmed, 1–120 chars |
| `policy_number` | `policyNumber` | text | no | — | `sensitive` | Trimmed, 1–100 chars |
| `coverage_notes` | `coverageNotes` | text | yes | null | `sensitive` | ≤5000 chars; empty → null |
| `claim_contact` | `claimContact` | text | yes | null | `sensitive` | Single free-text claim phone/email/portal, ≤200 chars; empty → null |
| `is_primary` | `isPrimary` | boolean | no | `true` | `sensitive` | At most one active primary per pet |
| `created_by` | `createdBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `updated_by` | `updatedBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `created_at` | `createdAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `updated_at` | `updatedAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `archived_at` | `archivedAt` | timestamptz | yes | null | `public` | ISO-8601 UTC |

Indexes: `pet_insurance_policies_pet_idx` on `(pet_id)`; partial unique index
`pet_insurance_policies_one_primary_unique` on `(pet_id) WHERE is_primary AND archived_at IS NULL`.
Service maintains the invariant "whenever at least one active policy exists, exactly one is
primary": on create, if no active policy exists force `is_primary = true`; setting `isPrimary =
true` clears other active primaries in the same transaction; setting `isPrimary = false` on the
primary promotes the oldest other active policy by `created_at ASC, id ASC`, or leaves the flag
`true` when no other active policy exists; if the primary is archived, promote the oldest
remaining active policy (if any).

### 3.7 `pet_emergency_vets` — emergency vet contacts

Table: `pet_emergency_vets`. All content fields are `sitter-safe` and are eligible for the
handoff; `isPrimary` and plumbing fields are `public`.

| DB column | API field | Type | Null | Default | Sensitivity | Validation / notes |
|---|---|---|---|---|---|---|
| `id` | `id` | uuid | no | `gen_random_uuid()` | `public` | Primary key |
| `pet_id` | `petId` | uuid | no | — | `public` | FK → `pets.id` `ON DELETE CASCADE` |
| `clinic_name` | `clinicName` | text | no | — | `sitter-safe` | Trimmed, 1–120 chars |
| `address_line1` | `addressLine1` | text | yes | null | `sitter-safe` | ≤160 chars |
| `address_line2` | `addressLine2` | text | yes | null | `sitter-safe` | ≤160 chars |
| `city` | `city` | text | yes | null | `sitter-safe` | ≤100 chars |
| `region` | `region` | text | yes | null | `sitter-safe` | ≤100 chars |
| `postal_code` | `postalCode` | text | yes | null | `sitter-safe` | ≤32 chars |
| `country` | `country` | text | yes | null | `sitter-safe` | ≤80 chars |
| `phone` | `phone` | text | no | — | `sitter-safe` | Trimmed, 1–40 chars |
| `hours` | `hours` | text | yes | null | `sitter-safe` | Free text, ≤200 chars |
| `directions` | `directions` | text | yes | null | `sitter-safe` | Free text, ≤2000 chars |
| `is_primary` | `isPrimary` | boolean | no | `false` | `public` | At most one active primary per pet |
| `created_by` | `createdBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `updated_by` | `updatedBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `created_at` | `createdAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `updated_at` | `updatedAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `archived_at` | `archivedAt` | timestamptz | yes | null | `public` | ISO-8601 UTC |

Indexes: `pet_emergency_vets_pet_idx` on `(pet_id)`; partial unique index
`pet_emergency_vets_one_primary_unique` on `(pet_id) WHERE is_primary AND archived_at IS NULL`.

Primary invariant: whenever at least one active emergency vet exists, exactly one is primary.
On create, if no active record exists, force `is_primary = true` regardless of input. Setting
`isPrimary = true` clears the flag on all other active records for the pet in the same
transaction. Setting `isPrimary = false` on the primary promotes the oldest other active record by
`created_at ASC, id ASC`, or leaves the flag `true` when no other active record exists. Archiving
the primary promotes the oldest remaining active record by `created_at ASC, id ASC`. The sitter
handoff reads the primary active record; if none exists, `emergencyVet` is `null`.

### 3.8 `pet_files` — profile photos, health documents, uploaded photos

Table: `pet_files`. No `archived_at`; files are hard-deleted (row + stored blobs) because
attachment deletion in Hearth is physical. `ON DELETE CASCADE` removes rows when a pet or health
record is purged; the service must remove the corresponding stored blobs before/after the delete.

| DB column | API field | Type | Null | Default | Sensitivity | Validation / notes |
|---|---|---|---|---|---|---|
| `id` | `id` | uuid | no | `gen_random_uuid()` | `public` | Primary key |
| `pet_id` | `petId` | uuid | no | — | `public` | FK → `pets.id` `ON DELETE CASCADE` |
| `health_record_id` | `healthRecordId` | uuid | yes | null | `public` | FK → `pet_health_records.id` `ON DELETE CASCADE`; when set, must belong to the same pet |
| `kind` | `kind` | text (`PetFileKind`) | no | — | `public` | `photo`, `document`, `medical_record`, `insurance`, `other` |
| `filename` | `filename` | text | no | — | `sensitive` | Sanitized basename ≤180 chars (existing attachment rules) |
| `caption` | `caption` | text | yes | null | `sensitive` | ≤500 chars; empty → null |
| `mime_type` | `mimeType` | text | no | — | `sensitive` | Must be in allowed upload MIME list |
| `size_bytes` | `sizeBytes` | integer | no | — | `public` | Stored byte size after processing (≤ `MAX_UPLOAD_MB`) |
| `storage_key` | *(internal only)* | text | no | — | `sensitive` | Unique; relative key under `UPLOAD_DIR`, never serialized |
| `thumbnail_storage_key` | *(internal only)* | text | yes | null | `sensitive` | Relative key; only for images; never serialized |
| `is_primary` | `isPrimary` | boolean | no | `false` | `public` | Only valid when `healthRecordId IS NULL AND kind = 'photo'` |
| `uploaded_by` | `uploadedBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `created_at` | `createdAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `updated_at` | `updatedAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |

Indexes:

- `pet_files_pet_health_idx` on `(pet_id, health_record_id)`.
- `pet_files_pet_kind_idx` on `(pet_id, kind)`.
- Unique index `pet_files_storage_key_unique` on `(storage_key)`.
- Partial unique index `pet_files_one_primary_profile_photo_unique` on `(pet_id) WHERE is_primary AND health_record_id IS NULL AND kind = 'photo'`.

Validation rules:

- Allowed MIME types are exactly the existing attachment allowlist:
  `image/jpeg`, `image/png`, `image/webp`, `image/gif`, `application/pdf`, `text/plain`,
  `text/csv`, `application/json` (normalize by lowercasing and stripping parameters).
- `kind = 'photo'` requires an image MIME type (`image/jpeg|png|webp|gif`).
- `kind` other than `photo` accepts any allowed non-image or image type, except SVG/HTML are not
  in the allowlist.
- `sizeBytes > 0` and `≤ MAX_UPLOAD_MB × 1024 × 1024`. Oversized or disallowed files → 400
  validation error.
- `isPrimary = true` is only allowed for `kind = 'photo'` with `healthRecordId = null`; otherwise
  400. Setting it clears any other primary profile photo for that pet in the same transaction.
- Images are stripped of EXIF/GPS and re-encoded through the existing `stripExif` pipeline; the
  stored `mimeType` is the processed type. Non-images are stored as-is after validation.
- `storage_key` format: `pets/<petId>/<uuid><ext>` (lowercase safe extension, empty for files
  without one). The key is server-generated; clients cannot choose it.

Derived API fields (never stored):

| API field | Type | Sensitivity | Rule |
|---|---|---|---|
| `contentUrl` | string | `public` | `/api/v1/pets/{petId}/files/{fileId}/content` |
| `thumbnailUrl` | string \| null | `public` | `/api/v1/pets/{petId}/files/{fileId}/thumbnail` when `thumbnailStorageKey` is non-null, else `null` |

The API never returns `storageKey` or `thumbnailStorageKey`.

### 3.9 `pet_handling_instructions` — sitter instructions and contacts

Table: `pet_handling_instructions`. Exactly zero or one **active** row per pet (partial unique).
All content fields are `sitter-safe`.

| DB column | API field | Type | Null | Default | Sensitivity | Validation / notes |
|---|---|---|---|---|---|---|
| `id` | `id` | uuid | no | `gen_random_uuid()` | `public` | Primary key |
| `pet_id` | `petId` | uuid | no | — | `public` | FK → `pets.id` `ON DELETE CASCADE` |
| `care_notes` | `careNotes` | text | yes | null | `sitter-safe` | Free text ≤5000 chars |
| `feeding_instructions` | `feedingInstructions` | text | yes | null | `sitter-safe` | Free text ≤5000 chars |
| `medication_instructions` | `medicationInstructions` | text | yes | null | `sitter-safe` | Free text ≤5000 chars |
| `behavior_warnings` | `behaviorWarnings` | text | yes | null | `sitter-safe` | Free text ≤5000 chars |
| `sitter_contact_rules` | `sitterContactRules` | text | yes | null | `sitter-safe` | Free text ≤5000 chars (when/how to contact owner; escalation rules) |
| `owner_contact_name` | `ownerContactName` | text | yes | null | `sitter-safe` | ≤120 chars |
| `owner_contact_phone` | `ownerContactPhone` | text | yes | null | `sitter-safe` | ≤40 chars |
| `owner_contact_email` | `ownerContactEmail` | text | yes | null | `sitter-safe` | Valid email (trim + lowercase), ≤254 chars; empty → null |
| `backup_contact_name` | `backupContactName` | text | yes | null | `sitter-safe` | ≤120 chars |
| `backup_contact_phone` | `backupContactPhone` | text | yes | null | `sitter-safe` | ≤40 chars |
| `created_by` | `createdBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `updated_by` | `updatedBy` | text | yes | null | `public` | `user.id`, `ON DELETE SET NULL` |
| `created_at` | `createdAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `updated_at` | `updatedAt` | timestamptz | no | `now()` | `public` | ISO-8601 UTC |
| `archived_at` | `archivedAt` | timestamptz | yes | null | `public` | ISO-8601 UTC |

Indexes: partial unique index `pet_handling_instructions_one_active_unique` on `(pet_id) WHERE archived_at IS NULL`.

Empty strings are stored as `null` for every nullable text field. `PUT` is full replacement of all
content fields (omitted or null clears); `GET` returns `{ handlingInstructions: null }` if no active
row exists. `DELETE` archives the active row.

### 3.10 `sitting_instructions`, `sitting_instruction_pets`, `pet_sitting_instruction_overrides` — global sitting instructions and per-pet notes

Global sitting instructions are household-level records with no `property_id` and no owning pet.
Two kinds are stored as separate documents: `house_sitting` and `pet_sitting`. `scope` is either
`all_pets` or `selected_pets`; for `selected_pets`, `sitting_instruction_pets` links the document
to active pets. Every content field is `sitter-safe` and printable.

`pet_sitting_instruction_overrides` holds at most one active (`archived_at IS NULL`) pet-specific
note per pet. It is shown alongside the applicable global documents and never replaces them.

- `sitting_instructions`: `id` uuid PK, `kind` text not null (`house_sitting` |
  `pet_sitting`), `title` text not null ≤120, `content` text not null ≤20000, `scope` text not
  null default `all_pets`, `created_by`/`updated_by` user FK set null, `created_at`/`updated_at`
  timestamptz not null default now(), `archived_at` timestamptz null.
- `sitting_instruction_pets`: composite PK `(instruction_id, pet_id)`, FKs cascade.
- `pet_sitting_instruction_overrides`: `id` uuid PK, `pet_id` uuid not null FK cascade, `content`
  text not null ≤20000, `needs_review` boolean not null default false, `reviewed_at` timestamptz
  null, audit columns, partial unique index `pet_sitting_instruction_overrides_one_active_unique`
  on `(pet_id) WHERE archived_at IS NULL`.

Migration `0009` backfills existing active `pet_handling_instructions` care/feeding/medication/
behavior/contact guide text into `pet_sitting_instruction_overrides` with `needs_review = true`,
preserving the original handling row; blank-only rows create no override. The rollback drops the
three new tables. `needs_review` clears when the household saves or reviews the note.

## 4. Authorization model

Pets are not property-scoped, so property roles do not apply. The contract adds one helper in
`src/server/services/pets/authorization.ts`:

```ts
requirePetAccess(actor: Actor, mode: "read" | "write"): void
```

Rules, in order:

1. `actor === null` → `401 UNAUTHENTICATED` (`requireActor(actor)`).
2. If `actor.token` is present (bearer API key):
   - `actor.token.propertyId !== null` → `403 FORBIDDEN` ("Pets aren't tied to a property; use an
     account-wide token."). Property-scoped tokens cannot read or write pets.
   - For `mode = "read"`: token scopes must include `read` or `write`; otherwise 403.
   - For `mode = "write"`: token scopes must include `write`; otherwise 403.
3. Session actors (no `token`): any authenticated user may read and write pets. Ban enforcement is
   handled by the existing auth layer that produced the session; `Actor` has no banned flag.
4. App admins (`actor.isAdmin`) have implicit read/write and are the only callers allowed to
   `purge=true`.

Additional enforcement:

- All list/detail/export endpoints are authenticated; there are no public routes.
- `GET /api/v1/pets` list returns `PetSummary` only (no `sensitive` fields).
- Detail and child endpoints return all fields to an authorized household actor.
- `GET /api/v1/pets/{petId}/sitter-handoff` and its export/email variants run the allowlist
  filter server-side from the sensitivity registry; they never depend on the caller role.
- File binaries are served only through the authorized `/content` and `/thumbnail` routes; storage
  keys are never exposed.
- `purge=true` on any pet entity is app-admin-only (`403` otherwise). All purges and mutations
  write audit rows with `propertyId: null`.
- Audit `diff` for every pet mutation is strictly `{ fields: string[] }` — the changed API field
  names, no values at all (neither sensitive nor sitter-safe values, and no email recipient
  addresses, filenames, captions, addresses, or notes). Example:
  `diff: { fields: ["provider", "policyNumber"] }`. Non-sensitive audit types extend
  `AuditEntityType` in `src/server/db/schema/audit.ts`.

Every response carries `x-request-id`. Errors use the existing shape:

```json
{ "error": { "code": "validation_error", "message": "Please check the highlighted fields.", "issues": { "name": ["Name is required."] } } }
```

Error codes map to the existing HTTP layer: `unauthorized` (401), `forbidden` (403), `not_found`
(404), `validation_error` (400), `conflict` (409), `rate_limited` (429), `internal` (500). The
existing `ValidationError` envelope includes both `issues` and `details` with the same object;
clients should read `issues`. The optional email endpoint returns `503` with code
`email_not_configured` when SMTP is unavailable: add `"EMAIL_NOT_CONFIGURED"` to `AppErrorCode`,
map it to `"email_not_configured"` in `ERROR_CODES` in `src/server/http/api.ts`, and throw
`new AppError(503, "EMAIL_NOT_CONFIGURED", ...)`; `apiHandler` then emits the standard envelope
with `x-request-id`.

## 5. Storage, migration, and configuration plan

### 5.1 Files to add

| Path | Purpose |
|---|---|
| `src/server/db/schema/pets.ts` | Drizzle tables, indexes, union types (`PetSex`, `WeightUnit`, `HealthProcedureType`, `PetFileKind`) |
| `src/server/db/schema/index.ts` | Re-export `./pets` |
| `src/server/validation/pets.ts` | Zod schemas: create/update pet, weight, health record, vaccination, insurance, emergency vet, handling instructions, file/list query params |
| `src/server/services/pets/` | Service modules: `pets.ts`, `weights.ts`, `healthRecords.ts`, `vaccinations.ts`, `insurance.ts`, `emergencyVets.ts`, `handlingInstructions.ts`, `files.ts`, `authorization.ts`, `sitterHandoff.ts`; all logic here, none in route handlers or pages |
| `src/server/mail.ts` | Minimal SMTP sender using `nodemailer` (`createTransport(config.SMTP_URL)` + `sendMail`); used only by the handoff email action |
| `src/lib/pets/sensitivity.ts` | Shared, dependency-free `PET_FIELD_MANIFEST`, `PET_FIELD_SENSITIVITY` map, and allowlist helpers (server + client safe) |
| `src/lib/pets/sitterHandoff.ts` | Pure `buildSitterHandoff(...)` used by preview, HTML, text, print, and email so all outputs are byte-for-byte identical for the same input |
| `src/lib/pets/age.ts` | Pure age calculation (UTC date-only; `date-fns` `intervalToDuration`) |
| `src/lib/pets/weight.ts` | Pure weight normalization (`normalizedGrams`) and unit constants |
| `src/lib/pets/vaccinations.ts` | Pure `computeVaccinationStatus` / `daysUntilDue` / reminder-window helpers |
| `src/app/api/v1/pets/**` | Route handlers listed in section 6 |
| `drizzle/0001_pet_tracker.sql` + `drizzle/meta/*` | Generated migration; **never hand-edit applied migrations** |
| `tests/unit/pet-sensitivity.test.ts` | Asserts every schema field has exactly one tag and handoff contains only sitter-safe fields |
| `tests/integration/pets-*.test.ts` | CRUD, auth, validation, file access, reminders, purge |

### 5.2 Sensitivity registry in code

`src/lib/pets/sensitivity.ts` must define an explicit manifest (the single source for both
validation and tests) and derive the map:

```ts
export const PET_FIELD_MANIFEST = [
  { key: "pet.id", sensitivity: "public" },
  { key: "pet.name", sensitivity: "sitter-safe" },
  // ... exactly one entry per field listed in section 3 and in the derived table below
] as const satisfies ReadonlyArray<{ key: string; sensitivity: Sensitivity }>;

export type PetFieldKey = (typeof PET_FIELD_MANIFEST)[number]["key"];

export const PET_FIELD_SENSITIVITY: Readonly<Record<PetFieldKey, Sensitivity>> = Object.freeze(
  Object.fromEntries(PET_FIELD_MANIFEST.map(({ key, sensitivity }) => [key, sensitivity])),
);

export const SITTER_SAFE_FIELDS = Object.freeze(
  PET_FIELD_MANIFEST.filter(({ sensitivity }) => sensitivity === "sitter-safe").map(({ key }) => key),
);
```

Exact key prefixes (API lowerCamelCase prefix ← DB table):

| Prefix | Table |
|---|---|
| `pet` | `pets` |
| `weight` | `pet_weight_entries` |
| `healthRecord` | `pet_health_records` |
| `vaccination` | `pet_vaccinations` |
| `insurancePolicy` | `pet_insurance_policies` |
| `emergencyVet` | `pet_emergency_vets` |
| `handlingInstructions` | `pet_handling_instructions` |
| `petFile` | `pet_files` |

Registry rules:

- Every persisted column in section 3 gets one manifest entry `<prefix>.<apiField>`, including
  `petFile.storageKey` and `petFile.thumbnailStorageKey` (both `sensitive`, internal-only).
  `createdBy`, `updatedBy`, `uploadedBy`, `createdAt`, `updatedAt`, `archivedAt` are included with
  their listed `public` tags.
- Derived API fields are included as their top-level field keys: `pet.age` (`public`),
  `pet.currentWeight` (`sensitive`), `pet.primaryPhoto` (`public`), `pet.counts` (`public`),
  `weight.normalizedGrams` (`sensitive`), `vaccination.status` (`sensitive`),
  `vaccination.daysUntilDue` (`sensitive`), `healthRecord.fileCount` (`public`),
  `petFile.contentUrl` (`public`), `petFile.thumbnailUrl` (`public`).
- Handoff-only server metadata: `handoff.generatedAt` (`sitter-safe`). Every value copied from a
  DB field into `SitterHandoff` is identified by its source manifest key in section 6.7; no new
  handoff alias keys are added to the manifest.
- Nested object members not individually listed inherit the tag of their top-level field
  (`pet.primaryPhoto.fileId`, `pet.counts.*`, etc.). Response envelope keys (`total`, `page`,
  `limit`, `ok`, `error`, `files` sibling) are protocol metadata, not domain fields, and are not
  in the registry.
- The manifest must contain no duplicate keys, every key must map to exactly one `Sensitivity`,
  and a unit test must assert that the set of Drizzle columns plus the derived keys above equals
  the manifest keys excluding `handoff.generatedAt` (which must be present and `sitter-safe`). The
  handoff builder may only read manifest entries tagged `sitter-safe` (plus `handoff.generatedAt`);
  `public` and `sensitive` keys must not appear in its output.

### 5.3 Migration

1. Add `src/server/db/schema/pets.ts` and export it from `src/server/db/schema/index.ts`.
2. Run `npm run db:generate` with Drizzle configured against the existing schema. It produces
   `drizzle/0001_pet_tracker.sql` (name may vary) and updates `drizzle/meta/_journal.json` and the
   snapshot. Commit all generated files together.
3. Create tables in dependency order: `pets` → `pet_weight_entries`, `pet_health_records`,
   `pet_vaccinations`, `pet_insurance_policies`, `pet_emergency_vets`,
   `pet_handling_instructions` → `pet_files` (depends on `pets` and `pet_health_records`).
4. Verify `npm run db:migrate` against an empty database and against the current `hearth_test`
   database. No backfill is needed because all eight tables are new.
5. Rollback (only by a new migration): drop in reverse order — `pet_files`,
   `pet_handling_instructions`, `pet_emergency_vets`, `pet_insurance_policies`,
   `pet_vaccinations`, `pet_health_records`, `pet_weight_entries`, `pets` — then remove any
   `UPLOAD_DIR/pets/` blobs separately. Never edit the applied migration.

The existing `attachments` table is unchanged; pet files intentionally live in `pet_files` so they
can exist without a `property_id`. Do not add nullable `property_id` to `attachments` or widen its
`EntityType` for this feature.

### 5.4 Storage

- Reuse `src/server/storage/files.ts` (`putStoredFile`, `openStoredFileStream`, `removeStoredFile`)
  and `src/server/storage/images.ts` (`stripExif`).
- Extract the existing upload helpers from `src/server/services/inventory/attachments.ts` into
  `src/server/storage/upload.ts` exporting `ALLOWED_UPLOAD_MIME_TYPES`, `IMAGE_MIME_TYPES`,
  `MAX_FILENAME_LENGTH`, `MAX_CAPTION_LENGTH`, `normalizeMimeType`, `validateUpload`,
  `normalizeFilename`, and `normalizeCaption`. Have `attachments.ts` import and re-export those
  symbols so existing callers keep working; pets code imports them from
  `src/server/storage/upload.ts`. Do not duplicate the allowlist, filename, or caption rules.
- Add `newScopedStorageKey(scope: string, ownerId: string, suffix?: string)` to
  `src/server/storage/files.ts`. It sanitizes scope to `[A-Za-z0-9_-]+`, requires a UUID owner id,
  and returns `<scope>/<ownerId>/<randomUUID><safeSuffix>`. Pets code calls
  `newScopedStorageKey("pets", petId, extension)`. Keep existing `newStorageKey(propertyId,
  suffix)` behavior unchanged for property attachments.
- Upload pipeline for `kind = photo` / image MIME: validate size/type → `stripExif(buffer)` →
  store processed buffer + thumbnail, using the processed MIME type. For non-images: store the
  original bytes after validation. If processed image size exceeds `MAX_UPLOAD_MB`, reject with
  400 validation error.
- Storage key is never user-controlled. Resolve through `resolveStoragePath`; path traversal and
  absolute/`..` segments are rejected by existing helpers.
- When archiving a pet/health record, blobs are retained (soft delete). On admin purge of a pet or
  health record, collect storage keys for affected `pet_files` rows before deleting rows, delete
  rows in the transaction, then remove blobs with `removeStoredFile` (missing files are already
  treated as gone). Log failures without exposing keys or PII.
- Backups continue to cover the Postgres volume plus `UPLOAD_DIR`; no new backup mechanism is
  introduced. `pet_files` metadata is exported with the database, blobs with the upload volume.

### 5.5 Configuration

Add one environment key:

- `VACCINATION_ALERT_DAYS` — non-negative integer, default `30`. Window for `due_soon` vaccination
  reminders and the default `withinDays` value. Expose in `/admin/system` via
  `src/server/services/system.ts` as `alertWindows.vaccinationAlertDays` (add the nested field to
  `SystemStatus.alertWindows`).

The key must be added to every env surface (`tests/unit/env-example.test.ts` enforces only
`.env.example`; the other surfaces are maintained manually and checked by chart tests/types):

- `src/server/config.ts` (`envSchema`)
- `.env.example` (`VACCINATION_ALERT_DAYS=30`)
- `docker-compose.yml` (`VACCINATION_ALERT_DAYS: ${VACCINATION_ALERT_DAYS:-30}`)
- `charts/hearth/values.yaml` (`config:` block, `"30"`)
- `charts/hearth/values-prod.yaml` (`config:` block, `"30"`)
- `charts/hearth/README.md` values table row
- `charts/hearth/tests/__snapshot__/render_test.yaml.snap` (regenerate/update snapshots so chart
  render tests include `VACCINATION_ALERT_DAYS: "30"`; run the chart test command if `helm` +
  `unittest` plugin are available, otherwise update all snapshot occurrences to match values)
- `docs/self-hosting.md` environment table and `docs/mcp-server.md` alert-window table; add the
  key to `docs/mcp-server-spec.md` if its config list is updated
- `tests/unit/mcp-handlers.test.ts` fixture (`SystemStatus.alertWindows.vaccinationAlertDays: 30`)
  so typechecking the mock stays complete

No other config keys are needed. `SMTP_URL`/`MAIL_FROM` are existing keys used by the email action.

### 5.6 Demo / static build note

`DEMO_MODE` and the static build do not require Postgres. Downstream Pets UI work may add a demo
fixture module under `src/server/demo/` with the same API shape; it must not weaken the production
authorization or sensitivity rules. This design card adds no demo rows.

## 6. REST API contract

Base path: `/api/v1/pets` (same origin, cookie session or `Authorization: Bearer <token>`).

Response convention follows existing Hearth routes: JSON objects with entity-named keys
(`{ pet }`, `{ weight }`, `{ pets, total, page, limit }`, `{ ok: true }`), not a `{ data }` wrapper.
Timestamps serialize as ISO-8601 UTC strings. `Date` columns serialize as `YYYY-MM-DD`.

List endpoints use `page` (integer ≥1, default 1) and `limit` (integer 1–200, default 50 for
lists, 100 for weight history), return `{ <items>, total, page, limit }`, and exclude archived
rows by default. Mutating endpoints require `Content-Type: application/json` unless multipart
upload is specified. `read` token scope allows all GETs; `write` scope is required for POST, PUT,
PATCH, DELETE, upload, and email. For `PATCH`, omitted fields are unchanged and explicit `null`
clears nullable fields. `PUT` (handling instructions only) is full replacement: omitted fields
become `null`. Writes to an archived pet or any archived child record return `409 CONFLICT`
(`{ "error": { "code": "conflict", "message": "This pet is archived. It's read-only." } }`),
except `DELETE ...?purge=true` which app admins may use. Deleting an already archived record is
idempotent (`{ ok: true }`).

### 6.1 Pets

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `/api/v1/pets` | read | Query: `q` (≤200; case-insensitive match on name, breed, species, microchip number), `species` (exact, case-insensitive), `includeArchived` (`true`/`false`, default false), `page`, `limit`, `sort` (`name` default, `createdAt`, `updatedAt`; `-` prefix for descending, e.g. `-createdAt`) | `200 { pets: PetSummary[], total, page, limit }` |
| `POST` | `/api/v1/pets` | write | Body: `name` (required), `species` (required), `breed?`, `sex?` (default `unknown`), `birthDate?`, `birthDateIsEstimated?` (default false), `microchipNumber?`, `colorMarkings?` | `201 { pet: Pet }` |
| `GET` | `/api/v1/pets/{petId}` | read | — | `200 { pet: Pet }`; 404 if missing |
| `PATCH` | `/api/v1/pets/{petId}` | write | Any subset of create fields; at least one field required | `200 { pet: Pet }` |
| `DELETE` | `/api/v1/pets/{petId}` | write / admin for purge | Query: `purge=true` (admin only) | `200 { ok: true }` (default archives; purge deletes rows + blobs) |
| `GET` | `/api/v1/pets/reminders` | read | Query: `withinDays` (1–365, default `VACCINATION_ALERT_DAYS`) | `200 { reminders: VaccinationReminder[] }` |

`PetSummary` (all fields `public` except name/species/breed as tagged; no sensitive fields):

Archive/read semantics shared by all sections:

- `GET /pets/{petId}` returns `200 { pet }` even when the pet is archived (`archivedAt` non-null).
  Lists exclude archived pets unless `includeArchived=true`.
- Archiving a pet does **not** automatically archive its child rows. Child `GET`/list endpoints
  behave normally with their own `archivedAt`; child lists default to active rows and accept
  `includeArchived=true`.
- Every child route scopes its lookup by **both** URL `petId` and child id (and by `petId` for
  list/upload). A child belonging to another pet, or a missing pet, returns `404 NOT_FOUND`.
- Writes to an archived pet or an archived child return `409 CONFLICT` (see section 6 header).
- Any `PATCH` with no recognized fields returns `400 validation_error` with message
  "Nothing to update." across all entities.
- `GET .../sitter-handoff` and its export/email variants return `404` when the pet is archived.

```ts
{
  id: string;
  name: string;
  species: string;
  breed: string | null;
  sex: PetSex;
  birthDate: string | null;
  birthDateIsEstimated: boolean;
  age: { years: number; months: number; days: number } | null;
  primaryPhoto: { fileId: string; contentUrl: string; thumbnailUrl: string | null } | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}
```

`Pet` (detail) = every column in section 3.2 plus `age`, `currentWeight`, `primaryPhoto`, and
`counts`:

```ts
{
  id: string; name: string; species: string; breed: string | null; sex: PetSex;
  birthDate: string | null; birthDateIsEstimated: boolean;
  microchipNumber: string | null; colorMarkings: string | null;
  createdBy: string | null; updatedBy: string | null;
  createdAt: string; updatedAt: string; archivedAt: string | null;
  age: { years: number; months: number; days: number } | null;
  currentWeight: WeightEntry | null;
  primaryPhoto: { fileId: string; contentUrl: string; thumbnailUrl: string | null } | null;
  counts: {
    weightEntries: number; healthRecords: number; vaccinations: number;
    insurancePolicies: number; emergencyVets: number; files: number;
  };
}
```

`VaccinationReminder` (all `sensitive` content):

```ts
{
  petId: string;
  petName: string;
  vaccinationId: string;
  vaccineName: string;
  dueOn: string;
  daysUntilDue: number;
  status: "overdue" | "due_soon";
}
```

`GET /api/v1/pets` summary never contains `microchipNumber`, current weight, health data,
vaccinations, insurance, emergency vets, or handling instructions. `q` matching on
`microchip_number` is allowed but the response still omits it. Reminders exclude archived pets and
archived vaccinations, and include all overdue rows plus rows with `dueOn <= today + withinDays`.
Sort: `dueOn ASC, petName ASC, vaccinationId ASC`.

### 6.2 Weight log

Base: `/api/v1/pets/{petId}/weights`.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `.../weights` | read | Query: `from?`, `to?` (`YYYY-MM-DD`), `order?` (`asc`/`desc`, default `desc`), `page`, `limit` | `200 { weights: WeightEntry[], total, page, limit, currentWeight: WeightEntry \| null }` |
| `POST` | `.../weights` | write | Body: `measuredOn` (required), `value` (required, number >0 ≤999999.999, ≤3 decimals), `unit` (required), `notes?` | `201 { weight: WeightEntry }` |
| `GET` | `.../weights/{weightId}` | read | — | `200 { weight: WeightEntry }` |
| `PATCH` | `.../weights/{weightId}` | write | Any subset of `measuredOn`, `value`, `unit`, `notes` | `200 { weight: WeightEntry }` |
| `DELETE` | `.../weights/{weightId}` | write / admin for purge | Query: `purge=true` | `200 { ok: true }` |

`WeightEntry`:

```ts
{
  id: string; petId: string; measuredOn: string; value: number; unit: WeightUnit;
  notes: string | null; normalizedGrams: number;
  createdBy: string | null; updatedBy: string | null;
  createdAt: string; updatedAt: string; archivedAt: string | null;
}
```

Default order: `measuredOn DESC, created_at DESC, id DESC`; `order=asc` flips to
`measured_on ASC, created_at ASC, id ASC`. `currentWeight` always uses the default descending
order and includes only non-archived rows. Range filters are inclusive. Adding/patching/deleting a
weight entry immediately changes the derived `currentWeight` on `GET /api/v1/pets/{petId}`.
`PATCH` with no fields → 400. Weight entries cannot change `petId`; `petId` is from the URL.

### 6.3 Health records

Base: `/api/v1/pets/{petId}/health-records`.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `.../health-records` | read | Query: `from?`, `to?` (`performedOn` inclusive), `procedureType?`, `includeArchived?`, `page`, `limit` | `200 { healthRecords: HealthRecord[], total, page, limit }` |
| `POST` | `.../health-records` | write | Body: `procedureType` (required), `procedureName?`, `performedOn` (required), `vetName?`, `clinicName?`, `notes?` | `201 { healthRecord: HealthRecord }` |
| `GET` | `.../health-records/{recordId}` | read | — | `200 { healthRecord: HealthRecord, files: PetFile[] }` |
| `PATCH` | `.../health-records/{recordId}` | write | Any subset of create fields | `200 { healthRecord: HealthRecord }` |
| `DELETE` | `.../health-records/{recordId}` | write / admin for purge | Query: `purge=true` | `200 { ok: true }` |

`HealthRecord` (always includes `fileCount`; no `files` key) fields: `id, petId, procedureType,
procedureName, performedOn, vetName, clinicName, notes, createdBy, updatedBy, createdAt,
updatedAt, archivedAt, fileCount`. The single-record response adds `files: PetFile[]` as a
sibling of `healthRecord`; the list response returns `HealthRecord` objects without `files`.
Files attached to the record are listed via `files` on detail and the files endpoints; uploads
use `POST /api/v1/pets/{petId}/files` with `healthRecordId={recordId}`. Purging a health record
cascades its `pet_files` rows and removes their blobs. `POST .../files` is the only way to attach
a health document/photo; there is no nested multipart endpoint.

### 6.4 Vaccinations

Base: `/api/v1/pets/{petId}/vaccinations`.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `.../vaccinations` | read | Query: `status?` (`all` default, `upcoming` = `due_soon`, `overdue`), `withinDays?` (1–365, default config), `includeArchived?`, `page`, `limit` | `200 { vaccinations: Vaccination[], total, page, limit }` |
| `POST` | `.../vaccinations` | write | Body: `vaccineName` (required), `administeredOn?`, `dueOn?`, `administeredBy?`, `notes?`; require at least one date | `201 { vaccination: Vaccination }` |
| `GET` | `.../vaccinations/{vaccinationId}` | read | — | `200 { vaccination: Vaccination }` |
| `PATCH` | `.../vaccinations/{vaccinationId}` | write | Any subset of create fields; result must still have at least one date | `200 { vaccination: Vaccination }` |
| `DELETE` | `.../vaccinations/{vaccinationId}` | write / admin for purge | Query: `purge=true` | `200 { ok: true }` |

`Vaccination`:

```ts
{
  id: string; petId: string; vaccineName: string;
  administeredOn: string | null; dueOn: string | null;
  administeredBy: string | null; notes: string | null;
  createdBy: string | null; updatedBy: string | null;
  createdAt: string; updatedAt: string; archivedAt: string | null;
  status: VaccinationStatus; daysUntilDue: number | null;
}
```

Default list order: `dueOn ASC NULLS LAST, administeredOn DESC NULLS LAST, createdAt DESC, id
DESC`. `status`/`daysUntilDue` are computed on every response using UTC today and `withinDays` (or
config). A PATCH that removes the last remaining date is 400.

### 6.5 Insurance

Base: `/api/v1/pets/{petId}/insurance`.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `.../insurance` | read | Query: `includeArchived?`, `page`, `limit` | `200 { insurancePolicies: InsurancePolicy[], total, page, limit }` |
| `POST` | `.../insurance` | write | Body: `provider` (required), `policyNumber` (required), `coverageNotes?`, `claimContact?`, `isPrimary?` (default true) | `201 { insurancePolicy: InsurancePolicy }` |
| `GET` | `.../insurance/{policyId}` | read | — | `200 { insurancePolicy: InsurancePolicy }` |
| `PATCH` | `.../insurance/{policyId}` | write | Any subset of create fields | `200 { insurancePolicy: InsurancePolicy }` |
| `DELETE` | `.../insurance/{policyId}` | write / admin for purge | Query: `purge=true` | `200 { ok: true }` |

`InsurancePolicy`: `id, petId, provider, policyNumber, coverageNotes, claimContact, isPrimary,
createdBy, updatedBy, createdAt, updatedAt, archivedAt`. Default order: `isPrimary DESC,
createdAt DESC, id DESC`. `isPrimary` invariant is enforced in the service transaction (section
3.6); deleting the primary promotes the oldest remaining active policy (if any).

### 6.6 Emergency vets

Base: `/api/v1/pets/{petId}/emergency-vets`.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `.../emergency-vets` | read | Query: `includeArchived?`, `page`, `limit` | `200 { emergencyVets: EmergencyVet[], total, page, limit }` |
| `POST` | `.../emergency-vets` | write | Body: `clinicName` (required), `phone` (required), `addressLine1?`, `addressLine2?`, `city?`, `region?`, `postalCode?`, `country?`, `hours?`, `directions?`, `isPrimary?` | `201 { emergencyVet: EmergencyVet }` |
| `GET` | `.../emergency-vets/{vetId}` | read | — | `200 { emergencyVet: EmergencyVet }` |
| `PATCH` | `.../emergency-vets/{vetId}` | write | Any subset of create fields | `200 { emergencyVet: EmergencyVet }` |
| `DELETE` | `.../emergency-vets/{vetId}` | write / admin for purge | Query: `purge=true` | `200 { ok: true }` |

`EmergencyVet`: `id, petId, clinicName, addressLine1, addressLine2, city, region, postalCode,
country, phone, hours, directions, isPrimary, createdBy, updatedBy, createdAt, updatedAt,
archivedAt`. Default order: `isPrimary DESC, clinicName ASC, createdAt ASC, id ASC`. Primary
invariant per section 3.7. Fields are all `sitter-safe` and are the source for the handoff
`emergencyVet` object.

### 6.7 Handling instructions and redacted sitter handoff

Base: `/api/v1/pets/{petId}/handling-instructions`.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `.../handling-instructions` | read | — | `200 { handlingInstructions: HandlingInstructions \| null }` |
| `PUT` | `.../handling-instructions` | write | Body: all content fields optional/nullable (`careNotes`, `feedingInstructions`, `medicationInstructions`, `behaviorWarnings`, `sitterContactRules`, `ownerContactName`, `ownerContactPhone`, `ownerContactEmail`, `backupContactName`, `backupContactPhone`); omitted = null; full replacement | `200 { handlingInstructions: HandlingInstructions }` (creates or replaces; always 200) |
| `DELETE` | `.../handling-instructions` | write / admin for purge | Query: `purge=true` (admin only; default archives active row) | `200 { ok: true }` |

`HandlingInstructions`: `id, petId, careNotes, feedingInstructions, medicationInstructions,
behaviorWarnings, sitterContactRules, ownerContactName, ownerContactPhone, ownerContactEmail,
backupContactName, backupContactPhone, createdBy, updatedBy, createdAt, updatedAt, archivedAt`.
No sensitive fields exist in this entity.

Sitter handoff endpoints (owned by card `t_42a84e0f`, contract fixed here):

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `/api/v1/pets/{petId}/sitter-handoff` | read | — | `200 { handoff: SitterHandoff }` (JSON preview; allowlist fields only) |
| `GET` | `/api/v1/pets/{petId}/sitter-handoff/export` | read | Query: `format=html` (default) or `format=txt`; any other value → `400 validation_error` with `issues: { format: ["Choose html or txt."] }` | `200` file response; HTML `text/html; charset=utf-8` with `Content-Disposition: inline; filename="<petSlug>-sitter-handoff-<YYYY-MM-DD>.html"`; text `text/plain; charset=utf-8` with `Content-Disposition: attachment; filename="<petSlug>-sitter-handoff-<YYYY-MM-DD>.txt"`; both `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` |
| `POST` | `/api/v1/pets/{petId}/sitter-handoff/email` | write | Body: `to` (valid email, required), `subject?` (≤150, default `Pet care instructions for <petName>`), `message?` (≤2000) | `200 { ok: true, to }`; `400` invalid email; `503 { error: { code: "email_not_configured", message: "Email isn't set up yet. Download or print the handoff instead." } }` when `SMTP_URL` or `MAIL_FROM` is missing |

`<petSlug>` is a deterministic ASCII filename token derived only for the header:
`pet.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g,
"").slice(0, 60) || "pet"`. It is not stored and is never used as an identifier. All header values
are sanitized: strip `\r`/`\n` from names and user-supplied `subject` before setting
`Content-Disposition`, mail subject, or message headers. `subject` defaults to
`Pet care instructions for <pet.name with CR/LF collapsed to spaces>` and is capped at 150
characters. Email body uses the same `buildSitterHandoff` HTML/text; `message` is included as a
plain-text preamble only.

`SitterHandoff` JSON shape (every key below is `sitter-safe`; **no other keys** may appear):

```ts
interface SitterHandoff {
  pet: {
    name: string;
    species: string;
    breed: string | null;
  };
  care: {
    careNotes: string | null;
    feedingInstructions: string | null;
    medicationInstructions: string | null;
    behaviorWarnings: string | null;
    sitterContactRules: string | null;
  };
  ownerContact: {
    name: string | null;
    phone: string | null;
    email: string | null;
    backupName: string | null;
    backupPhone: string | null;
  };
  emergencyVet: {
    clinicName: string;
    addressLine1: string | null;
    addressLine2: string | null;
    city: string | null;
    region: string | null;
    postalCode: string | null;
    country: string | null;
    phone: string;
    hours: string | null;
    directions: string | null;
  } | null;
  generatedAt: string; // ISO-8601 UTC, generated server-side
}
```

Exact mapping from database/API fields to handoff fields:

| Handoff field | Source | Sensitivity |
|---|---|---|
| `pet.name` | `pets.name` | `sitter-safe` |
| `pet.species` | `pets.species` | `sitter-safe` |
| `pet.breed` | `pets.breed` | `sitter-safe` |
| `care.careNotes` | `pet_handling_instructions.care_notes` | `sitter-safe` |
| `care.feedingInstructions` | `pet_handling_instructions.feeding_instructions` | `sitter-safe` |
| `care.medicationInstructions` | `pet_handling_instructions.medication_instructions` | `sitter-safe` |
| `care.behaviorWarnings` | `pet_handling_instructions.behavior_warnings` | `sitter-safe` |
| `care.sitterContactRules` | `pet_handling_instructions.sitter_contact_rules` | `sitter-safe` |
| `ownerContact.name` | `pet_handling_instructions.owner_contact_name` | `sitter-safe` |
| `ownerContact.phone` | `pet_handling_instructions.owner_contact_phone` | `sitter-safe` |
| `ownerContact.email` | `pet_handling_instructions.owner_contact_email` | `sitter-safe` |
| `ownerContact.backupName` | `pet_handling_instructions.backup_contact_name` | `sitter-safe` |
| `ownerContact.backupPhone` | `pet_handling_instructions.backup_contact_phone` | `sitter-safe` |
| `emergencyVet.clinicName` | primary active `pet_emergency_vets.clinic_name` | `sitter-safe` |
| `emergencyVet.addressLine1..country` | primary active `pet_emergency_vets.address_*` / `city` / `region` / `postal_code` / `country` | `sitter-safe` |
| `emergencyVet.phone` | primary active `pet_emergency_vets.phone` | `sitter-safe` |
| `emergencyVet.hours` | primary active `pet_emergency_vets.hours` | `sitter-safe` |
| `emergencyVet.directions` | primary active `pet_emergency_vets.directions` | `sitter-safe` |
| `generatedAt` | server clock at build time | `sitter-safe` (registry key `handoff.generatedAt`) |

Explicitly **excluded** (non-exhaustive, but enforced by allowlist): `id` values, user IDs,
microchip number, birth date/sex/color, weight entries/current weight, all health records and
their notes/vet/clinic, all vaccinations and due dates, all insurance fields, all file metadata and
binaries, emergency vet `isPrimary` flag, `createdAt`/`updatedAt`/`archivedAt`, audit data, and
any field not listed in the mapping table.

Handoff rendering rules:

- One pure function `buildSitterHandoff(inputs)` in `src/lib/pets/sitterHandoff.ts` takes only
  allowlisted values and returns the JSON object; HTML and text renderers and the email body all
  call it. Preview, export, print, and email therefore always use identical data.
- JSON includes every key in the shape above (null when unset). HTML and text render labeled
  sections; null/empty values render as "Not provided" so a sitter knows the gap is real, not an
  omission. HTML uses a print-friendly A4 stylesheet with `@media print` (no navigation, no app
  chrome, no scripts, no external resources, `noindex`).
- Archive rows never contribute: archived handling instructions are treated as null; archived
  emergency vets are ignored.
- If the pet is archived, the handoff endpoints return `404` (treat archived as unavailable).
- Email sends the same HTML content via `src/server/mail.ts`, using `nodemailer`:
  `createTransport(config.SMTP_URL).sendMail({ from: config.MAIL_FROM, to, subject, html, text })`
  where `html`/`text` come from the shared handoff renderer. Add `nodemailer` to `dependencies`
  (types are bundled in current nodemailer; add `@types/nodemailer` only if `tsc` requires it).
  It must not log sensitive values and must not attach files. If `SMTP_URL`/`MAIL_FROM` are
  missing, return 503 `email_not_configured`. A test must mock `src/server/mail.ts` and assert the
  sent payload contains no sensitive fields.

### 6.7.1 Global sitting instructions and per-pet notes

Base: `/api/v1/sitting-instructions` (household-scoped, no pet required).

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `/api/v1/sitting-instructions` | read | Query: `kind?` (`house_sitting` \| `pet_sitting`), `scope?`, `petId?`, `includeArchived?`, `page`, `limit` | `200 { sittingInstructions: SittingInstruction[], total, page, limit }` |
| `POST` | `/api/v1/sitting-instructions` | write | Body: `kind`, `title` (≤120), `content` (≤20000), `scope?` default `all_pets`, `petIds?` required when `scope=selected_pets` | `201 { sittingInstruction }` |
| `GET` | `/api/v1/sitting-instructions/{instructionId}` | read | — | `200 { sittingInstruction }` |
| `GET` | `/api/v1/sitting-instructions/export` | read | — | `200 application/pdf` (`Content-Disposition: attachment; filename="sitting-instructions-YYYY-MM-DD.pdf"`); `404` when there are no active instructions |
| `PATCH` | `/api/v1/sitting-instructions/{instructionId}` | write | Any subset of create fields (including `petIds`, `scope`) | `200 { sittingInstruction }` |
| `DELETE` | `/api/v1/sitting-instructions/{instructionId}` | write / admin for purge | Query: `purge=true` | `200 { ok: true }` |

`SittingInstruction`: `id, kind, title, content, scope, petIds, createdBy, updatedBy, createdAt,
updatedAt, archivedAt`. `petIds` is `[]` for `all_pets`.

PDF export (`exportSittingInstructionsPdf` → `src/lib/sitting-instructions-pdf.ts`) renders the
active house-sitting and pet-sitting documents as a print-safe A4 handoff sheet. The header page
carries the document title, generation date, the pets the included instructions apply to (all
active pets when any document covers all pets, otherwise the active selected pets), and owner/
backup contact details plus emergency vets from those pets' handling instructions and vet records
when present. Each instruction kind starts on its own page, paragraphs stay together across page
breaks, and the output excludes navigation, edit controls, ids, and audit metadata. Exports are
audited as `sitting_instruction.export` (`entityId: "household"`). The static demo serves the same
document through a browser-safe minimal PDF writer (`src/lib/simple-pdf.ts`).

Per-pet notes and applicable global documents:

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `/api/v1/pets/{petId}/sitting-instructions` | read | Query: `kind?` | `200 { sittingInstructions: SittingInstruction[], override: PetSittingInstructionOverride \| null }` (active global docs applicable to this pet plus active note) |
| `GET` | `/api/v1/pets/{petId}/sitting-instruction-override` | read | — | `200 { override: PetSittingInstructionOverride \| null }` |
| `PUT` | `/api/v1/pets/{petId}/sitting-instruction-override` | write | Body: `content` (required ≤20000) | `200 { override }`; creates or replaces, sets `needsReview = false`, sets `reviewedAt` |
| `DELETE` | `/api/v1/pets/{petId}/sitting-instruction-override` | write / admin for purge | Query: `purge=true` | `200 { ok: true }` |

`PetSittingInstructionOverride`: `id, petId, content, needsReview, reviewedAt, createdBy,
updatedBy, createdAt, updatedAt, archivedAt`. Archived pets return `404` on handoff; override
writes to archived pets return `409`. Existing `pet_handling_instructions` endpoints remain
unchanged.

### 6.8 Files

Base: `/api/v1/pets/{petId}/files`.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `.../files` | read | Query: `healthRecordId?` (UUID; filters to one record), `kind?`, `page`, `limit` | `200 { files: PetFile[], total, page, limit }` |
| `POST` | `.../files` | write | `multipart/form-data`: `file` (required), `kind` (required), `healthRecordId?`, `caption?`, `isPrimary?` (`true`/`false`) | `201 { file: PetFile }` |
| `GET` | `.../files/{fileId}` | read | — | `200 { file: PetFile }` |
| `GET` | `.../files/{fileId}/content` | read | — | `200` binary stream with `Content-Type`, `Content-Length`, `Content-Disposition` (`inline` for images/PDF/text/JSON, `attachment` otherwise), `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin` |
| `GET` | `.../files/{fileId}/thumbnail` | read | — | `200` JPEG thumbnail (image files with a thumbnail only; otherwise 404); same headers as `/content` plus `Content-Type: image/jpeg`, `Content-Disposition: inline`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin` |
| `PATCH` | `.../files/{fileId}` | write | JSON: `caption?` (string or null), `isPrimary?` (boolean) | `200 { file: PetFile }` |
| `DELETE` | `.../files/{fileId}` | write | — | `200 { ok: true }` (hard delete row + blobs) |

`PetFile` response shape (storage keys omitted):

```ts
{
  id: string; petId: string; healthRecordId: string | null;
  kind: PetFileKind; filename: string; caption: string | null;
  mimeType: string; sizeBytes: number; isPrimary: boolean;
  uploadedBy: string | null; createdAt: string; updatedAt: string;
  contentUrl: string; thumbnailUrl: string | null;
}
```

Rules:

- Upload validation: `kind` required and in enum; `file` required; MIME allowlist and
  `MAX_UPLOAD_MB` enforced by the existing `validateUpload`; empty files rejected. `kind=photo`
  requires an image MIME.
- `healthRecordId`, when supplied, must exist, be non-archived, and belong to the pet in the URL;
  otherwise 404/400 as appropriate (do not leak existence of another pet's record).
- `isPrimary=true` only with `kind=photo` and no `healthRecordId`; otherwise 400. Service clears
  other primary profile photos for the pet in one transaction.
- `PATCH` only changes caption/isPrimary. Setting `isPrimary=true` on a non-primary-eligible file
  is 400. Setting `isPrimary=false` clears the flag (pet `primaryPhoto` becomes null; no automatic
  promotion).
- List default order: `isPrimary DESC, createdAt DESC, id DESC`. `GET /files` with
  `healthRecordId` returns only files attached to that record. `GET /files` without filters
  returns all pet-level and health-record files for the pet (needed for detail galleries). File
  metadata includes `sensitive` filename/caption; the list endpoint is authenticated household
  only.
- `DELETE` of a file that was primary leaves no primary photo. Deleting a health record (archive)
  leaves files; purging the record deletes its files and blobs.
- Public URLs require auth on every request: `/content` and `/thumbnail` call `getActor` +
  `requirePetAccess("read")`, resolve the file by `(petId, fileId)`, and stream through
  `openStoredFileStream`. They never serve `UPLOAD_DIR` directly.

## 7. Cross-feature integration requirements

- **Audit:** add `pet`, `pet_weight_entry`, `pet_health_record`, `pet_vaccination`,
  `pet_insurance_policy`, `pet_emergency_vet`, `pet_handling_instructions`, `pet_file` to
  `AuditEntityType`, and add `EMAIL_NOT_CONFIGURED` to `AppErrorCode`/`ERROR_CODES`. Every
  create/update/archive/purge/upload/delete/email writes an audit row with `propertyId: null`,
  `actorId`, `entityType`, `entityId`, action (`pet.create`, `pet.update`, `pet.archive`,
  `pet.purge`, `pet_weight.create`, etc.), and `diff: { fields: string[] }` with changed field names
  only (no values).
- **Global visibility:** pets are household-level. Admin audit/global screens may show them with
  `propertyId: null`; do not add them to property aggregation totals unless a later card asks.
- **Navigation/UI:** top-level `/pets` and `/pets/[petId]`; add a "Pets" primary nav item and
  ensure `navHref` in `src/components/nav.ts` treats `/pets` as a global destination (never
  prefixed with `/p/<slug>`). Import tags from `src/lib/pets/sensitivity.ts` in UI code; do not
  duplicate classifications.
- **UI field usage:** list uses `PetSummary`; detail tabs use `Pet`, weight list, health records,
  vaccinations (`status` highlighting for `overdue`/`due_soon`), insurance, emergency vets,
  handling instructions, files, and sitter-handoff preview. `sensitive` fields must not be shown
  in sitter preview components; preview renders only the `SitterHandoff` payload.
- **Demo/static build:** if demo fixtures are added, they must mirror these exact API shapes and
  must not include extra handoff keys.

## 8. Downstream acceptance checks (mandatory tests)

Backend (`t_323d91c9`):

- `npm run db:generate` output committed; `npm run db:migrate` applies cleanly from an empty
  `hearth_test` database.
- Every endpoint in section 6 rejects unauthenticated callers with 401; account-wide `read`
  tokens only GET; account-wide `write` tokens can mutate; property-scoped tokens get 403 on pet
  routes.
- CRUD + validation tests for all entities; invalid enum/date/limit/email returns 400 with issue
  keys; duplicate microchip returns 409; missing resource returns 404.
- `GET /api/v1/pets` response has no keys not in `PetSummary`; `GET /api/v1/pets/{id}` includes
  `microchipNumber`, `currentWeight`, etc. only for authorized calls.
- `POST/PATCH /weights` changes derived `currentWeight`; `normalizedGrams` conversions match the
  constants in section 3.3; range/order filters work.
- Vaccination validation (at least one date; due >= administered; administered not future);
  `status`/`daysUntilDue` and `/pets/reminders` respect `VACCINATION_ALERT_DAYS` and `withinDays`.
- Primary-photo and primary-insurance/emergency-vet invariants hold after create/update/archive.
- Upload tests: MIME allowlist, size cap, EXIF stripping, thumbnail presence for images,
  `pet_files` ownership by pet/health record, storage key not in JSON, `isPrimary` validation.
- Purge is admin-only, deletes child rows, and removes stored blobs; audit rows are written with
  `propertyId: null` and no sensitive values in `diff`.
- `requirePetAccess` unit tests cover session, account-wide token, property-scoped token, scopes,
  and admin purge.

Export/security (`t_42a84e0f`, re-audited in `t_193ae0c8`):

- `tests/unit/pet-sensitivity.test.ts` asserts every registry field has exactly one tag and that
  `SITTER_SAFE_FIELDS` is exactly the set used by `buildSitterHandoff`.
- A test creates a pet with every sensitive field populated (microchip, weight, health record
  with file, vaccination, insurance, etc.) and asserts none of those values or keys appear in
  `GET .../sitter-handoff`, `.../export?format=html`, `.../export?format=txt`, the print HTML, or
  the email payload. Only section 6.7 allowlisted keys/values are present.
- Preview, download, print, and email are generated from the same `buildSitterHandoff` result and
  produce identical redacted content.
- Archived pets return 404 on handoff; archived handling instructions/emergency vets are excluded.
- File `/content` and `/thumbnail` require auth and enforce `(petId, fileId)` ownership.

Frontend (`t_41394a96`):

- Top-level `/pets` appears in primary navigation, never under `/p/[propertySlug]`.
- List displays name, species, breed, computed age, thumbnail; detail tabs cover every entity,
  weight chart uses `normalizedGrams`, vaccination `overdue`/`due_soon` badges use server status.
- Forms match the Zod limits and map exact response field names; no UI-only reclassification of
  sensitivity.

## 9. Decisions recorded for implementers

These are deliberate choices so implementation needs no further guesswork:

1. `currentWeight` is derived from the latest weight entry; there is no stored duplicate column.
2. `age` is derived from `birthDate`; `birthDateIsEstimated` marks approximate dates.
3. `pet_files` is a separate household-scoped table instead of altering property-scoped
   `attachments`.
4. Pet routes are authenticated household endpoints; property-scoped API tokens are rejected.
5. Writes require a session or an account-wide `write` token; reads accept account-wide `read` or
   `write` tokens; app admins alone may purge.
6. The sitter handoff allowlist is exact-match `sitter-safe`; `public` metadata and `sensitive`
   data never enter it. All handling-instruction content is `sitter-safe`; insurance, health,
   vaccination, weight, and files are `sensitive`.
7. No new npm dependency is required for schema/API/persistence; files reuse existing storage/image
   code and exports reuse existing zip/stream helpers. The email action uses `nodemailer`
   (`src/server/mail.ts`) per section 6.7; if `SMTP_URL`/`MAIL_FROM` are unset it returns
   `email_not_configured` (503).
8. Migration is generated with Drizzle, never hand-edited; rollback is a new drop migration.
