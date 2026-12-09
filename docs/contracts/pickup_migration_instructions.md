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
2. **Branches** exist (`1` NY / `2` RD for Tenares).
3. **Customers** imported (or upserted) with `legacyCustomerId` =
   Tenares `sender_id` / `receiver_id` per the customer migration contract.
4. Optional: **Users** resolved for `created_by` when you choose to map actors;
   otherwise omit / system actor and report gaps.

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
| `pickup_date` | `date` | Calendar day (`YYYY-MM-DD`). |
| `pickup_created` / `pickup_modified` | `createdAt` / `updatedAt` | Parse when reliable; else import clock. |
| `completed` | `completed` | Boolean. Open-work cutover uses `completed: false` (`filter completed=n`). |
| `purpose` | `purpose` | **Verbatim** CSV keyword string. |
| `comment` | `comments[0].description` | Full blob; `comments[0].purpose = "comment"`. |
| `sender_id` | `sender` via `legacyCustomerId` | Upsert/find customer; attach party + address snapshot. |
| `sender_phone1` | sender phones (if refreshing) | Prefer customer record; snapshot may carry list phone. |
| `sender_address_*` | `sender.address` | `address1`, `address2` (dirty OK), `apartment` ← `apt`, `city`, `zipcode`. |
| `receiver_id` / `receiver_*` | `receivers[]` | Only when present; same `legacyCustomerId` pattern. Often null on NY pending pickups. |
| `branch_id` / `branch_name` / `branch_code` | `branch` | Prefer live EMSYS branch for that id; legacy name/code as fallback. |
| `sector_id` / `sector_name` | `sector` `{ id, name }` | Historical snapshot only. |
| `driver_id` / `driver_name` | `driver` `{ id, name }` | Historical snapshot only; null/empty → omit. |
| `created_by` | `createdBy` | Best-effort user map; else omit / import actor. |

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

When the portal **writes** a Payment comment purpose, send API comment purpose
`charge` and include `CHARGE` in the derived order-level `purpose` string.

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

`POST /v1/pickups/legacy-sync` (and preview/retry) should follow the same
comment and purpose rules when pulling from Tenares. Portal permission:
`pickup:canSyncLegacyPickups`.
