# Invoice description (Invoice items) migration instructions

Import each Tenares invoice-description row into the tenant invoice-description
catalog for the company cutover.

Source: `GET /api/invoices/list_descriptions_paginated/` (Tenares ExtJS list).  
Target: EMSYS invoice description / `GET|POST /v1/invoice-descriptions`
(`emsys-api`).

Portal model reference: `src/lib/items/types.ts`, adapters in
`src/lib/items/api/items-api.ts` (UI label **Invoice items**, route `/items`).
Business context: `APP_CONTEXT.md` (Invoice items).

These are **optional merchandise shortcuts** used when creating invoices. They
are **not** inventory SKUs (`/inventory/items`) and **not** barcode labels.

## Goals

1. Bring every merchandise catalog row into EMSYS with a **stable numeric `id`**
   matching Tenares, so any historical invoice detail that stored the catalog id
   in `description` still resolves.
2. Upsert safely so re-runs do not duplicate descriptions.
3. Preserve near-duplicate names and typos as separate rows (same as legacy).
4. Exclude fee/surcharge catalog entries that EMSYS handles outside this catalog.

## Prerequisites (import order)

1. **Company / tenant** exists and `x-company-id` is correct for the import job.
2. Deploy the API that accepts optional `id` on `POST /invoice-descriptions`
   (preserve-id upsert): missing id → insert; same trimmed `name` → update
   `price` when authorized; different `name` on that id → **409**. Portal `createItem` sends
   `id` when `ItemFormValues.itemId` is set.
3. Do **not** depend on branches, employees, or users for this catalog. Rows are
   company-scoped only.

Do **not** rewrite historical invoice `invoiceDetails` as part of this job.
Invoice line text already stands alone; catalog import only seeds shortcuts
(and preserves ids for the rare numeric-id-in-`description` legacy pattern the
portal already detects in `normalizeInvoiceLineItems`).

## Identity and upsert key

| Decision | Rule |
| --- | --- |
| **Chosen** | Preserve legacy numeric `id` as EMSYS invoice-description `id`. |
| Write | `POST /v1/invoice-descriptions` with body `{ id, name, price }` (`name` ← trimmed legacy `description`). |
| Re-run | Same POST: upsert by preserved `id`. Never insert a second row for the same legacy id. |
| Collision | API returns **409** if that `id` already has a **different** trimmed `name`. Fail the row and report it; do not silently overwrite. |
| Same ID and trimmed name | An unchanged replay returns **200** with no write. A price change requires `settings:update` and returns **200** after persisting the price. Without that grant it returns **403**. |
| First insert | API returns **201**. |

Report unresolved / colliding ids in the import review before marking the
company complete.

## Required field map

| Legacy (Tenares) | Target (EMSYS) | Rule |
| --- | --- | --- |
| `id` | `id` | Required in import input. Integer from 1 through 65535. Preserve as-is. Omit only for ordinary native creation, which allocates an ID server-side. |
| `description` | `name` | Trim leading/trailing whitespace. Required after trim. Reject empty / whitespace-only in dry-run. |
| `price` | `price` | Number ≥ 0. `null` / missing → `0`. Reject non-finite values. Keep `0` (most legacy rows are zero; price is usually set on the invoice line). |

Portal UI maps API `name` → display `description` and stringifies `id` →
`itemId`. Import writers must send API field names (`name`, `price`), not portal
aliases.

### Defaults for fields not on the legacy list

| EMSYS field | Import rule |
| --- | --- |
| `createdAt` / `updatedAt` | Let the API set on create/update. Do not invent timestamps from this list endpoint. |
| `createdBy` / `updatedBy` | Omit. Do not invent actors. (Portal may show blank; model historically may lack these fields.) |

## Explicit exclusions (do not import as Invoice items)

These legacy rows look like catalog merchandise but are **fee / recharge**
concepts. In EMSYS they belong to **Daily Income → Invoice Surcharge** (and
related journal flows), not the invoice-description catalog.

| Legacy `id` | Legacy `description` | Legacy `price` | Rule |
| --- | --- | --- | --- |
| `22` | `RECHARGE` | `0` | **Skip.** Document in dry-run as excluded surcharge/fee. |
| `27` | `RECARGO` | `50` | **Skip.** Document in dry-run as excluded surcharge/fee. |

Do not create EMSYS invoice-description rows for these ids. If a later invoice
migration needs to represent historical lines that used these descriptions, keep
the **line text** on the invoice detail; do not reintroduce them into this
catalog without a separate product decision.

If additional surcharge-like names appear on later pages, add them to this
exclusion table before go-live rather than importing them silently.

## Near-dupes and typos — keep as separate rows

**Do not merge, rename, or “fix”** near-duplicate or misspelled descriptions.
Legacy staff may pick either string; identity is `id`, not normalized name.

Observed on the first legacy page (illustrative; keep all):

| Legacy `id` | Legacy `description` (as stored; trim only) | Note |
| --- | --- | --- |
| `50` | `ARROZ MANDALAY DE 50 LBS` | Near-dupe of `59` |
| `59` | `ARROZ MANDALAY 50 LBS` | Near-dupe of `50` — **keep both** |
| `65` | `ACEITE AMAZING 2.5 GL` | Related spelling to `70` |
| `70` | `ACEITE AMAZIN 1 GL` | Typo / variant — **keep** |

Dry-run may **list** name-similarity groups for awareness only. Similarity is
not a fail condition and must not trigger auto-merge.

## List API differences (source pagination)

When extracting from Tenares, page through the **full** set:

| Legacy list | Notes |
| --- | --- |
| `GET /api/invoices/list_descriptions_paginated/?page=&start=&limit=` | ExtJS style; sample uses `limit=40`, `totalCount=47`. |
| `_dc=` | Cache buster; ignore. |
| Envelope | `{ success, totalCount, data[] }` each row: `{ id, description, price }` |

Import against the full `totalCount`, not a single page. First page alone is
incomplete (e.g. 40 of 47). Prefer a stable sort (e.g. by `id`) for reproducible
dry-runs.

EMSYS list/search (for verification only):

| EMSYS | Notes |
| --- | --- |
| `GET /v1/invoice-descriptions?page=&limit=&offset=&sort=` | Paginated envelope (`page`, `resultsPerPage`, `total`, `data`). |
| `POST /v1/invoice-descriptions/search` | Nested filters; accepted fields include `id`, `name`, `price`, `createdAt`, `updatedAt`. |

## How invoices use the catalog (context only)

| Concern | Behavior |
| --- | --- |
| Catalog purpose | Optional shortcut: selecting a row fills line description (and default price when > 0). |
| Invoice write | Line details send merchandise **text** (`name` / `description`); catalog id is not required on every PUT. |
| Legacy quirk | Some older invoices stored a numeric catalog id in detail `description`; the portal treats pure-numeric `description` as `itemId`, not display copy. Preserving ids keeps that pattern usable. |

This migration does **not** bulk-edit invoice details.

## Dry-run report (required)

For each company/tenant, produce:

1. Source `totalCount` vs would-be upsert count (after exclusions).
2. Exclusion list with ids (`22`, `27`, …) and reason.
3. Rows with empty `name` after trim, non-finite `price`, or non-positive `id`.
4. Identity collisions (legacy id already bound to a different `name` in EMSYS).
5. Near-dupe / typo **awareness** groups (informational only — do not block).
6. Page coverage proof: extracted row count === `totalCount`.

Stop the company migration for manual reconciliation if required fields fail or
id collisions appear.

## Rehearsal and recovery

1. Freeze the export and record tenant, timestamp, page offsets, count and
   checksum. Validate each ID once, reconcile existing target rows by ID, and
   capture the prior prices for any approved changes. Do not proceed while
   source IDs or target names conflict.
2. POST each approved merchandise row to `/v1/invoice-descriptions`, including
   both explicit `id` and `price` (send `0` when appropriate). Log the source
   ID and HTTP result without storing credentials.
3. Read back with `GET /v1/invoice-descriptions/{id}`. Retry an interrupted
   batch with the same inputs. Stop on **400**, **403** or **409** and review
   the row before resuming. Partial batches can have committed earlier rows.
4. Verify a matching ID with a different name returns **409** without writing,
   an unchanged replay keeps timestamps, and a native POST without `id` can
   still allocate a distinct ID. Confirm a second tenant did not change.
5. For rollback, restore the disposable snapshot or use the manifest to undo
   only the inserted rows and price changes attributable to the rehearsal.
   Keep any native writes outside the import manifest.

## Acceptance checklist

- [ ] Full legacy extract: row count === `totalCount` (all pages).
- [ ] Identity mode: **preserve numeric `id`** (confirmed in go-live log).
- [ ] `RECHARGE` (22) and `RECARGO` (27) **not** present in EMSYS catalog.
- [ ] Near-dupes / typos still present as separate ids (e.g. 50 and 59; 65 and 70).
- [ ] Names trimmed; prices match legacy (including zeros); `RECARGO` exclusion
      does not leave a stray $50 merchandise row under another id.
- [ ] Upsert by `id`; second run adds **0** new rows for the same source set
      (excluding intentional exclusions).
- [ ] Spot-check portal `/items`: list shows imported names; invoice line
      combobox finds common shortcuts (rice, oil, boxes, tanks).
- [ ] Spot-check priced merchandise row if any remain after exclusions (most
      will be `$0.00`).
- [ ] Record in the company go-live log: identity mode (`preserve id`), source
      extract timestamp, `totalCount`, imported count, exclusion ids.

## Example transform

Legacy (Tenares list row):

```json
{
  "price": 0.0,
  "id": 48,
  "description": "ARROZ SARITA DE 50 LBS"
}
```

EMSYS write shape (preserve numeric id):

```json
{
  "id": 48,
  "name": "ARROZ SARITA DE 50 LBS",
  "price": 0
}
```

Legacy exclusion (do **not** write):

```json
{
  "price": 50.0,
  "id": 27,
  "description": "RECARGO"
}
```

## Related follow-ups (not this document)

- Daily Income **Invoice Surcharge** / discount cutover for historical
  `RECHARGE` / `RECARGO` invoice lines (if those lines must be reclassified).
- Invoice detail migration that remaps numeric-id-in-`description` rows using
  the preserved ids (only if a company still needs cleanup).
- Inventory stock catalog (`/inventory/items`) — unrelated; do not seed from
  this list.
