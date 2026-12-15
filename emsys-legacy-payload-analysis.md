# Legacy loans and invoice payload analysis

**Analysis date:** December 9, 2026  
**Purpose:** Document legacy payloads and storage relationships, assess current import coverage, and identify the evidence required for a complete migration.

## 1. Scope, evidence, and limitations

This is a source-code analysis, not an audit of populated databases. No legacy binaries were run, no imports were executed, and no databases or object-storage buckets were contacted for this report.

Reviewed sources:

- `emsys-api/archive/pkg`: legacy routes, request/response DTOs, MongoDB models, PostgreSQL models, accounting/invoice write paths, and object-storage operations.
- `emsys-api_v1_original_code` and `emsys-api_v2`: both report revision `76ebd70801c44e9f36a7a7812c078b622d1048b7`. The inspected invoice model and the original-code copies of the invoice/journal services, invoice/accounting DTOs, package-tracking model, and file controller match the archive copies.
- Active `emsys-api`: revision `96eeac8972eb81f9b069d7bd5073ba4474ffabd8`.
- `tools/packages/pg2mongo`: revision `27f8c4d9baeb3b961e20c530b0af781ad2a1f64d`.

Three different contracts must be kept separate:

1. Legacy HTTP request/response JSON.
2. Legacy MongoDB BSON documents and PostgreSQL source rows.
3. Current EMSYS API storage and financial lifecycle rules.

An HTTP `id` often becomes BSON `_id`. Numeric legacy IDs, ObjectIDs, and string references are not interchangeable. Examples below are synthetic illustrations of the inspected fields, not captured customer payloads or proof that every legacy handler accepts them successfully.

## 2. Executive findings

| Area                   | Legacy representation                                                            | Current pg2mongo coverage                                                                |
| ---------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Loans                  | `journals` entries of type `LOAN` / `LOAN-PAYMENT`, plus employee balance fields | No individual loan or repayment import                                                   |
| Invoice comments       | Separate `comments` collection, linked by string `recordID`                      | No invoice-comment import                                                                |
| Invoice line items     | `invoicedetails`; invoice holds references; barcodes embedded in details         | Imported into `invoice_details`, with invoice links and barcode records                  |
| Invoice payments       | Double-entry `journals`, not an embedded payments array                          | Partial: selected invoice-linked journal transactions                                    |
| Invoice documents      | Objects in S3-compatible storage, discovered by key prefix                       | No document/object migration                                                             |
| Barcode statuses       | `barcodestatuses` catalog and current status on embedded barcodes                | Current barcode status copied; legacy catalog/transition history not separately imported |
| Package tracker        | `packagesTracking` event collection, plus distinct tracking activity logs        | No tracking-event import                                                                 |
| Invoice activity       | `activitylogs`, with different log types and inconsistent reference conventions  | No historical activity-log transfer                                                      |
| Daily closeouts        | `income_statement` PostgreSQL rows → `income_statements`                         | Imported                                                                                 |
| Daily income snapshots | Derived current reporting records                                                | Not imported or rebuilt                                                                  |

**Main conclusion:** Importing invoices, details, and balances does not migrate the full invoice workspace or the employee loan ledger. A PostgreSQL-only migration also cannot recover Mongo-only comments/tracking/activity or object-storage files without additional source exports.

The importer's own [fresh-tenant scope notes](/Users/hectorm/Workspace/tools/packages/pg2mongo/FRESH_TENANT.md:9) explicitly exclude loans and other accounting categories. Its [transfer sequence](/Users/hectorm/Workspace/tools/packages/pg2mongo/pg2mongo/transfer/all.py:98) and [backfill implementation](/Users/hectorm/Workspace/tools/packages/pg2mongo/pg2mongo/transfer/backfill.py:285) confirm the implemented coverage.

## 3. Loans and loan repayments

### 3.1 Legacy endpoints and request payload

Loans use the generic accounting journal endpoint:

- `POST /accounting/journal`
- `transactionType: "LOAN"` to issue a loan.
- `transactionType: "LOAN-PAYMENT"` to record repayment.

These are route suffixes registered by the legacy application, not current `/v1/loans` payloads.

The shared request DTO includes:

| Field                | Legacy type / behavior                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------- |
| `date`               | String; journal constructor parses `MM-DD-YYYY`                                              |
| `refNumber`          | String accepted by DTO; not copied by the inspected `CreateJournalObj` constructor           |
| `amount`             | `float64`                                                                                    |
| `currency`           | String; constructor treats `PESO` specially                                                  |
| `rate`               | `float64`; `PESO` amounts are divided by a positive rate                                     |
| `paymentMethod`      | `{id: uint8, name: string}`                                                                  |
| `transactionType`    | `LOAN` or `LOAN-PAYMENT` within the shared transaction enum                                  |
| `incomeStatementId`  | Required `uint32` closeout reference                                                         |
| `employee`           | Numeric-ID/name reference                                                                    |
| `sourceAccount`      | Account reference with `id`, `name`, `displayName`, `type`, and optional debit/credit fields |
| `description`        | String                                                                                       |
| `invoice`, `account` | Also exist in the shared DTO; there is no dedicated legacy `loanId` field                    |

Illustrative loan request:

```json
{
  "date": "12-09-2026",
  "amount": 100,
  "currency": "DOLLAR",
  "rate": 1,
  "paymentMethod": { "id": 1, "name": "CASH" },
  "transactionType": "LOAN",
  "incomeStatementId": 101,
  "employee": { "id": 12, "name": "Example employee" },
  "sourceAccount": { "id": 1, "name": "CASH ON HAND", "type": "ASSET" },
  "description": "Employee advance"
}
```

Sources: [request DTO](/Users/hectorm/Workspace/emsys-api/archive/pkg/dtos/accounting_response.go:101), [journal constructor](/Users/hectorm/Workspace/emsys-api/archive/pkg/dtos/accounting_response.go:411), [transaction-specific authorization](/Users/hectorm/Workspace/emsys-api/archive/pkg/controllers/v1/accounting_controller.go:863).

### 3.2 Stored journal shape and accounting effects

The resulting legacy `journals` document contains:

- ObjectID `_id`.
- `date`, `createdAt`, `updatedAt`.
- `description`, `transactionType`, `transactionAmount`, `currency`, `rate`.
- Numeric embedded references such as `incomeStatement._id`, `employee._id`, `user._id`.
- `paymentMethod` and an `accounts` array containing debit/credit lines.
- Optional invoice/customer references and legacy transaction fields from the broader journal model.

For `LOAN`:

- Debit fixed legacy account **5**, `Loan Receivable`.
- Credit the selected source account.
- Increment employee `totalLoanGiven` and `loanAmountOwed`.

For `LOAN-PAYMENT`:

- Debit the selected source account.
- Credit fixed legacy account **5**, `Loan Receivable`.
- Increment the employee repayment accumulator and decrement `loanAmountOwed`.

Journal insertion, employee balance update, and associated activity insertion are performed inside the service's transaction.

Source: [AddLoan](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/journal_service.go:1100).

### 3.3 Employee-level balances and source defects

The employee model has:

```text
totalLoanGiven: number
totalPaymentReceived: number
loanAmountOwed: number
loanBalanceUpdated: datetime
```

Observed issues requiring reconciliation:

- The repayment write uses **`TotalPaymentReceived`**, while the BSON model reads **`totalPaymentReceived`**. MongoDB treats these as different fields. Existing data must be checked for both; the display model alone is insufficient evidence of repayments.
- No per-loan identifier or repayment-allocation relationship exists in the inspected loan request/journal model. The system tracks the employee's aggregate debt.
- The shared journal constructor normalizes `PESO` amounts. Importing an already-normalized amount and converting it again would distort balances.
- Loan activity uses `document.ID.Hex()` before the inserted journal ID is assigned. The insertion helper does not replace that log reference, so some loan activity may carry the zero ObjectID string rather than a resolvable journal ID.
- `refNumber` exists in the request DTO but is not assigned in the inspected constructor. The request schema is therefore not proof that this value was stored.
- The PostgreSQL employee model exposes `loan_balance`, but that is not a complete origination/repayment ledger or proof of per-loan allocation.

Sources: [employee fields](/Users/hectorm/Workspace/emsys-api/archive/pkg/models/employee_model.go:11), [loan writes](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/journal_service.go:1129), [insertion helper](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/database_service.go:635), [PostgreSQL employee model](/Users/hectorm/Workspace/emsys-api/archive/pkg/models/postgres/employee.go).

### 3.4 Current target and import gap

The current API has explicit `loans` and `loan_transactions`. Transactions contain `loanId`, `journalEntryId`, employee/branch/closeout references, type, amount, accounts, dates, and audit fields. Current loan `paidAmount` and `balance` are not directly persisted by the inspected `Loan` BSON model.

The importer does not create these records. Copying `income_statements.summaryTotal.loans` only transfers an aggregate total.

**Required decision:** Establish whether historical repayment allocation is available in an additional source. If it is not, do not invent links between employee-level repayments and individual loan originations. An explicitly reviewed allocation rule or opening-balance migration is needed.

Sources: [current loan model](/Users/hectorm/Workspace/emsys-api/internal/loan/model.go:21), [closeout aggregate builder](/Users/hectorm/Workspace/tools/packages/pg2mongo/pg2mongo/builders/income_statement_build.py:54).

## 4. Invoice comments

### 4.1 HTTP payload

Legacy endpoint: `POST /invoice/comment`.

```json
{
  "invoiceId": "507f1f77bcf86cd799439011",
  "invoiceNumber": "INV-EXAMPLE",
  "description": "Example invoice note"
}
```

All three fields are marked required. The service supplies the actor and timestamp.

### 4.2 Storage and response

Collection: **`comments`**.

```text
_id: ObjectId
description: string
user: {_id: numeric user ID, userName: string}
collectionName: "invoices"
recordID: invoice ObjectID encoded as a string
createdAt: datetime
amount: optional number in the generic Comment model
```

The HTTP comment response contains only `description`, `date`, and `userName`. It omits the comment ID and relation fields, so it is a lossy export source compared with the collection.

Adding a comment also creates an `invoice-log` activity record with `collectionName: comments`. The caller initially supplies the invoice ID as `recordID`, but `AddToCollection` overwrites it with the inserted comment ID using string formatting. That stored reference is therefore not reliably the invoice ID, and its representation is not explicitly normalized with `Hex()`. The invoice-info query may consequently miss the comment-added activity even though the comment itself remains linked correctly.

### 4.3 Migration mapping

The active API stores invoice notes in `invoices.comments[]`, with `id`, `description`, `createdAt`, and `createdBy`.

A migration needs stable source comment identity, invoice-ID mapping, actor mapping, chronological ordering, and preservation of the original timestamp. Invoice comments must not be confused with pickup/appointment comments, which the importer handles separately.

**Coverage:** No invoice-comment transfer was found in pg2mongo.

Sources: [comment DTO](/Users/hectorm/Workspace/emsys-api/archive/pkg/dtos/invoice_response.go:70), [stored model](/Users/hectorm/Workspace/emsys-api/archive/pkg/models/comment_model.go:10), [comment writer](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/invoice_service.go:1930), [generic insert/log helper](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/database_service.go:571), [current comment shape](/Users/hectorm/Workspace/emsys-api/internal/invoice/model.go:158).

## 5. Invoice line items and labels

### 5.1 Request shape

Line items are passed in the parent invoice's `invoiceDetails` array:

```json
{
  "invoiceDetails": [
    {
      "id": "507f191e810c19729de860ea",
      "name": "Example package",
      "quantity": 2,
      "labels": 2,
      "price": 25,
      "total": 50,
      "barcodes": [],
      "modified": true
    }
  ]
}
```

This is an excerpt, not a complete invoice-create request. Legacy `quantity` and `labels` are `uint8`; prices/totals are `float64`. `modified` is a request field, not a field on the stored detail model.

### 5.2 MongoDB storage

- Legacy collection: **`invoicedetails`**.
- Detail `_id`: ObjectID.
- Historical detail identity: BSON `oldID`; the legacy model exposes it as JSON `old_id`.
- `invoice`: embedded parent reference.
- `name`, `quantity`, `labels`, `price`, `total`, `createdAt`, `updatedAt`.
- `barcodes[]`: embedded label snapshots.
- Parent `invoices.invoiceDetails[]` stores detail references; read aggregations resolve them to full detail objects.

Each embedded barcode can contain:

```text
_id: uint32
number: string
status: {_id: uint8, name: string, prevStatus?: string}
container: numeric-ID snapshot
delivery: numeric-ID snapshot
createdAt: datetime
updatedAt: datetime
scanDate: datetime
```

### 5.3 PostgreSQL and current importer

The PostgreSQL detail model uses `invoice_id`, `description`, `quantity`, `labels`, `price`, `amount`, and barcode-related columns. The importer reads `vwinvoice_details_api`.

The tools builder maps:

- `description` → `name`.
- `amount` → `total`.
- Source detail ID → `oldID` and `legacyDetailId`.
- Parent invoice → canonical target ObjectID reference.
- Detail records → **`invoice_details`**.
- Barcode state → both embedded barcode data and the separate **`barcodes`** collection.

It preserves existing target identities on repeat imports and writes detail/barcode changes inside the parent invoice transaction. New detail timestamps default to import time unless an existing imported detail supplies a retained `createdAt`; the builder does not establish original source detail creation time from its mapped fields.

**Coverage:** Implemented for the importer's included invoices. This does not prove completeness across excluded/voided/pending invoices or dates outside the selected import window.

Sources: [detail request DTO](/Users/hectorm/Workspace/emsys-api/archive/pkg/dtos/invoice_response.go:29), [detail/barcode storage models](/Users/hectorm/Workspace/emsys-api/archive/pkg/models/invoice_detail_model.go:15), [PostgreSQL detail model](/Users/hectorm/Workspace/emsys-api/archive/pkg/models/postgres/InvoiceDetail.go), [current import builder](/Users/hectorm/Workspace/tools/packages/pg2mongo/pg2mongo/builders/invoice_detail_build.py:38).

## 6. Invoice payments

### 6.1 Request and storage

There are two distinct legacy request paths:

1. `POST /accounting/journal` uses `JournalEntryRequestBody`. Relevant fields are `date`, `amount`, `paymentMethod`, `transactionType`, `incomeStatementId`, `invoice`, `currency`, `rate`, `refNumber`, and `description`.
2. `POST /accounting/invoice/payment/` binds `InvoicePaymentRequestBody`, with `id`, required `incomeStatementId`, required `date`, required `number`, required `paymentMethod`, `cost`, and `amount`.

The second handler reads `c.Param("invoiceId")`, but the registered route has no `:invoiceId` segment. Its service then tries to load an invoice using that parameter. This is a concrete route/handler mismatch; the DTO's `id` field is not used to fill the parameter in the inspected handler. The two payment payloads must not be treated as interchangeable.

Payments are journal transactions, not an authoritative embedded `payments[]` ledger on the invoice. The invoice stores cumulative `payment`, `balance`, `discount`, `surcharge`, and payment-status fields.

The invoice-info payment response defines:

```text
id, invoice, date, description, paymentMethod, refNumber,
amount, balance, currency, rate, employeeName, userName
```

However, the response constructor does not populate every defined field, and the query projection also omits some of them. A declared response field is not evidence that usable historical values were returned.

### 6.2 Write behavior

For an existing invoice, the journal-based `AddInvoicePayment` path:

1. Builds a journal.
2. Debits cash account 1 and credits receivable account 2.
3. Increments invoice `payment`.
4. Sets `balance = cost - (payment + discount)` in that path.
5. Sets paid status to `CLOSED` when the balance is zero.
6. Stores a journal activity entry, using the invoice ID for the activity's `recordID`.

The new-invoice branch chooses cash or the branch's default bank account and also records receivables and sales. These code paths are not proof that every historical transaction used the same ledger accounts or balance formula.

The separate `RegisterInvoicePayment` service uses `payment += amount` and `balance -= amount`, and calls `AddInvoicePayment2`. Its invoice-update helper is invoked without the transaction session argument, so its apparent surrounding transaction must not be assumed to provide atomicity for every write. This is another reason to reconstruct historical data from persisted evidence rather than replay this endpoint.

### 6.3 Export and migration hazards

- `GetInvoiceInfo` unwinds journal accounts and filters **`accounts._id == 1`**. Its returned payment list is not a complete ledger export when payment postings use other bank accounts.
- The payment response `amount` is derived from the selected account's debit, not simply from any arbitrary journal line.
- Existing invoice totals already incorporate historical payments. Replaying payment-create endpoints after importing those totals would apply the financial effects twice.
- Legacy account numbers are not automatic mappings to the current chart.
- Bank clearing, settlement, reconciliation, and invoice-application evidence must come from source records; they cannot be inferred from the existence of a payment or a paid invoice.

### 6.4 Current importer coverage

`JOURNALS_BY_INVOICE_SQL` reads `vwgeneral_journal` with:

- `transaction_type_id IN (2, 3, 4, 8)`.
- Non-void, completed parent invoices.
- `account_chart_id != 19`.
- The selected parent-invoice modification window.

It groups source rows by `transaction_id`, requires balanced transactions, and upserts them with source identity such as `pg2mongo / journal-transaction:<id>`. The backfill also uses this journal SQL.

**Coverage:** Partial invoice-linked accounting history. It excludes standalone journals and does not establish full payment or loan coverage. The symbolic meaning of every numeric source transaction-type ID requires the source catalog; this report does not guess it.

Sources: [dedicated payment handler](/Users/hectorm/Workspace/emsys-api/archive/pkg/controllers/v1/accounting_controller.go:801), [dedicated payment service](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/invoice_service.go:1257), [journal-based payment service](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/journal_service.go:534), [invoice-info payment query](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/invoice_service.go:1826), [payment response constructor](/Users/hectorm/Workspace/emsys-api/archive/pkg/dtos/accounting_response.go:348), [current journal source SQL](/Users/hectorm/Workspace/tools/packages/pg2mongo/pg2mongo/builders/journal_sync.py:14), [transaction grouping](/Users/hectorm/Workspace/tools/packages/pg2mongo/pg2mongo/builders/journal_build.py:61).

## 7. Invoice documents and attachments

### 7.1 HTTP operations

Legacy file routes:

- `POST /file`: multipart form upload with `invoice`, `container`, and `file`.
- `GET /files?container=...&invoice=...`: list objects for the invoice prefix.
- `POST /files/delete`: removal operation using form fields.
- `POST /files/rename`: rename operation.

Storage settings are taken from the user's branch configuration. This flow is separate from the invoice model and its line items.

### 7.2 Object identity and response payload

The object key is assembled as:

```text
{bucketFolder}/{containerName}/{invoiceNumber}/{filename}
```

Listing is prefix-based. Returned file metadata has:

```json
{
  "id": "generated-response-uuid",
  "name": "example.pdf",
  "fullPath": "folder/container/INV-EXAMPLE/example.pdf",
  "size": 12345,
  "url": "temporary-presigned-url",
  "mimeType": "application/pdf"
}
```

The DTO creates a new UUID when constructing the response, including during listing. **That response ID is not a durable source document identity.** The durable source coordinates are the storage context, bucket, and object key. Presigned URLs expire and must not become the permanent migrated key.

### 7.3 Current target and import gap

The current `invoice_documents` model stores an invoice ObjectID, document ObjectID, storage key/bucket, names, MIME type, size, version/deletion state, audit information, and optional delivery/barcode relationships.

Migration requires an object inventory plus an unambiguous mapping from the source container/invoice key components to the target invoice. Duplicate invoice numbers, renamed containers, shared bucket layouts, and prefix collisions must be resolved using source evidence. Preserve object bytes or explicitly retain accessible source storage; inserting metadata alone does not transfer a file.

**Coverage:** No document metadata transfer or object-copy workflow was found in pg2mongo.

Sources: [file routes](/Users/hectorm/Workspace/emsys-api/archive/pkg/routes/v1/files_route.go), [multipart upload handler](/Users/hectorm/Workspace/emsys-api/archive/pkg/controllers/v1/files_controller.go:82), [object listing/key construction](/Users/hectorm/Workspace/emsys-api/archive/pkg/s3client/digitalocean/s3Client.go:226), [response UUID generation](/Users/hectorm/Workspace/emsys-api/archive/pkg/dtos/file_response.go:16), [current document model](/Users/hectorm/Workspace/emsys-api/internal/invoice_document/model.go:29).

## 8. Barcode status catalogs, current state, and update payloads

### 8.1 Distinct catalogs

The legacy code exposes two different catalogs:

| Legacy collection | Model                                               | Endpoint suffix                    |
| ----------------- | --------------------------------------------------- | ---------------------------------- |
| `barcodestatuses` | `BarcodeStatus`: numeric `id`, `name`, `prevStatus` | `/invoice/detail/barcode/statuses` |
| `packageStatus`   | `TrackingStatus`: numeric `id`, `name`              | `/invoice/package/status`          |

The `TrackingStatus` model's comments show a conceptual warehouse/transit/delivery sequence. They do not establish the exact IDs/names in every deployed catalog. Do not substitute current seed values without comparing the actual legacy catalog.

### 8.2 Update payload

Legacy route: `PUT /invoice/detail/barcode`.

```text
action: "change-status" | "transfer-pkgs" | "delivery-pkgs"
barcodes[]:
  number
  currentStatus: {id, name, prevStatus?}
  nextStatus: {id, name, prevStatus?}
  prevStatus: string
  container: reference
  delivery: reference
  invoice: {id, number}
status: target status object
container: target container reference
delivery: target delivery reference
```

Write effects:

- `change-status`: updates the matching embedded barcode's status.
- `transfer-pkgs`: updates its container.
- `delivery-pkgs`: updates its delivery and status.
- Successful changes create `tracking-log` rows in `activitylogs`.

The inspected legacy service checks allowed predecessors using substring matching against request-supplied status data. That behavior is a legacy implementation detail, not a validation rule to copy into a new importer. Read persisted state and map known status identities explicitly.

### 8.3 Coverage

The importer copies barcode ID/number, current status ID/name, container, delivery, and scan date from the source view. It does not separately transfer the legacy status catalogs, their predecessor configuration, or the event-by-event transition history.

**Important distinction:** A final `ENTREGADO`-like state, if present in source data, is not proof of the dates/actors of all earlier movements.

Sources: [status model](/Users/hectorm/Workspace/emsys-api/archive/pkg/models/barcode_status_model.go), [separate tracking catalog](/Users/hectorm/Workspace/emsys-api/archive/pkg/models/tracking_status_model.go), [update DTO](/Users/hectorm/Workspace/emsys-api/archive/pkg/dtos/invoice_response.go:76), [status update service](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/invoice_service.go:1963), [barcode import mapping](/Users/hectorm/Workspace/tools/packages/pg2mongo/pg2mongo/builders/invoice_detail_build.py:62).

## 9. Package tracker

### 9.1 Stored event payload

Collection: **`packagesTracking`**.

```text
_id: ObjectId
date: datetime
barcode: string
status: {_id: numeric status ID, name, prevStatus?}
lastStatus: {_id: numeric status ID, name, prevStatus?}
description: optional string
invoiceDetail: optional detail object/reference
```

Legacy route: `GET /invoice/package/tracking/:barcode`.

The query filters by barcode, sorts by `date` ascending, and projects only `_id`, `date`, `barcode`, `status`, and `lastStatus`. Consequently, exporting through this route omits stored `description` and `invoiceDetail` even if those fields exist in the collection.

### 9.2 Missing producer and migration implications

Only the read reference to `packagesTracking` was found in the inspected archive Go/Python/SQL/shell sources. No writer was found. Meanwhile, barcode-update operations write `activitylogs` tracking entries rather than this event collection.

Possible producers outside the inspected code cannot be identified from these models alone. The collection may be populated externally or may be partially unused; source data must establish which.

**Coverage:** No package-tracking event importer exists in the reviewed tools code.

Before mapping events, obtain their actual source export, identify status semantics, resolve barcode/detail identity, preserve event IDs/dates, and check for overlap with tracking logs. Do not fabricate a full timeline from current barcode status or automatically count the two histories as distinct movements.

Sources: [stored event model](/Users/hectorm/Workspace/emsys-api/archive/pkg/models/package_tracking_model.go:9), [read query/projection](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/invoice_service.go:413).

## 10. Invoice activity and logs

### 10.1 Stored payload

Collection: **`activitylogs`**.

```text
_id: ObjectId
description: string
type: "invoice-log" | "journal-log" | "tracking-log" | other legacy values
user: numeric-ID/userName snapshot
amount: optional number
collectionName: string
recordID: string
incomeStatementID: optional uint32
createdAt: datetime
```

The display DTO returns `id`, `description`, `date`, `userName`, and `amount`, dropping several fields needed to understand event identity and relationships.

### 10.2 Important reference inconsistencies

The code demonstrates several combinations:

| Event                   | `collectionName`                          | `recordID` meaning                                                                                 |
| ----------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Invoice creation/edit   | `invoices` in the inspected invoice paths | Invoice ObjectID string                                                                            |
| Invoice comment added   | `comments`                                | Caller supplies invoice ID, but generic insert helper overwrites it with inserted comment identity |
| Barcode movement        | `invoicedetails`                          | Invoice ObjectID string, not detail ID                                                             |
| Invoice payment journal | `journals`                                | Invoice ObjectID string                                                                            |
| Loan journal creation   | `journals`                                | Intended journal relationship; may contain zero ID due to insertion order                          |

Therefore, filtering by `collectionName == "invoices"` would lose legitimate invoice history. Conversely, treating every `recordID` as a document in `collectionName` would mislink records.

### 10.3 Invoice-info response is incomplete as an export

`GET /invoice/info/:invoiceId` builds:

```text
payments[]
invoiceLogs[]
trackingLogs[]
comments[]
```

It reads activities by `recordID`, but partitions only `invoice-log` and `tracking-log` into those displayed arrays. `journal-log` events are not included in either array. Thus, the endpoint does not return all invoice-associated financial activity even when the underlying activity records exist.

### 10.4 Current target and import gap

The active `activity_log` schema uses fields such as `action`, `eventType`, `collection`, typed `documentId`, `userId`, actor snapshot, `description`, and `createdAt`. Legacy free-text events do not automatically supply a trustworthy current action or structured financial before/after history.

Migration should preserve provenance and historical descriptions, map references deliberately, and avoid presenting old free-text events as newly executed transactions or verified current audit evidence. The legacy generic `amount` field has no direct field of the same name in the inspected base `ActivityLog` struct; retain such information only through an explicit supported mapping.

**Coverage:** The importer defines/initializes `activity_log`, but no transfer step for the historical `activitylogs` rows was found. Creating an empty collection is not an activity migration.

Sources: [legacy log model](/Users/hectorm/Workspace/emsys-api/archive/pkg/models/log_model.go:10), [invoice-info partitioning](/Users/hectorm/Workspace/emsys-api/archive/pkg/services/invoice_service.go:1862), [display DTO](/Users/hectorm/Workspace/emsys-api/archive/pkg/dtos/company_response.go:32), [current activity model](/Users/hectorm/Workspace/emsys-api/internal/database/activity_log.go:81), [importer collection constants](/Users/hectorm/Workspace/tools/packages/pg2mongo/pg2mongo/collections.py).

## 11. Cross-cutting compatibility findings

1. **Legacy JSON and BSON differ.** Examples include `id` vs `_id`, detail `old_id` vs `oldID`, and string activity `recordID` vs a typed target document ID.
2. **Legacy dates are inconsistent.** The normal invoice and journal DTO constructors parse `MM-DD-YYYY`; a separate invoice model JSON unmarshaller parses `YYYY-MM-DD`. Use the actual handler path and source representation rather than assuming one format applies everywhere.
3. **Legacy numeric money uses floating-point fields.** Preserve source values/currency/rate evidence and define conversion/rounding against the current financial contract. Do not normalize twice or infer historical rates.
4. **Legacy API response envelopes differ.** They use `status`, `action`, `message`, `response`, `duration`, and pagination fields, rather than the current `success/message/data/error` envelope.
5. **Omitted is not always zero.** Many legacy BSON fields use `omitempty`, including numeric amounts and booleans. Source rows/documents must be inspected before assigning missing-value meaning.
6. **Do not replay financial mutations to reconstruct history.** Imported balances and historical journal lines must be reconciled atomically; invoking payment/loan-create endpoints can duplicate financial effects or assign history to today's closeout.
7. **Do not synthesize lifecycle evidence.** A closed invoice or a historical receipt does not establish current reconciliation, bank clearing, approval, or receipt-allocation facts.
8. **Data origin matters.** PostgreSQL source models, legacy MongoDB records, S3 objects, and API display projections contain different information. None alone has been proven to contain the entire requested history.

## 12. Recommended next work and acceptance criteria

These are proposed implementation tasks, not completed migrations.

### Phase A — Obtain and profile the actual source

Use frozen exports or isolated non-production copies, retaining the original backup:

- PostgreSQL journal transaction/type catalogs and employee loan data, including any source field that links repayment to origination.
- Legacy MongoDB `journals`, `employees`, `comments`, `activitylogs`, `invoicedetails`, `barcodestatuses`, `packageStatus`, and `packagesTracking`.
- Object inventory with source bucket/profile context, complete key, size, and available checksum/metadata.
- Actor, employee, branch, closeout, invoice, detail, barcode, and account identity maps.

Measure counts by source, date, tenant, and resource. Identify orphan references, duplicate identities, both repayment accumulator spellings, malformed dates, zero log references, and ambiguous object keys. No populated-source counts were obtained for this report.

### Phase B — Agree financial rules before building loan import

- Decide how aggregate employee repayments map to individual current loans, or define an approved opening-balance approach.
- Map legacy ledger accounts by business meaning, not just number.
- Preserve original/normalized amount distinctions and currency/rate evidence.
- Reconcile employee opening balance + loans - repayments/adjustments to the agreed closing balance.
- Reconcile each imported transaction's debits and credits.
- Do not infer bank clearance or reuse current create commands to replay financial effects.

### Phase C — Add independent, source-identified imports

Proposed workstreams:

1. Loans and repayments → reviewed `loans` / `loan_transactions` / journal mapping.
2. Invoice comments → current embedded comment shape, preserving original author/time/source identity.
3. Invoice documents → durable object identity, invoice association, and retained/copied bytes.
4. Package tracking → explicit event mapping only after the producer/source semantics are established.
5. Activity history → provenance-preserving event/reference mapping.
6. Status catalogs → reviewed source-to-target catalog map, separate from current barcode state.

Each needs idempotent source identity, bounded batches, dry-run reporting, rejected-record output, and isolation from existing application writes. Tenant A's import must not alter tenant B.

### Phase D — Validate on isolated fixtures before cutover

Acceptance evidence should include:

- Original/recent invoices with comments, multiple line items, labels, cash and bank payments, documents, tracking, and activity.
- Count comparisons under identical inclusion/date filters.
- Complete source journal grouping and balance checks.
- Loan principal/repayment/employee-balance reconciliation with documented allocation decisions.
- Repeat-import tests proving no duplicated comments, events, files, loans, or financial effects.
- Transaction rollback tests and ownership/reference validation.
- Object byte/checksum verification where available; no permanent dependence on expired presigned URLs.
- A coverage report that lists unsupported/excluded resources explicitly rather than counting a successful invoice import as full migration success.

## 13. What this analysis does not establish

- Whether every modeled legacy collection is populated.
- The exact historical status/type catalog values in a specific tenant.
- The full PostgreSQL loan schema or an actual repayment-to-loan relationship.
- Actual source/target counts, balances, object existence, or import completeness.
- That current importer outputs are compatible with every deployed source schema variant.

**Deliverable status:** Source analysis complete. This Markdown report is the only artifact created for this request; no implementation or migration changes were made.
