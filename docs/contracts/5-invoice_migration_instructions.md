# Invoice migration and Portal acceptance

Use this guide to rehearse and verify Tenares invoices in EMSYS. The [API runbook](https://github.com/embarques/emsys-api/blob/dev/docs/contracts/invoice-legacy-migration.md) covers the sync contract, migration order, and source exports required for historical cutover.

## Choose the scope

The live bridge pulls recent non-void invoice headers, detail and barcode snapshots derived from the barcode-status feed, and selected invoice-linked journals. It covers the past calendar month through today in the server's local timezone. A successful preview or sync cannot establish historical completeness. For a full cutover, use frozen exports and record the approved date, state and resource coverage before running any writes.

| Resource | Source to reconcile |
| --- | --- |
| Invoice headers | `/api/invoice/list_paginated/` or the full source export. Check totals, invoice date, paid status, parties and the recorded digitizer. |
| Detail lines and labels | Full legacy details or `vwinvoice_details_api` / `invoicedetails`, plus the piece-level barcode feed. The bridge derives lines from barcode rows. Zero-label lines, omitted prices, explicit zeros and source detail timestamps need separate reconciliation. |
| Comments | MongoDB `comments`, linked by the source invoice ID. No comment-history import is included in this bridge. |
| Payments and invoices | Complete source journals, accounts and transaction types. Compare every accounted-for currency and rate with invoice totals. The invoice-info projection can omit bank-account postings. Never replay payment or loan-create operations to reconstruct imported history. |
| Documents | Profile, bucket, key, size, object bytes and checksum. Verify each migrated file actually opens. |
| Tracking and activity | Source package tracking and activity collections, with their respective catalog, actor and typed reference mappings. Current barcode status alone provides no historical sequence. |

## Prepare a non-production tenant

1. Create a disposable tenant with the required branches, users, customer and employee maps, container IDs/designations, and barcode status catalog. Follow the [container migration guide](./container_migration_instructions.md) before migrating linked invoices and pieces. Verify the unique invoice-number index. The optional [invoice-description catalog](./invoice_description_migration_instructions.md) can be imported independently.
2. Freeze and inventory the source. Record window, timezone, filters, counts, totals, explicit exclusions, and checksum. Scan for duplicate invoice IDs or numbers, duplicate printed barcodes, and unmapped people, containers or statuses.
3. Verify the importing operator's branch and the tenant’s legacy sync flag. The API requires the selected company header, a Firebase Bearer credential and invoice open permission plus the named `canSyncLegacyInvoices` grant. The preview, `GET /v1/invoices/legacy-sync/preview`, counts recent headers. Use the API runbook for pagination, retry and partial-commit handling.
4. Confirm canonical ownership before enabling staff writes. Legacy `driver` supplies the invoice supervisor snapshot; legacy digitizer supplies `createdBy`. The calling user’s branch is used by the bridge. Where people or branches have been remapped, reconcile the recorded snapshots or use an approved crosswalk during the historical import. Keep the native `dailyRoute` optional. New writes use `supervisor` and omit `receivedBy`.

## Field-level reconciliation

| Legacy field | EMSYS readback |
| --- | --- |
| Invoice `id`, `number` | Persisted `legacyInvoiceId` and canonical invoice ObjectID in the crosswalk, original `number` in Portal. Verify the legacy key through the operator's export, since it is not exposed on the invoice response. |
| `invoice_date`, `paid_status`, `paid_region` | Invoice `date`, `paidStatus`, `paidRegion`. Confirm the business day and missing-value treatment. |
| `subtotal`, `discount`, `amount_paid`, `amount_due` | `cost`, `discount`, `payment`, `balance`. Match the signed-off header snapshot and reconcile the journal history separately. |
| Detail ID and `invoice_detail_id` | Original join key with a stable EMSYS detail ObjectID and parent invoice link. For historical cutover, verify complete line text, quantity, price and amount from the authoritative detail source. |
| `barcode`, `barcode_id` | Exact printed barcode number and source provenance. The detail and catalog share a stable ObjectID `barcodeId`; the catalog allocates its own numeric row ID. |
| Piece `designation` or `container_id` and `status` | Canonical tenant container and status snapshots for that piece. Compare independently of header container. |

## Verify the import in Portal

| Area | Readback and expected result |
| --- | --- |
| Invoices | Search by the original invoice number. Check the original invoice ID against the crosswalk, sender/receiver and addresses, branch, supervisor, digitizer, created time and totals. Confirm different legacy IDs never silently merge under one invoice number. |
| Invoice Items | Open the historical invoice and compare detail text, amounts, quantities and labels to the full detail export. For native entry, use the optional merchandise shortcut picker and confirm selection does not rewrite old lines. |
| Barcodes directory and scanner | Find each printed number unchanged. Confirm the invoice-owned piece and the catalog row share `barcodeId` and the same invoice reference. For mixed-container invoices, compare each piece independently from the header. |
| Post-cutover logistics | With an authorized test operator, scan an original printed label, change status and/or assign it to a disposable RD delivery route where eligible. Verify invoice and catalog readback. Confirm a user without the corresponding grant is denied. Exercise delivery completion when it falls within the tenant’s cutover scope. |
| Payments and history | Reconcile the header and journal transactions without re-applying money. For each required historical resource, read back a separately migrated example and link its matching source record. |
| Repeat | Re-run the same source batch in the disposable tenant. Verify no duplicate invoices, detail IDs, printed pieces, catalog rows or financial entries and that stable ObjectIDs still match. Compare an untouched control tenant. |

A useful mixed-container rehearsal has an invoice header in `41-25`, with one original label in `41-25` / `ALM-NY` and a second in `92-26` / `EN TRANSITO`. Test a name-only piece designation and a piece with an explicit container ID. When a piece has no container evidence, the bridge falls back to the header container.

### Payment readback

1. Rehearse an open invoice with a discount and a fully paid invoice. Record
   the legacy amounts paid and due, the API header and `paymentSummary`, and
   the Portal's posted balance.
2. Compare receipts awaiting clearance separately using journal evidence.
   Confirm they affect the expected balance after clearance while the posted
   balance waits for settlement.
3. On API versions that omit `paymentSummary`, Portal uses the balance derived
   from charges, discounts and posted payments when it differs from the
   header. Investigate discrepancies before signoff and keep the source
   figures and reconciliation in the manifest.

## Signoff

Keep a manifest with source and target counts by resource, source-to-target identities, rejected records, financial reconciliation totals, test evidence and recovery point. Record which histories are pending and who owns each import. Only sign off on the demonstrated scope. Remove the rehearsal tenant or restore its snapshot, and disable the legacy bridge before live staff operations start in EMSYS.
