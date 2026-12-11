# Container migration instructions

Import each Tenares shipping-container row into the tenant `containers`
collection for the company cutover.

Source: `GET /api/containers/list/paginated/` (Tenares ExtJS list).

Target: EMSYS container document / `GET|POST|PUT /v1/containers` (`emsys-api`).

Portal model reference: `src/lib/containers/types.ts`, adapters in
`src/lib/containers/api/containers-api.ts`. Business context: `APP_CONTEXT.md`
(Containers).

API contract companion: `docs/backend-handoffs/containers.md` and
`emsys-api` `internal/container`.

## Goals

1. Bring every legacy container into EMSYS with a stable identity so invoices,
   barcodes, deliveries, and daily routes keep resolving the same shipment box.
2. Upsert safely so re-runs do not duplicate containers.
3. Preserve operational counters (`barcodeSequence`, `deliverySequence`) when
   legacy data has already issued piece / delivery numbers.
4. Align field names with the EMSYS contract (`bookingNumber`,
   `transportCompany`, API-composed `name`).

## Prerequisites (import order)

1. **Company / tenant** exists and `x-company-id` is correct for the import job.
2. Prefer importing **containers before** invoice/barcode/delivery cutover so
   those documents can reference the preserved container `id`.
3. Run (or re-run) the tenant container field migration in `emsys-api` after
   bulk load so legacy BSON aliases are promoted and sequences reconciled.

Do **not** invent ITN, customs doc types beyond API defaults, or sequence
counters when legacy evidence is missing — leave sequences at the reconciled
value or `0` and let EMSYS allocate forward.

## Identity and upsert key

Preserve each source container's numeric ID as MongoDB `_id` in a fresh or
reconciled tenant. The API exposes this ID as `id`. Import containers first, then
store the same numeric ID in invoice, barcode, and delivery `container._id`
references. Repeat the offline import by upserting on the same `_id`.

Use a frozen extract and pause day-forward writes and legacy sync during the
transfer. Compare source and target IDs and case-insensitive designations first.
An overlapping ID is safe only when it identifies the same container. Stop for
reconciliation if it belongs to a different container or if any designations
collide. After import, use the API CLI that includes the delivered-barcode
delete guard and run `./bin/emsys-cli db migrate --company <companyObjectID>`.
This installs the unique name index and the catalog and invoice-detail
barcode lookup indexes, and backfills canonical fields.

If IDs cannot be preserved, plan a separate cutover using a durable map keyed by
company, source system, and legacy container ID. Every dependent importer and
ongoing legacy sync must resolve that map before writing references. This guide
rehearses the ID-preserving path.

## Identity code (`name`)

Legacy splits the code into three fields; EMSYS stores one composed `name`.

| Legacy | EMSYS | Rule |
| --- | --- | --- |
| `designation` | `name` | Primary. Example `92-26`. |
| `designation_pre` | *(derived)* | Prefix before `-`. Import may validate `designation === designation_pre + "-" + year`. |
| `year` | *(derived)* | Two-digit year suffix. Do **not** persist separately. |

### Day-forward create (after cutover)

- The client sends the prefix as `namePre` using letters A–Z and digits 0–9.
- API appends the system business-year suffix (`26` from `2026` in the API
  timezone) and stores `name = "{namePre}-{yy}"`.
- The API supplies the year. Duplicate designations return a conflict after the
  tenant name index is installed.
- After create, staff may edit `namePre` and other mutable fields. On pre edit,
  the API keeps the **existing year suffix** from the stored `name` and
  rebuilds `name`. `barcodeSequence` / `deliverySequence` stay server-owned and
  are never client-overwritten on update.

### Historical designation

For the offline import, copy the full legacy designation into `name` so historical
year suffixes survive cutover. The API also accepts a full historical `name` on
create, but it always allocates a new container ID and starts its own counters.
Use the offline import when retaining a legacy ID or existing sequences.

## Required field map

| Legacy (Tenares) | Target (EMSYS) | Rule |
| --- | --- | --- |
| `id` | MongoDB `_id` (API `id`) | Preserve the numeric ID in the offline import. |
| `designation` | `name` | Trim. Required for import. |
| `designation_pre` | validate only | Must match prefix of `name` when both present. |
| `year` | validate only | Must match suffix of `name` when both present. |
| `container_number` | `containerNumber` | Trim; uppercase. |
| `booking_number` | `bookingNumber` | Trim. Required in EMSYS create/update forms. |
| `seal_number` | `sealNumber` (+ `seal` alias) | Trim; keep seal / sealNumber in sync. |
| `trans_company` | `transportCompany` | Trim. Example `PORT-EX`. |
| `broker` | `broker` | Trim; blank string → omit or `""`. |
| `cost` | `cost` | Number. `0` may be stored or omitted. |
| `departure_date` | `departureDate` | Store the business date as a BSON date at UTC midnight. Omit null dates. |
| `arrival_date` | `arrivalDate` | Same as departure. |
| — | `itn` | Not on legacy list. Leave empty unless a richer legacy detail feed exists. |
| — | `barcodeSequence` | See Sequences. |
| — | `deliverySequence` | See Sequences. |
| — | `senderDocType` / `receiverDocType` | API defaults (`SA13-TID`) when omitted. |
| — | `createdAt` / `updatedAt` / actors | Server audit on write; do not invent from the list envelope. |

### Renamed vs legacy EMSYS names

| Prefer (canonical) | Temporary dual-read aliases |
| --- | --- |
| `bookingNumber` | `booking`, `booking_number` |
| `transportCompany` | `company`, `trans_company` |
| `name` | `designation` |
| `containerNumber` | `container_number` |
| `sealNumber` | `seal_number`, `seal` |
| `departureDate` | `departure_date` |
| `arrivalDate` | `arrival_date` |

Write new data with the canonical names. Portal adapters dual-read during
rollout; API migrate promotes BSON aliases.

## Sequences

| Field | Meaning | Import rule |
| --- | --- | --- |
| `barcodeSequence` | Per-container counter used when minting the next merchandise barcode piece for this box | Seed from the highest embedded piece sequence already issued for this container in legacy data. If unknown and no barcodes yet, `0`. Wrong seed → duplicate piece ids / wrong printed numbers. |
| `deliverySequence` | Per-container counter for delivery numbers (e.g. `10-86-26`) | Seed from the highest delivery number sequence for this container. If unknown, `0` / let API reconcile. |

After import, run the API tenant migration to reconcile both counters. If
barcodes were skipped or deleted, a document count is only a lower bound. Retain
the highest issued piece sequence from the source.

Do **not** let portal or import jobs decrement sequences. Updates must preserve
existing counters (API already ignores client sequence overwrites on PUT).

## Example transform

Legacy list row:

```json
{
  "id": 1418,
  "designation": "91-26",
  "designation_pre": "91",
  "year": "26",
  "container_number": "SMLU-850830-9",
  "booking_number": "9339926-A",
  "seal_number": "UL-788994-1",
  "trans_company": "PORT-EX",
  "broker": "",
  "cost": 0.0,
  "departure_date": "2026-12-07",
  "arrival_date": null
}
```

EMSYS document for the offline import:

```json
{
  "_id": 1418,
  "name": "91-26",
  "containerNumber": "SMLU-850830-9",
  "bookingNumber": "9339926-A",
  "sealNumber": "UL-788994-1",
  "transportCompany": "PORT-EX",
  "cost": 0,
  "departureDate": { "$date": "2026-12-07T00:00:00Z" }
}
```

Day-forward create (portal → API):

```json
{
  "namePre": "93",
  "bookingNumber": "9349999-A",
  "containerNumber": "SMLU-850999-0",
  "sealNumber": "UL-788999-0",
  "transportCompany": "PORT-EX",
  "departureDate": "2026-12-15T00:00:00Z"
}
```

API response includes generated `name` (e.g. `93-26`), `id`, audit fields, and
sequence counters.

## Envelope differences

| Legacy list | EMSYS list |
| --- | --- |
| `{ totalCount, data, success }` | `{ data, page, resultsPerPage, total, … }` |
| `page` / `start` / `limit` | `page` / `limit` / `offset` (+ `/containers/search`) |

## Validation checklist (dry-run)

- [ ] Every designation matches the alphanumeric prefix and two-digit year format
- [ ] `designation_pre` + `year` match `designation` when present
- [ ] No duplicate `id` or `name` in the import set
- [ ] `booking_number` present for rows that must be editable in the portal
- [ ] Dates parse; nulls omitted
- [ ] Sequence seeds ≥ max legacy piece / delivery usage per container
- [ ] Target IDs and case-insensitive names checked for collisions before import

## Post-import

1. Spot-check directory: name, container number, booking, transport company, dates.
2. Confirm invoice / barcode / delivery references resolve by container id.
3. Create one new container from the portal with only `namePre` and confirm the
   API year suffix.
4. Edit `namePre` on that container; confirm year suffix is unchanged and
   sequences are unchanged.
5. Rerun the container field migration and confirm it changes zero records.
6. Verify the next issued barcode and delivery sequences advance beyond their
   historical values. Confirm the next new container ID exceeds the imported IDs.

7. Rehearse the deletion guard in the disposable tenant. Put a delivered label
   after the first catalog page and retain the previous designation on its
   barcode snapshot. Verify Portal finds it by container ID. Simulate a failed
   or incomplete catalog page and confirm deletion stays disabled. Verify
   EMSYS API returns `409 Conflict` for a delivered piece in the catalog or
   embedded invoice details.

See the [API container operations guide](https://github.com/embarques/emsys-api/blob/f79169b9e62851cea40757c90a6fef18e635214e/docs/operations/containers-name-pre-booking.md#delete)
for the server-side guard and index rollout.

## Out of scope

- Rebuilding barcode catalogs or reprinting labels
- Changing delivery route history
- Backfilling ITN / customs extras without a legacy source
- Portal-only UX polish unrelated to the contract
