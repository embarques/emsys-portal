# Appointment (pickup) migration instructions

Import each Tenares pickup row into the tenant `pickups` collection for the
company cutover.

Source: `GET /api/pickup/sql/list_paginated/` (Tenares ExtJS list).

Target: EMSYS pickup / appointment document (`GET|POST /v1/pickups`,
`emsys-api` `pickup.Pickup`).

Portal model reference: `src/lib/orders/types.ts`, adapters in
`src/lib/orders/api/orders-api.ts`. Business context: `APP_CONTEXT.md`
(Appointments).

Related: [customer_migration_instructions.md](./customer_migration_instructions.md)
(`legacyCustomerId`),
[employee_migration_instructions.md](./employee_migration_instructions.md)
(optional later driver ↔ employee map).

## Goals

1. Bring open (and optionally historical) Tenares pickups into EMSYS with a
   stable legacy id for re-runs and dual-write sync.
2. Preserve the legacy **purpose** keyword string and the full free-text
   **comment** without NLP parsing.
3. Keep **sector** and **driver** snapshots for historical reference only — no
   sector/driver catalogs or CRUD/list workflows in the portal.
4. Resolve senders (and receivers when present) via `legacyCustomerId`, not
   obsolete portal `oldID`.

## Prerequisites (import order)

1. **Company / tenant** exists; `x-company-id` is correct for the import job.
2. **Branches** exist (`1` NY / `2` RD for Tenares). Check that source branch IDs match the selected tenant before import.
3. **Customers** imported (or upserted) with `legacyCustomerId` =
   Tenares `sender_id` / `receiver_id` per the customer migration contract.
4. The existing sync records the authenticated import operator on new appointments.
   An offline cutover may map source `created_by` when a verified user mapping is available.

Do **not** invent daily routes, predefined routes, or stop order as part of
this import. Those are EMSYS-native workflows applied after cutover.

## Identity and upsert key

| Decision | Rule |
| --- | --- |
| Preferred | Store Tenares `id` as `legacyPickupId` (API bridge; same pattern as customers). Upsert by `legacyPickupId`. |
| EMSYS `id` | Allocate the next pickup numeric id on first insert; keep it stable on re-run. |
| Re-run | Never insert a second pickup for the same `legacyPickupId`. |

## Locked import rules (product)

| Topic | Rule |
| --- | --- |
| Comments | **Do not parse.** One `comments[]` row only: `{ purpose: "comment", unit: "", quantity: 0, description: <full legacy comment> }`. |
| Purpose field | Copy legacy `purpose` **verbatim** onto pickup `purpose` (e.g. `PICKUP,TAKE,CHARGE`). Do not rebuild from comments. |
| Address | Keep dirty `address2` (phones, pueblo, IDs, directions) as-is on the sender address snapshot. |
| Sector / driver | Persist for record-keeping only. No portal CRUD or directory workflows for sector/driver. |
| Charge | Order-level / comment purpose keyword on the API is **`CHARGE`**. Portal UI continues to label this **Payment** (`PAYMENT` option ↔ wire `charge`). |
| Customer link | Resolve `sender_id` / `receiver_id` via **`legacyCustomerId`**. |

## Required field map

| Legacy (Tenares) | Target (EMSYS) | Rule |
| --- | --- | --- |
| `id` | `legacyPickupId` | Upsert key. |
| `pickup_date` | `date` | Calendar day (`YYYY-MM-DD`). A missing or invalid date skips the row. |
| `pickup_created` / `pickup_modified` | `createdAt` / `updatedAt` | Parse when reliable; else import clock. |
| `completed` | `completed` | Boolean. Open-work cutover uses `completed: false` (`filter completed=n`). |
| `purpose` | `purpose` | **Verbatim** CSV keyword string. |
| `comment` | `comments[0].description` | Full blob; `comments[0].purpose = "comment"`. |
| `sender_id` | `sender` via `legacyCustomerId` | Upsert/find customer; attach party + address snapshot. |
| `sender_phone1` | sender phones (if refreshing) | Prefer customer record; snapshot may carry list phone. |
| `sender_address_*` | `sender.address` | `address1`, `address2` (dirty OK), `apartment` ← `apt`, `city`, `zipcode`. |
| `receiver_id` / `receiver_*` | `receivers[]` | Only when present; same `legacyCustomerId` pattern. Often null on NY pending pickups. |
| `branch_id` / `branch_name` / `branch_code` | `branch` | The sync uses the legacy branch snapshot. Verify its ID against the target registry before import. |
| `sector_id` / `sector_name` | `sector` `{ id, name }` | Historical snapshot only. |
| `driver_id` / `driver_name` | `driver` `{ id, name }` | Historical snapshot only; null/empty → omit. |
| `created_by` | `createdBy` | The sync uses the authenticated import actor. Resolve legacy users separately if cutover requires original attribution. |

## Comments shape (canonical)

```txt
comments: [
  {
    purpose: "comment",
    unit: "",
    quantity: 0,
    description: "<entire legacy comment string, trimmed>"
  }
]
```

- If legacy `comment` is blank, use `comments: []` (or omit).
- Do **not** split on commas, do **not** extract `RECOGER N CAJA`, do **not**
  invent qty/unit rows during import.
- New EMSYS appointments created in the portal may still use structured
  Pickup/Take/Payment/Estimate rows; that path is separate from legacy import.

## Purpose keywords

Legacy (and imported) order-level `purpose` may include:

`PICKUP`, `TAKE`, `COMMENT`, `ESTIMATE`, `CHARGE` (and repeats).

| Keyword | Portal UI |
| --- | --- |
| `PICKUP` | Pickup |
| `TAKE` | Take |
| `COMMENT` | Other |
| `ESTIMATE` | Estimate |
| `CHARGE` | Payment |

When the portal writes a Payment comment, it sends comment purpose `charge`
and includes `CHARGE` in the derived order-level purpose. An edit that leaves
the comments unchanged omits both fields so the API preserves the imported text
and purpose.

## Sector and driver (legacy only)

- Import when present.
- Do not build sector or driver management screens, catalogs, or list
  workflows for day-to-day ops.
- Day-to-day assignment uses **daily routes** / Route Appointments; predefined
  routes filter coverage. Sector/driver remain archival on the document.

## Out of scope for this import

- Parsing call-log fragments out of comments (keep them inside the one blob).
- Creating invoices from imported appointments.
- Assigning stops to daily routes or optimizing maps.
- Dual-write push of structured comment lines back to legacy detail rows beyond
  what the existing sync bridge already supports — prefer the one-blob import
  contract going forward.

## Dry-run checklist

- [ ] Count open legacy pickups (`completed=n`) vs imported incomplete.
- [ ] Every row has `legacyPickupId`; no duplicates on re-run.
- [ ] `purpose` matches legacy string character-for-character (trim only).
- [ ] `comments` length is 0 or 1; when 1, description equals full legacy comment.
- [ ] Sender resolves by `legacyCustomerId`; report missing customers.
- [ ] Dirty `address2` unchanged.
- [ ] Sector/driver present when legacy had them; no requirement for portal edit.
- [ ] `CHARGE` rows display as Payment in the portal purpose label helper.

## Sync bridge note

The preview counts open legacy appointments for the current single-day sync
window. `POST /v1/pickups/legacy-sync` imports that window. The retry endpoint
pushes an individual EMSYS appointment to the legacy API and requires
`canUpdatePickup`. Preview and import require `pickup:canSyncLegacyPickups`.

For a full historical or open-backlog cutover, prepare and validate a separate
frozen extract across the required dates. The daily preview does not certify
backlog coverage. Check skipped rows before cutover. Concurrent reruns use the
same tenant pickup ID, keep EMSYS route assignments, and leave completed or
voided appointments closed.
