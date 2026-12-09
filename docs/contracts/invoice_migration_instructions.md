# Invoice (header + details + barcodes) migration instructions

Import each Tenares invoice into the tenant `invoices` collection for the
company cutover, including line items and embedded merchandise barcodes.

Portal model reference: `src/lib/invoices/types.ts`, adapters in
`src/lib/invoices/api/invoices-api.ts`. Business context: `APP_CONTEXT.md`
(Invoices / Barcodes).

Related contracts:

- [customer_migration_instructions.md](./customer_migration_instructions.md)
  (`legacyCustomerId`)
- [employee_migration_instructions.md](./employee_migration_instructions.md)
  (legacy `driver` → pickup supervisor)
- [invoice_description_migration_instructions.md](./invoice_description_migration_instructions.md)
  (optional merchandise shortcuts only)
- Container migration (`container_migration_instructions.md` when present)
  (`designation` → `container.name`)

API bridge: `POST /v1/invoices/legacy-sync` (+ preview). Portal permission:
`invoice:canSyncLegacyInvoices`. This document is the **field contract** that
sync/cutover import must honor.

## Goals

1. Preserve invoice **number**, legacy invoice **id**, printed **barcode
   numbers**, per-piece **status**, and per-piece **container designation**.
2. Embed barcodes under the correct invoice detail (`invoice_detail_id`).
3. Resolve sender/receiver via `legacyCustomerId`, not obsolete portal `oldID`.
4. Map legacy `driver` to EMSYS **`supervisor`** (invoice responsibility employee —
   not RD delivery route). Going forward, `supervisor` is the only responsibility
   field; optional `dailyRoute` may also be stored; **`receivedBy` is dropped**.
5. Preserve digitizer **`createdBy`** (user) and **`createdAt`**.
6. Upsert safely so re-runs do not duplicate invoices, details, or barcodes.

## Prerequisites (import order)

1. **Company / tenant** exists; `x-company-id` correct; legacy sync enabled when
   using `POST /invoices/legacy-sync`.
2. **Branches** (Tenares: `1` NY, `2` RD).
3. **Customers** imported with `legacyCustomerId` for sender and receiver ids.
4. **Employees** imported so legacy `driver.id` resolves to supervisor.
5. **Containers** available (by preserved id and/or `designation` → `name`).
6. **Barcode status catalog** seeded (`ALM-NY`, `EN TRANSITO`, `CONDUCE`, …)
   so status names resolve to `{ id, name }`.
7. Optional: invoice-description catalog (shortcuts only; not required for
   free-text historical lines).

Do **not** invent daily pickup routes, RD delivery routes, or stop order during
invoice import. Route assignment remains an EMSYS-native post-cutover workflow
except when legacy barcode rows already carry a delivery number.

## Legacy sources (one invoice = many endpoints)

| Legacy endpoint | Role |
| --- | --- |
| `GET /api/invoice/list_paginated/` | Header, parties, invoice container, money snapshot |
| `GET /api/invoice/list_details/` | Authoritative line text, qty, labels, amount/price |
| `GET /api/barcode/status/?invoice_id=` | Per-piece barcode, status, designation, detail join |
| `GET /api/invoice/comment/list/` | Invoice comments |
| `GET /api/payments/list/` / journal list | Payments (separate journal upsert when syncing) |
| `GET /api/invoice/document/list/` | Documents (separate migration) |

EMSYS stores **one** invoice document with `invoiceDetails[].barcodes[]`.

## Identity and upsert key

| Decision | Rule |
| --- | --- |
| Invoice | Upsert by `legacyInvoiceId` = Tenares `id` (e.g. `244031`). Preserve `number` (e.g. `492910`) verbatim — never regenerate. |
| Detail | Upsert by legacy detail id (`invoice_detail_id` / `list_details.id`). |
| Barcode | Preserve printed `barcode` number. Keep legacy `barcode_id` as provenance (`id` / `legacyBarcodeIds`). Allocate ObjectID `barcodeId` on first insert; keep stable on re-run. |
| Re-run | Never insert a second invoice for the same `legacyInvoiceId`, or a second barcode for the same printed number under that invoice. |

Secondary uniqueness on `number` should reject collisions across different
legacy ids (report; do not silently merge).

## Locked import rules (product)

| Topic | Rule |
| --- | --- |
| Printed barcode numbers | **Preserve.** Do not mint new `ET…` labels for historical pieces. |
| Piece container | Use barcode `designation` / `container_id` **per piece**. Do **not** force every piece onto the invoice header container when designations differ. |
| Invoice container | Header `container_designation` / `container_id` → invoice `container`. |
| Status | Flat legacy string → `{ id, name }` via tenant barcode-status catalog. Missing catalog name → fail row / report (do not invent ids). |
| Default new labels | EMSYS create default `ALM-NY` applies to **new** portal creates only — imported pieces keep their legacy status. |
| Supervisor | Legacy `driver` → **`supervisor` only** (employee responsibility). Not barcode delivery. Do **not** write `receivedBy`. |
| Daily route | Optional `dailyRoute` / `dailyRouteId`. Legacy import usually omits (no inventing routes). Going forward, when staff pick a daily route, store the route **and** set `supervisor` to that route’s supervisor. |
| Digitized by | Legacy digitizer user → **`createdBy`**. Always persist **`createdAt`** from legacy create time when present. |
| `receivedBy` | **Dropped.** Same meaning as `supervisor`; do not dual-write on import or new creates. |
| Line money | Prefer `list_details.amount` / `price` for `total` / `price`. Barcode-status rows may omit money fields. |
| Detail text | Prefer `list_details.description` for `name`/`description`; barcode `description` as fallback. |
| Labels count | `labels` on the detail must equal embedded barcode count after import. |
| Comments | Import comment list as `comments[]` (`description`, `createdAt`, best-effort actor). |
| `nstat`/`cstat`/`labelcount` | Do **not** recreate the ExtJS scan-response dialect. Portal scanner already synthesizes prev/next messaging. |
| Status history | If a separate legacy history source exists, import into append-only barcode activity (Package tracker). Current `/barcode/status/` alone is the live snapshot minimum. |

## Required field map — header

| Legacy (Tenares list) | Target (EMSYS) | Rule |
| --- | --- | --- |
| `id` | `legacyInvoiceId` | Upsert key. |
| `number` | `number` | Verbatim. |
| `invoice_date` | `date` | Calendar day. |
| `is_void` | `isVoid` | Direct. |
| `paid_status` | `paidStatus` | Direct (`OPEN`, …). |
| `paid_region` | `paidRegion` | Region code (`NY`, …). |
| `subtotal` | `cost` | Merchandise total. |
| `discount` | `discount` | Direct. |
| `payment` / paid amount | `payment` | Snapshot paid-to-date. |
| `amount_due` | `balance` | Prefer explicit. |
| `container_id` / nested `container` | `container.id` | Resolve via container migration. |
| `container_designation` | `container.name` | Designation **is** name. |
| `customer_id` + `customer` | `sender` | Resolve `legacyCustomerId`; snapshot party/address. |
| `customer_address*` | `sender.address` | `apt` → `apartment`. |
| `receiver_id` + `receiver` | `receiver` | Resolve `legacyCustomerId` (`c_type` receiver). |
| `receiver_address*` | `receiver.address` | Destination snapshot. |
| `driver.id` / `driver.name` | `supervisor` | Employee map. Canonical invoice responsibility. Do **not** also write `receivedBy`. |
| — | `dailyRoute` / `dailyRouteId` | Optional. Omit on legacy import unless a trusted legacy source exists; never invent. |
| `customer_message` | — | No first-class field; omit or one comment if product requires. |
| `user_id` / `user_name` (digitizer) | `createdBy` | User who digitized the invoice (not the merchandise supervisor). |
| `createdAt` / `time_created` | `createdAt` | **Required** when present in legacy; parse reliably. Do not substitute import-run clock when source timestamp exists. |
| `updatedAt` / `time_modified` | `updatedAt` | Parse when present. |

## Required field map — details

Prefer `list_details` for money and text; join barcodes by `invoice_detail_id`.

| Legacy | Target `invoiceDetails[]` | Rule |
| --- | --- | --- |
| `id` | `legacy` detail id / detail `id` | Join key for barcodes. |
| `description` | `name` (+ `description`) | Free-text merchandise line. |
| `item_id` | optional catalog link | Only when non-null and catalog migrated. |
| `quantity` | `quantity` | Direct. |
| `labels` | `labels` | Must match barcode count. |
| `price` | `price` | Unit; may be 0 when amount is on the line. |
| `amount` | `total` | Line total. |

If sync builds details only from `/barcode/status/`, it **must** still overlay
`list_details` amounts/names when barcode rows omit `price`/`total` (common on
Tenares).

## Required field map — barcodes

| Legacy `/barcode/status/` | Target embed | Rule |
| --- | --- | --- |
| `barcode_id` | numeric `id` / provenance | Keep for upsert. |
| `barcode` | `number` | Printed label; preserve. |
| `status` / `status_name` / `status_id` | `status.{id,name}` | Resolve catalog by name when id missing. |
| `designation` | `container.name` | **Piece-level**; may differ from invoice container. |
| `container_id` | `container.id` | When present; else resolve by designation. |
| `invoice_detail_id` | parent detail | Required. |
| `invoice_id` / `number` | invoice refs | Parent check. |
| `description` | `description` | Fallback for detail name. |
| `delivery_number` / `delivery_id` | `delivery` | Import when present; else omit. |
| `delivery_supervisor` | — | Do **not** copy onto invoice `supervisor`. |

### Sample (invoice `492910` / legacy id `244031`)

| Piece | Status | Designation |
| --- | --- | --- |
| Invoice header container | — | `41-25` |
| `ET041250464` | `ALM-NY` | `41-25` |
| `ET041250465` | `EN TRANSITO` | `92-26` |

Both piece containers and statuses must survive import. Collapsing both pieces
onto `41-25` is incorrect.

## Comments / payments / documents

| Legacy | EMSYS |
| --- | --- |
| Comment list | `comments[]` |
| Payments / journals | Separate journal upsert (existing legacy sync path); keep invoice `payment`/`balance` consistent with header |
| Documents | Separate document migration |

## Structural differences (expected)

| Topic | Legacy | EMSYS |
| --- | --- | --- |
| Identity | Numeric ids | ObjectID + `legacyInvoiceId` / legacy detail / barcode ids |
| Parties | Nested customer blobs | Customer refs + address snapshots |
| Line ↔ barcode | Separate APIs | Embedded `invoiceDetails[].barcodes[]` |
| Status | Flat string | `{ id, name }` catalog |
| Container | `designation` string | `{ id, name }` |
| Responsibility | `driver` on invoice | `supervisor` (employee). Optional `dailyRoute`. **`receivedBy` retired.** |
| Digitized by | legacy `user_*` | `createdBy` user + `createdAt` |
| Delivery route | `delivery_number` on barcode | Barcode `route` / `delivery` (RD) |

## Going forward (EMSYS-native creates — not legacy ExtJS)

| Field | Meaning |
| --- | --- |
| `supervisor` | Employee with invoice merchandise responsibility. Set from **Me** (linked employee), **Employee** picker, or the supervisor of a selected **Daily route**. |
| `dailyRoute` / `dailyRouteId` | **Optional** NY receive-route snapshot for recordkeeping / insights. When chosen, also set `supervisor` to that route’s supervisor. |
| `receivedBy` | **Drop.** Duplicate of `supervisor`; do not send on new writes. |
| `createdBy` | Portal **user** who digitizes the invoice. |
| `createdAt` | When the invoice was digitized / created. |

Legacy import only needs `driver` → `supervisor` plus digitizer `createdBy` /
`createdAt`. It should not invent `dailyRoute`.

## Sync bridge notes / known gaps

`POST /v1/invoices/legacy-sync` already pulls headers, barcode-status details,
and journals. Align implementation with this contract:

1. **Piece-level container** — prefer barcode `designation`/`container_id` over
   blindly copying the invoice container onto every piece.
2. **`list_details` overlay** — use detail amounts/names when barcode-status
   rows lack `price`/`total` (Tenares production shape).
3. **Comments** — pull `invoice/comment/list` when present.
4. **Status catalog** — resolve names to tenant status ids; do not leave
   name-only statuses when the catalog has a match.
5. **History** — live status snapshot is required; append-only activity import
   is a follow-up when the legacy history source is confirmed.

## Dry-run checklist

- [ ] Header count matches source page coverage for the cutover window.
- [ ] Every invoice has `legacyInvoiceId`; re-run adds 0 duplicates.
- [ ] Invoice numbers preserved; no regenerated numbers for historical rows.
- [ ] Sender/receiver resolve by `legacyCustomerId`; report missing customers.
- [ ] `supervisor` maps from legacy `driver` when employee exists; `receivedBy` not required / not dual-written.
- [ ] `createdBy` + `createdAt` preserved for digitizer when legacy provides them.
- [ ] `dailyRoute` omitted on import unless an explicit trusted source exists.
- [ ] Detail count and totals match `list_details` (spot-check mixed $0 lines).
- [ ] Every barcode number preserved; labels count === barcode count.
- [ ] Mixed piece containers (header `41-25` + piece `92-26`) preserved.
- [ ] Mixed statuses (`ALM-NY` + `EN TRANSITO`) preserved.
- [ ] Comments imported when source has rows.
- [ ] Spot-check invoice `492910` / id `244031` (or company equivalent).

## Acceptance example transform

Legacy header fragment:

```json
{
  "id": 244031,
  "number": "492910",
  "invoice_date": "2025-06-19",
  "paid_status": "OPEN",
  "paid_region": "NY",
  "subtotal": 95.0,
  "payment": 0.0,
  "amount_due": 95.0,
  "container_designation": "41-25",
  "customer_id": 1189,
  "receiver_id": 115352,
  "driver": { "id": 143, "name": "VICTOR" }
}
```

EMSYS expectations after import:

- `legacyInvoiceId = 244031`, `number = "492910"`
- `cost = 95`, `payment = 0`, `balance = 95`, `paidStatus = "OPEN"`, `paidRegion = "NY"`
- `container.name = "41-25"`
- `supervisor` from employee 143 (no `receivedBy`)
- `createdBy` / `createdAt` from legacy digitizer + create time when present
- `dailyRoute` omitted unless a trusted legacy source exists
- Two details; barcodes `ET041250464` (`ALM-NY`, `41-25`) and `ET041250465`
  (`EN TRANSITO`, `92-26`)

## Out of scope

- Recreating ExtJS scan payloads (`nstat` / `cstat` / `labelcount` strings).
- Regenerating labels or changing historical printed numbers.
- Inventing NY daily routes or RD delivery routes when legacy has none.
- Full payment/document cutover beyond what legacy invoice sync already upserts
  (track those as sibling migrations if needed).
