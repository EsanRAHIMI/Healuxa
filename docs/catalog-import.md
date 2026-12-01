# Catalogue import

Operations staff load the real catalogue (facilities, branches, practitioners, services and their
prices) from one spreadsheet. The import runs in two steps: a **dry run** that checks every row and
writes nothing, then a **commit** that applies the same rows in one transaction.

- Where: web admin → **Import catalogue** (`/{locale}/admin/import`), or the provider-service API
  `/v1/admin/catalog-imports` (contract: `packages/api-contracts/openapi/provider.openapi.yaml`, tag `admin`).
- Who: accounts with the `catalog:import` permission (the platform `admin` role, identity migration 0015).
- Template: download it from the page (`.xlsx`, or a `.zip` with one `.csv` per sheet). Both are
  generated from the importer's own schema (`services/provider-service/src/provider_service/domain/catalog_import/spec.py`),
  so the template, the instructions sheet and the validation never drift. This document is checked
  against the same schema by a test.

## How it works

1. **Upload** one `.xlsx` workbook (one sheet per entity), one `.csv` (its file name names the sheet,
   e.g. `facilities.csv`), or a `.zip` of such CSV files. Leave out sheets you do not need: rows may
   refer to records loaded by an earlier import through their `external_ref`.
2. **Dry run.** Every row is checked. The report lists each problem with its sheet, spreadsheet row
   number and column, and counts what would be created, updated or left unchanged. Nothing is written.
3. **Commit** (within 24 hours of the dry run). The import runs again, against the catalogue as it is
   now, in a single transaction. If anything no longer validates (for example someone registered the
   same facility licence in the meantime), nothing is written and the job shows the new report.
4. **History** lists every import with its counts, who ran it and when it was committed.

### Re-importing

Every record is matched on your `external_ref`. Importing the same file again changes nothing;
changing a cell and importing again updates that record. Use stable ids from your own spreadsheet
(e.g. `CLINIC-001`) and never reuse one for a different record. An empty optional cell clears that
field. The `opening_hours` and `availability` sheets **replace** all hours of each branch (or
practitioner + branch pair) they mention.

### Verification and publication

- New records start **unverified** and pending, and are not public.
- `verified = yes` is allowed only with a `verification_ref` (where the regulator check is recorded)
  and, for practitioners, a licence that is valid today. The facility or practitioner is then verified
  and activated, and the licence credential is marked verified with that reference.
- An import never revokes a verification or a content licence. Changing a verified facility's licence
  without `verified = yes` makes it unverified again.
- A record is public only when it is active, verified **and** `content_license = yes` (the provider has
  granted the publication licence, normally in their signed agreement).
- An affiliation (practitioner ↔ branch) becomes active only when both the practitioner and the
  facility are verified; otherwise it stays pending, the report warns, and its offerings cannot be booked.
  Re-import with `verified = yes` once checked to activate it.
- Unverified practitioners with a licence appear in the normal credential review queue
  (admin → Credentials). Imported practitioner profiles have no account (unclaimed); once a
  practitioner owns the profile, the import no longer changes it.
- Every created or changed record is written to the audit log (`catalog_audit_log`) with the job,
  the staff account and the changed fields, including verification references.

### Limits and file safety

- Up to 5 MB per file, 5,000 rows per sheet, 20,000 rows per file, 40 columns, 4,000 characters per cell.
- `.xlsx` is read without running anything: macro-enabled workbooks (`.xlsm`, or a `vbaProject.bin`
  inside) are rejected, and any cell holding a formula is reported as an error (paste values instead).
- Archives are size- and ratio-checked before they are opened. CSV files must be UTF-8.
- Prices are **AED in fils** (minor units): AED 500.00 is `50000`.

## Sheets

Required columns are marked in the template with a coloured header. Values such as `yes`/`no`, enums
and weekdays are not case-sensitive.

### `facilities`

Clinics, hospitals and centres. One row per licensed facility.

| Column | Required | Allowed values | Notes |
| --- | --- | --- | --- |
| `external_ref` | yes | letters, digits . _ : / - (max 100) | Your stable id for this facility. Re-importing the same id updates it. |
| `name` | yes | text (max 200) | Public name. |
| `type` | yes | clinic \| hospital \| medical_center \| day_surgery \| diagnostic_center \| pharmacy \| wellness_center |  |
| `license_authority` | yes | DHA \| DOH \| MOHAP | Facility licence regulator. |
| `license_number` | yes | text (max 64) | Facility licence number as issued. |
| `description_en` |  | text (max 4000) | Public description in English. |
| `description_ar` |  | text (max 4000) | Public description in Arabic. |
| `website` |  | text (max 300) | https:// address. |
| `phone` |  | text (max 200) | International format, e.g. +971 4 000 0000. |
| `content_license` |  | yes \| no | yes when the facility or practitioner has granted Healuxa the content publication licence (signed agreement). Required for public listing. An import never withdraws it. |
| `verified` |  | yes \| no | yes only after staff checked the licence with the regulator; needs verification_ref. An import never revokes verification. |
| `verification_ref` |  | text (max 200) | Where the check is recorded (regulator register entry, ticket or document id). Required when verified = yes. |

### `branches`

Physical locations of a facility. Bookings happen at a branch.

| Column | Required | Allowed values | Notes |
| --- | --- | --- | --- |
| `external_ref` | yes | letters, digits . _ : / - (max 100) | Your stable id for this branch. |
| `facility_ref` | yes | letters, digits . _ : / - (max 100) | external_ref of the facility (this file or an earlier import). |
| `name` | yes | text (max 200) |  |
| `address_line` | yes | text (max 300) |  |
| `city` | yes | text (max 100) |  |
| `emirate` |  | Abu Dhabi \| Dubai \| Sharjah \| Ajman \| Umm Al Quwain \| Ras Al Khaimah \| Fujairah |  |
| `country` |  | text (max 2) | ISO country code; default AE. Default: `AE`. |
| `timezone` |  | text (max 64) | IANA zone; default Asia/Dubai. Default: `Asia/Dubai`. |
| `latitude` |  | number -90–90 |  |
| `longitude` |  | number -180–180 |  |
| `phone` |  | text (max 200) |  |
| `status` |  | active \| closed | Default: `active`. |

### `opening_hours` (optional)

Optional. Branch opening hours; a branch listed here has all its hours replaced by these rows.

| Column | Required | Allowed values | Notes |
| --- | --- | --- | --- |
| `branch_ref` | yes | letters, digits . _ : / - (max 100) | external_ref of the branch. |
| `weekday` | yes | mon \| tue \| wed \| thu \| fri \| sat \| sun |  |
| `open` | yes | HH:MM (24h) |  |
| `close` | yes | HH:MM (24h) | 24:00 allowed for midnight. |

### `practitioners`

Doctors, therapists and other practitioners. Imported profiles are unclaimed until the practitioner signs up.

| Column | Required | Allowed values | Notes |
| --- | --- | --- | --- |
| `external_ref` | yes | letters, digits . _ : / - (max 100) | Your stable id for this practitioner. |
| `display_name` | yes | text (max 160) | Public name, e.g. Dr. First Last. |
| `type` | yes | doctor \| clinic \| therapist \| trainer \| nutritionist \| pharmacy \| brand \| home_visit |  |
| `title` |  | text (max 160) | Professional title, e.g. Consultant Dermatologist. |
| `specialties` | yes | ; separated | 1–20 items. |
| `languages` | yes | ; separated (ar \| de \| en \| fa \| fr) |  |
| `bio_en` |  | text (max 4000) |  |
| `bio_ar` |  | text (max 4000) |  |
| `license_authority` |  | DHA \| DOH \| MOHAP | Professional licence regulator. Required when verified = yes. |
| `license_number` |  | text (max 64) | Professional licence number. Required when verified = yes. |
| `license_valid_from` |  | YYYY-MM-DD |  |
| `license_valid_until` |  | YYYY-MM-DD | Expiry. An expired licence cannot be imported as verified. |
| `content_license` |  | yes \| no | yes when the facility or practitioner has granted Healuxa the content publication licence (signed agreement). Required for public listing. An import never withdraws it. |
| `verified` |  | yes \| no | yes only after staff checked the licence with the regulator; needs verification_ref. An import never revokes verification. |
| `verification_ref` |  | text (max 200) | Where the check is recorded (regulator register entry, ticket or document id). Required when verified = yes. |

### `services`

What can be booked, described once and reused by offerings (name, category, default duration).

| Column | Required | Allowed values | Notes |
| --- | --- | --- | --- |
| `external_ref` | yes | letters, digits . _ : / - (max 100) | Your stable id for this service, used by offerings.service_ref. |
| `name` | yes | text (max 200) | Public service name. |
| `category` | yes | lowercase slug, e.g. consultation |  |
| `description_en` |  | text (max 4000) |  |
| `description_ar` |  | text (max 4000) |  |
| `duration_minutes` | yes | number 5–720 |  |
| `mode` |  | in_person \| home_visit | Default: `in_person`. |

### `offerings`

A service delivered by a practitioner at a branch, with its price. This is what customers book.

| Column | Required | Allowed values | Notes |
| --- | --- | --- | --- |
| `external_ref` | yes | letters, digits . _ : / - (max 100) | Your stable id for this offering. |
| `service_ref` | yes | letters, digits . _ : / - (max 100) | external_ref from the services sheet of this file. |
| `practitioner_ref` | yes | letters, digits . _ : / - (max 100) | external_ref of the practitioner who delivers it. |
| `branch_ref` | yes | letters, digits . _ : / - (max 100) | external_ref of the branch where it is delivered. |
| `price_type` | yes | fixed \| from \| on_request |  |
| `professional_fee_minor` |  | number 0–1e+08 | AED in fils (1 AED = 100). Required unless price_type = on_request. |
| `facility_fee_minor` |  | number 0–1e+08 | AED in fils; default 0. Empty for on_request. |
| `duration_minutes` |  | number 5–720 | Overrides the service's duration. |
| `buffer_minutes` |  | number 0–240 |  |
| `status` |  | active \| draft \| retired | Default: `active`. |

### `affiliations` (optional)

Optional. Practitioner ↔ branch links. Offerings and availability create the link automatically; use this sheet to add a link without offerings or to end one.

| Column | Required | Allowed values | Notes |
| --- | --- | --- | --- |
| `practitioner_ref` | yes | letters, digits . _ : / - (max 100) | external_ref of the practitioner. |
| `branch_ref` | yes | letters, digits . _ : / - (max 100) | external_ref of the branch. |
| `status` |  | active \| ended | Default: `active`. |

### `availability` (optional)

Optional. Weekly working hours of a practitioner at a branch. A practitioner + branch pair listed here has all its weekly rules replaced by these rows.

| Column | Required | Allowed values | Notes |
| --- | --- | --- | --- |
| `practitioner_ref` | yes | letters, digits . _ : / - (max 100) | external_ref of the practitioner. |
| `branch_ref` | yes | letters, digits . _ : / - (max 100) | external_ref of the branch. |
| `weekday` | yes | mon \| tue \| wed \| thu \| fri \| sat \| sun |  |
| `start` | yes | HH:MM (24h) |  |
| `end` | yes | HH:MM (24h) |  |
| `effective_from` |  | YYYY-MM-DD | Default: the import day. |
| `effective_until` |  | YYYY-MM-DD |  |

## Test data

Test fixtures live only in `services/provider-service/tests/import_fixtures.py` and use obvious
placeholders (`Example Clinic 1`, `Dr. Example 1`, licence `EXAMPLE-F-0001`). Never load them into a
real environment, and never invent catalogue data: the real catalogue comes from the owner's files.
