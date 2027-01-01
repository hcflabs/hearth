# Pets tracker — end-to-end test and security review

- Date: 2026-12-31
- Kanban card: `t_193ae0c8`
- Reviewed revision: `5d71915` (`feat: implement redacted sitter handoff export (#78)`)
- Scope: pets tracker end-to-end flows, top-level/household behavior, vaccination
  reminders, the redacted sitter export boundary (preview, HTML/TXT downloads,
  print view, email payload), file-upload access control, and endpoint
  authorization.

## Verification commands

All commands ran in the card worktree against the local PostgreSQL 16
`hearth_test` database.

| Check | Result |
|---|---|
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npm run db:migrate` | PASS |
| `npm test` | PASS — 66 files, 535 tests |
| `npm run build` | PASS |

New regression coverage: `tests/integration/pets-e2e-security.test.ts`
(5 tests, all passing).

## Scenario results

| # | Scenario | Result |
|---|---|---|
| 1 | Create a pet with core metadata (including sensitive microchip and public color/birth data) | PASS |
| 2 | Add multiple weight entries; latest non-archived entry drives `currentWeight` | PASS |
| 3 | Upload a health document and a profile photo; photo is EXIF/GPS-stripped, thumbnail is generated, document is attached to the health record, and storage keys are absent from API responses | PASS |
| 4 | Record a vaccination with a future due date; server returns `status: "due_soon"` and the correct `daysUntilDue` | PASS |
| 5 | Vaccination due dates surface as reminders: `GET /api/v1/pets/reminders` includes within-window due dates and excludes far-future dates unless `withinDays` is widened; the vaccination tab surfaces due-soon/overdue badges and banner | PASS |
| 6 | Save insurance policy and emergency vet information, including primary invariants | PASS |
| 7 | Save handling instructions (full replacement via `PUT`) and exclude archived handling instructions/emergency vets from the handoff | PASS |
| 8 | Pets page is top-level and house-independent: `/pets` is in primary nav, `navHref` never prefixes it with `/p/<slug>`, `pets` has no `property_id` column, and property-scoped API tokens return 403 | PASS |
| 9 | Sitter preview JSON redaction: exact allowlisted key tree and no sensitive/public-excluded canary values (microchip, color, birth date, weight, health, vaccination, insurance, file metadata, IDs, storage keys, user emails) | PASS |
| 10 | Sitter HTML export and client print view: same redacted renderer, escaped values, no scripts, `@media print`, `noindex`, `private, no-store`, `nosniff` | PASS |
| 11 | Sitter TXT export: same redacted content and safe download headers | PASS |
| 12 | Sitter email payload: same redacted HTML/TXT document, no attachments, no sensitive canaries, sanitized subject, plain-text-only custom message preamble | PASS |
| 13 | File-upload access control: 401 for anonymous content/thumbnail, read token cannot upload/patch/delete, property-scoped token 403, cross-pet file reads 404, archived-pet writes 409 while reads remain allowed, disallowed MIME types and non-image photos 400, traversal filename sanitized, no storage keys returned | PASS |
| 14 | Authorization on all endpoints: existing auth matrix rejects unauthenticated calls with 401 for all 44 documented route methods; every route handler calls `requireActor` and every pet service function calls `requirePetAccess` with read/write mode; admin-only purge enforced | PASS |
| 15 | Mutation audit trail: property-free rows (`propertyId: null`) and `diff` contains field names only, never values | PASS |
| 16 | Sitter handoff email writes an audit row | **FAIL** — see Defect D1 |

## Defects

### D1 — Sitter handoff email does not write an audit event

- Severity: Medium (auditability gap on a security-relevant export action; no sensitive data leak found)
- Location: `src/server/services/pets/sitterHandoff.ts`, `emailSitterHandoff` (lines 147–165)
- Expected (design spec section 7, "Cross-feature integration requirements"):
  every pet `.../email` action writes an audit row with `propertyId: null`, the
  acting user, an entity reference, and a diff containing field names only (no
  recipient address, subject, or message values).
- Actual: `emailSitterHandoff` builds the handoff and calls `sendMail`, but
  never calls `writePetAudit` / `writeAudit`. A query for the actor's pet audit
  events after sending the handoff email finds no event whose action mentions
  `email`/`handoff`.
- Reproduction:
  1. Create a user, an account-wide `read`/`write` token, and a pet.
  2. Save handling instructions on the pet.
  3. Send `POST /api/v1/pets/{petId}/sitter-handoff/email` with
     `{"to":"sitter@example.com"}` (mock or configure `SMTP_URL`/`MAIL_FROM`);
     response is `200 {"ok":true,"to":"sitter@example.com"}`.
  4. Query `audit_events` for the actor:
     `SELECT action, entity_type, entity_id, diff FROM audit_events WHERE actor_id = '<actor id>' ORDER BY created_at DESC;`
  5. Observe mutation events (`pet.create`, `pet_handling_instructions.create`,
     etc.) but no handoff email event.
  - The repro was also asserted in a temporary check in
    `tests/integration/pets-e2e-security.test.ts`; the assertion
    `emailEvents.length > 0` failed with `expected 0 to be greater than 0`.
- Suggested fix: call `writePetAudit` after authorization/build (for example
  `action: "pet.sitter_handoff.email"`, `entityType: "pet"`, `entityId: petId`,
  `fields: []`) so the audit diff contains no recipient or message values; add
  a regression test covering the email audit row. Preview/export are GET reads
  and are not required by the spec to audit, though the same helper can be used
  if export auditing is desired.

## Hardening observations (not failures)

- `GET /api/v1/pets/{petId}/sitter-handoff` returns sitter-safe JSON without a
  `Cache-Control` header. The export endpoints set `private, no-store`; adding
  the same header to the preview endpoint would reduce browser/proxy caching of
  sitter-safe contact details.
- `listPetReminders` in `src/lib/pets-ui/api.ts` is not used by any UI
  component. Reminders currently surface via the `/api/v1/pets/reminders`
  endpoint and the per-pet vaccination status badges/banner. A top-level
  reminder queue would be a product enhancement, not a defect against the
  current contract.
