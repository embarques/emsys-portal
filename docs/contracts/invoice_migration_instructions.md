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

Run in this order. Do not start invoices until earlier steps pass dry-run.

1. **Company / tenant** exists; `x-company-id` correct; legacy sync enabled when
   using `POST /invoices/legacy-sync`.
2. **Branches** (Tenares: `1` NY / `code: "NY"`, `2` RD / `code: "RD"`).
3. **Users** (optional but preferred) so digitizer `user_id` / `user_name` can
   map to `createdBy` without inventing actors.
4. **Customers** imported with `legacyCustomerId` for every sender/receiver id
   that invoices will reference.
5. **Employees** imported (preserve/`legacyEmployeeId`) so legacy `driver.id`
   resolves to invoice `supervisor`.
6. **Containers** imported so invoice + piece designations resolve
   (`designation` → `container.name`, stable ids when preserved).
7. **Barcode status catalog** seeded with the live location codes
   (`ALM-NY`, `DEV-NY`, `EN TRANSITO`, `ALM-RD`, `DEV-RD`, `CONDUCE`,
   `ENTREGADO`, `SUBASTADO`, …) so every imported status resolves to
   `{ id, name }`.
8. Optional: **invoice-description** catalog (shortcuts only; free-text lines
   still import without it).
9. **Invoices + details + barcodes** (this job) — including catalog mirror so
   the new scanner / assign-route / change-status flows work on old labels.
10. **Barcode status activity / history** (when a legacy history source exists)
    into append-only logistics activity for Package tracker.
11. **Payments / journals / documents** as sibling migrations after invoice
    headers exist.

Do **not** invent NY daily pickup routes or RD delivery routes during invoice
import. Post-cutover, staff use the **new** barcode route/status tooling against
the **preserved printed numbers**.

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

## Identity and upsert key (locked decisions)

| Decision | Rule |
| --- | --- |
| Invoice primary | Upsert by **`legacyInvoiceId`** = Tenares `id` (e.g. `244031`). |
| Invoice number | Preserve `number` verbatim (e.g. `492910`). Enforce **secondary uniqueness** on `number` within the tenant: if another invoice already owns that number under a different `legacyInvoiceId`, **fail/report** — do not silently merge. |
| Detail | Upsert by legacy detail id (`invoice_detail_id` / `list_details.id`). |
| Barcode operational id | Preserve printed **`number`** (`ET041250465`). This is what scanners and assignment use. |
| Barcode ObjectID | Allocate EMSYS **`barcodeId`** (ObjectID) on first insert; keep stable on re-run. Required for catalog writes, print selection, invoice-embed patches, route assign, and delivery completion. |
| Legacy barcode id | Keep Tenares `barcode_id` as **provenance only** (`id` / `legacyBarcodeIds`). Useful for re-run matching and audits; not the portal write key going forward. |
| Re-run | Never insert a second invoice for the same `legacyInvoiceId`, or a second piece for the same printed `number` under that invoice. Match re-runs by `legacyInvoiceId` → detail legacy id → (`barcodeId` if known, else printed `number`, else legacy `barcode_id`). |

### Old barcodes must work in the new system

Imported pieces are first-class EMSYS barcodes. After import, staff must be able
to use **Barcode Scanner**, **Barcodes** bulk status/container/route, **Assign
route** (RD delivery / `CONDUCE`), and delivery completion against the **same
printed numbers** — no relabeling.

Required for that:

1. Invoice **embed** has each piece with `number`, resolved `status.{id,name}`,
   piece `container`, and stable `barcodeId`.
2. **`/barcodes` catalog mirror** upserted for the same printed numbers, linked
   to the invoice (`invoice.id` / `invoiceNumber`), so directory search and
   catalog PUT paths resolve them.
3. Status names resolve through the tenant status catalog (policies key off
   status ids such as `CONDUCE` / `ENTREGADO`).
4. Do not leave invoice-only orphans without catalog rows when the API expects
   both stores to stay in sync for logistics writes.

## Locked import rules (product)

| Topic | Rule |
| --- | --- |
| Printed barcode numbers | **Preserve.** Do not mint new `ET…` labels for historical pieces. |
| New logistics on old labels | Embed + catalog mirror + catalog status ids so scanner/assign/status work immediately after cutover. |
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
| Status history | Live `/barcode/status/` is the current snapshot minimum. When a legacy history/audit source exists, import into append-only barcode logistics activity (Package tracker / B20) **after** barcodes exist, keyed by printed `number` + `barcodeId` + invoice id. |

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
| `barcode_id` | numeric `id` / `legacyBarcodeIds` | Provenance + re-run assist only. |
| `barcode` | `number` + catalog `number` | Printed label; preserve. Also allocate stable `barcodeId`. |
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
5. **Catalog mirror** — upsert `/barcodes` rows for imported printed numbers so
   new assignment/status tooling resolves old labels.
6. **History** — after barcodes exist, import legacy status history into
   append-only activity when the source is available.

## Dry-run checklist (pre-import)

- [ ] Prerequisite order 1–8 complete; missing customer/employee/container/status
      ids listed with counts.
- [ ] Source page coverage: extracted invoice count === planned cutover window /
      `totalCount` for the filter used.
- [ ] No invoice `number` collisions across different legacy ids in the extract.
- [ ] Every barcode row has non-empty printed `number` and `invoice_detail_id`.
- [ ] Every status name resolves in the tenant barcode-status catalog.
- [ ] Piece designations resolve to containers (or are explicitly flagged).
- [ ] History source identified (or explicitly marked “snapshot only”).

## Acceptance checklist (post-import)

- [ ] Every invoice has `legacyInvoiceId`; re-run adds **0** duplicate invoices.
- [ ] Invoice numbers preserved; secondary unique `number` enforced (collisions
      reported, not merged).
- [ ] Sender/receiver resolve by `legacyCustomerId`; unresolved parties = 0 for
      go-live set (or waived list attached).
- [ ] `supervisor` from legacy `driver` when employee exists; **no** `receivedBy`
      dual-write.
- [ ] `createdBy` + `createdAt` preserved when legacy provides them.
- [ ] `dailyRoute` omitted unless an explicit trusted source existed.
- [ ] Detail count/totals match `list_details` (spot-check mixed $0 lines).
- [ ] Every printed barcode preserved; detail `labels` === embedded barcode count.
- [ ] Each piece has stable `barcodeId`; legacy `barcode_id` retained as
      provenance.
- [ ] Catalog mirror exists for each imported printed number (searchable in
      Barcodes / resolvable by scanner).
- [ ] Mixed piece containers preserved (e.g. header `41-25`, piece `92-26`).
- [ ] Mixed statuses preserved (`ALM-NY` + `EN TRANSITO`) with catalog ids.
- [ ] **New-system smoke (required):** scan or lookup an old printed number →
      change status and/or assign RD delivery route (`CONDUCE`) succeeds without
      relabeling.
- [ ] Comments imported when source has rows.
- [ ] If history source exists: Package tracker / activity shows prior status
      transitions for spot-checked barcodes; if not, document snapshot-only.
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
- Each piece has stable `barcodeId`; catalog mirror finds both printed numbers
- Post-import smoke: scanner/assign works on `ET041250465` without relabeling

## Out of scope

- Recreating ExtJS scan payloads (`nstat` / `cstat` / `labelcount` strings).
- Regenerating labels or changing historical printed numbers.
- Inventing NY daily pickup routes or RD delivery routes when legacy has none
  (assign those later with the new barcode tooling on preserved numbers).
- Full payment/document cutover beyond what legacy invoice sync already upserts
  (track those as sibling migrations if needed).
