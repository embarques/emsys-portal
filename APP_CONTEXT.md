# EMSYS App Context

Domain reference for AI agents and developers. Read this before changing copy, navigation, data models, or user flows.

`AGENTS.md` / `CURSOR_RULES.md` own **how** the frontend is built. This file owns **what the product is for**.

---

## Company Management System

EMSYS is designed for a door-to-door shipping and logistics company. We pick up merchandise directly from our clients’ locations or receive merchandise at our warehouse, then organize, manage, and ship it to the final destination specified by the client.

The system manages the entire operational process—from scheduling a pickup, receiving and digitizing merchandise, tracking individual items, organizing routes, and loading containers, to managing payments, accounting, employees, vehicles, and business insights.

---

## Critical distinctions

Do not mix these concepts. They look similar in code but mean different things in the business.

| Term | Means | Does **not** mean |
| --- | --- | --- |
| **Appointments** | A scheduled client visit (pickup, supplies, payment collection, or estimate) | A shipment, invoice, or delivery by itself |
| **Invoices** | Digitized records of **customer merchandise** collected as part of a shipment | Typical SaaS billing invoices, or company supply stock |
| **Invoice items** | Optional predefined merchandise shortcuts used when creating invoices (Invoices → Invoice items) | Inventory SKUs or barcode labels |
| **Barcodes** | Labels that identify and track **individual pieces** of merchandise on an invoice | Inventory barcodes for company supplies |
| **Inventory** | The company’s **internal supplies and materials** | Customer merchandise / shipments |
| **Containers** | Shipping containers that group customer invoices/merchandise for transport | Inventory storage bins |
| **Routes** | Day-to-day organization of appointment stops and delivery stops | Accounting or inventory movement history |

**Code aliases (legacy names still in the repo):**

- Appointments often live under `orders` (`src/lib/orders`, `OrdersWorkspace`, `/appointments`)
- Barcode Scanner lives at `/label-updater` (`LabelUpdaterWorkspace`)
- Daily Routes (dated daily-route setup) lives at `/daily-routes` (pickup-delivery-routes components; `/appointment-routes` and `/delivery-routes` redirect here)

---

## Operational flow

```txt
Client schedules a visit
  → Appointment
    → Pickup / receive merchandise
      → Invoice (digitized shipment record)
        → Barcodes on individual items
          → Routes / Containers move the merchandise
            → Accounting records payments
              → Insights reports on operations and finance
```

Customers are associated with both appointments and invoices so the company has a full history of visits and shipments.

---

## Sidebar sections

### Appointments

Appointments are created when a client contacts us and schedules a visit for a specific purpose (pickup, taking supplies for future packaging, collecting payment, or giving them an estimate).

Creating a pending appointment for the **same sender id and selected sender address** is blocked with a confirmation step: the user sees the existing appointment’s date and purpose, then can cancel (same appointment) or confirm override (different appointment). The same sender with a **different** selected address is allowed. Override resubmits with `allowDuplicatePendingAppointment: true`.

The warning applies regardless of appointment date or purpose. Any user with
appointment-create permission can confirm. Cancel or Escape preserves the draft;
confirmation retries the captured draft once. Unrelated conflicts and failed
retries remain errors. The API excludes completed/voided appointments and limits
the confirmation list to 25 address-matching records within its authorized scope.

When creating an invoice from an appointment or selecting a pickup reference, the appointment sender and saved receivers are suggested. Staff with customer view can search for another sender or receiver, and staff with customer create can add either party and return to the invoice. The invoice saves the pickup reference and selected parties independently; creation does not update customer profiles.

Each appointment stores structured comments (`purpose`, `unit`, `quantity`, `description`). The printed pickup manifest (`POST /reports/pickups`) is rendered by the backend from those fields.

TODO (backend): make pickup-manifest comment lines readable for drivers. Today the PDF dumps raw field values in ALL CAPS, e.g. `OTHER PICKUP RECOGER 1 CAJA; OTHER TAKE LLEVAR 2 CAJAS`.

- Do not prefix a comment with the raw `OTHER` keyword when the item type is custom/other
- Use human purpose labels (Pickup, Take, Payment, Estimate, Other), not API enums
- Sentence-case the line; do not uppercase the whole dump
- Format from structured fields: purpose + quantity + unit (e.g. `Pickup 1 box`), and keep the user’s custom note as the readable text
- Put each comment on its own line (or separate with ` · `), not a semicolon-joined blob
- Do not concatenate `unit` + `purpose` + `description` when that repeats the same information

### Invoices

Invoices represent the merchandise that we receive from or pick up from our clients.

Our workers digitize the information from our physical invoices into the system so we can:

- Manage invoice information
- Record the items associated with each invoice
- Track merchandise
- Associate invoices with customers and appointments
- Track the status and movement of merchandise
- Maintain historical records

An invoice represents the merchandise collected as part of a client's shipment.

**Appointment Supervisor workflow:** assigned-only invoice creation can start from
an assigned appointment or from Invoices by selecting one. Invoice numbers are
system-generated; number ownership does not establish appointment or invoice
responsibility. The default appointment parties may be replaced or newly created
when the user has ordinary customer view/create grants. The supervisor can
list/read company customers, create customers directly, list appointments on
daily routes where their linked employee is the designated supervisor, and list
invoices whose daily route or direct merchandise responsibility belongs to that
employee. Customer, appointment, and responsible-invoice edits are submitted
through Change Requests rather than direct PUT.

**Pickup supervisor** (`supervisor`) identifies the employee who took custody of the merchandise and prepared the original invoice. Office and warehouse pickups use a direct employee selection. **Daily pickup route** (`dailyRoute`) is optional. Selecting a route saves its supervisor on the invoice. **Digitized by** (`createdBy`) identifies the portal user who entered the invoice. Barcode delivery routes in RD and payment collectors have separate lifecycles.

**Confirmed responsibility policy (revised 2026-11-30):** invoice merchandise
responsibility and the INITIAL-PAYMENT responsibility are one assignment and cannot
be selected separately. Invoice `supervisor` is an employee entity snapshot;
`dailyRoute` is optional. Selecting an invoice daily route extracts its supervisor
for both records. Legacy invoice `driver` means this supervisor. `createdBy` is the
user who digitized the invoice. Later payments retain transaction-level responsibility.

Invoice creation assignment, including its initial payment, uses
`canAssignInvoiceResponsibility`; subsequent payment assignment uses
`canAssignPaymentResponsibility`. Without the corresponding grant, default to the
digitizer's unique active linked employee. A route is
eligible without reassignment authority only when self is its responsible
supervisor; membership alone is insufficient. The API rejects missing or
ambiguous employee links.

The Employees and Users directories can link a single selected record using
`canLinkEmployeeUser` (resource `employee_user_link`, action `update`).
The API stores the relationship on the employee. The link action preserves an
existing different link. Employee forms require the same grant to set or clear
the link. An explicitly assigned responsible employee can work without a portal
user account.

The initial-payment selector defaults to the invoice party when payment assignment
is authorized. It stays editable and retains an explicit collector choice through
wizard navigation and directory refreshes. Changing the payment party never
changes the invoice party; changing the invoice never reassigns an existing
payment. Completion saves the invoice's merchandise party independently. All
reassignments need the matching grant and an audit trail. Invoice amounts belong
to operational reporting; collected amounts belong to their actual collector.
Responsibility changes do not post revenue or change invoice balances.

Later Daily Income journals (payment / surcharge / discount) choose their own assignee (employee, daily-route supervisor, or “me”) case by case. They must **not** inherit `invoice.dailyRoute` for reconciliation ownership. If a later journal selects a daily route, that journal’s supervisor is accountable for **that transaction only**.

Legacy `driver` identifies the pickup supervisor (`supervisor`). Going forward,
invoice responsibility is **`supervisor`** (Me / employee / daily-route supervisor)
plus optional **`dailyRoute`**. **`receivedBy` is dropped** — it meant the same
employee assignment. `createdBy` is the user who digitizes the invoice;
`createdAt` is when it was digitized. Historical invoices can lack pickup
details. A reserved number has an assigned user (`allocation.userId`) and a
device receipt timestamp (`receivedAt`). Both belong to the number handoff.

Invoice comments are free-text notes owned by the invoice and can be posted from
the invoice sheet in Invoices or Barcodes, including invoices without a linked
appointment. Posting requires invoice view, invoice update and `canEditDirectly`.
The Portal sends the invoice detail revision to `POST /invoices/{id}/comments`
and shows the saved author and time. A stale save keeps the draft and refreshes
the invoice so the user can review and retry. Where an invoice has no comments,
the sheet can show historical appointment comments from its pickup reference.
Deploy the API endpoint before deploying this Portal change.

The invoice detail shows Payment Status and the posted Outstanding Balance in red while open. A positive `paymentSummary.pendingClearance` appears immediately below as Balance to be cleared in yellow. This amount is the sum of unsettled receipts.

On the first invoice details step, **Responsible party** asks who picked up the items. **Me** uses the linked employee. **Supervisor** opens the employee picker and **Daily route** opens the route picker and uses the route’s supervisor. Existing assignment permissions apply. **Where will this invoice be paid?** lists every branch in the selected company. The selected branch is independent of the issuing branch and the Daily Income statement.

### Invoice numbers

Create Invoice reserves a system-generated number when moving beyond Details.
Screen two shows the confirmed number. The API allocates from the company
sequence (legacy user pools may still exist on older mobile installs). Cancel
before posting a payment releases an unfinished claim when applicable. Closing
the browser leaves an unfinished claim recoverable on that browser. Manual entry
keeps its existing permission and skips reservation. The former **Assign invoice
numbers** portal directory is removed; numbers are system-generated.

#### Invoice policies

Portal route: `/invoice-policies` (Invoices header → Invoice policies). Tenant catalog of policy titles and body text with sort order and active flag.

Active invoice policies are shown during **invoice creation** in the review step. The customer must agree to active policies. “Skip signature” is checked by default; unchecking it requires a signature (mouse or touch), including when there are no active policies. Creation sends `customerSignature: { signerName, data, contentType }` using the sender name, raw base64 PNG data, and `image/png`. The API supplies `signedAt` and `collectedBy`. Edit payloads omit signatures so the API preserves them; invoice JSON responses exclude both signatures. The signature is stored on the invoice instead of uploaded as a policy agreement document.

Report mapping: sender signature → Autorizado por; receiver signature, API signing date, and submitted ID → Recibido por / Fecha / ID. Receiver signatures are collected through the shared delivery wizard opened from **Deliveries** or the permission-gated **Deliver** action in Barcodes.

Permissions: `canListInvoicePolicy`, `canViewInvoicePolicy`, `canCreateInvoicePolicy`, `canUpdateInvoicePolicy`, `canDeleteInvoicePolicy` (`resourceType: invoice_policy`).

### Barcodes

Barcodes identify and track **individual pieces of merchandise on an invoice**.

**Creation source of truth:** barcodes are created when an **invoice is digitized** with line items and a **labels** count. The API creates those labels on the invoice (`invoiceDetails.barcodes`). Do not create, edit structure, or delete barcodes from the Barcodes table — manage those through the invoice.

```txt
Invoice (line items + labels count)
  → Barcodes created on the invoice
    → Barcode Scanner: scan number → update status / container / route
    → Barcodes table: browse / filter / print / bulk status·container·route
```

**Surfaces (same labels, different jobs):**

Both are **separate top-level sidebar** entries in the daily band (not nested under one Barcodes submenu), so warehouse scanners and directory users can open their tool in one click.

| Surface | Role |
| --- | --- |
| **Barcode Scanner** (`/label-updater`) | Operations: find a label by printed number and update location fields |
| **Barcodes table** (`/barcodes`) | Browse / filter / print / bulk status·container·route (no standalone create/delete) |

Lookups and updates should prefer **invoice-embedded** barcodes when the number lives on an invoice. The `/barcodes` catalog may mirror or denormalize the same labels for directory search and reports; the barcode API keeps both stores in sync when the portal updates status, container, or route. Barcode Updater uses the invoice-scoped barcode endpoint for invoice-owned pieces. Barcodes can update its catalog rows through the standard barcode endpoint and its invoice-only pieces through the invoice-scoped endpoint.

Barcode **route** is the **DR branch daily vehicle-route**, separate from invoice `receivedBy`. The barcode Route filter uses only **Equals** against `route.id`, with a dropdown of DR daily routes.

Barcode **status** is a manual location flag in the logistics process (where the piece is now), not an automatic workflow stage. Workers assign it via the scanner or Barcodes table. Status options come from the tenant `barcode_statuses` collection via `GET /v1/barcodes/status-options` (labels:view). Typical values include `ALM-NY`, `DEV-NY`, `EN TRANSITO`, `ALM-RD`, `DEV-RD`, `CONDUCE`, `ENTREGADO`, `SUBASTADO`.

**Default on create:** every newly created barcode / invoice line-item label should start as **`ALM-NY`**. The API should set this when status is omitted (including barcodes created with the invoice). The portal also sends `ALM-NY` when it must gap-fill a missing label so creates are never empty. Later location changes stay manual.

**Barcode statuses** (`/barcode-statuses`) opens from the **Barcode statuses** header action on both the Barcodes table and Barcode Scanner, subject to the existing labels view permission. It has no separate sidebar entry. Its list, create, update, and delete UI is wired for the forthcoming barcode-status catalog API.

**Barcodes table (Barcode Manager):**

- View: barcode, invoice, description, container, status, route (when assigned)
- Search / filter: invoice, description, container, status, route
- Multi-select bulk: print selected labels, change status, transfer container, assign route
- “Manage invoice items” on selected invoices opens the Barcodes table filtered to those invoices. The separate Label manager workflow is retired.
- Printing uses the existing labels report with selected barcode IDs; selection is scoped to the current page and resets when paging or filtering.
- No direct create / edit / delete — those belong on the invoice

**When editing an invoice (line items + labels):**

| Change | Barcode behavior |
| --- | --- |
| Label count decreases | Prompt the user to pick which barcode(s) to delete; do not delete arbitrarily |
| Description changes (count unchanged) | Update associated barcode descriptions to match the line item |
| Label count increases | Keep existing barcodes; generate only the additional labels needed |
| Label count unchanged | Keep existing barcode associations |
| Line item deleted | Delete all barcodes on that line item |

On invoice-embedded barcodes, **`barcodeId`** is the unique ObjectID used for print selection and matching. Numeric **`id`** is the package sequence only (not unique across invoices). Selected-label printing uses `POST /reports/labels` with `collection=barcodes` and `lookup_field=id`.

TODO (backend): return `invoice` / `description` on `/barcodes` list+search, and allow filtering by `invoice.number`, `description`, `container.name`, `status.name`, and `route.name`. When creating barcodes with the invoice, upsert the same records into the `/barcodes` catalog (or expose a barcode→invoice lookup) so invoices, Barcode Manager, and the scanner stay aligned.

Barcodes can be used to:

- Identify individual items
- Track item location status
- Associate items with invoices
- Track movement through our operations
- Update item status through scanning

### Barcode Scanner

The barcode scanner provides a quick way to scan an item's barcode and update its location status.

Scanned numbers are merchandise labels that originated on an invoice. Resolve by invoice embed first, then catalog. This allows workers to mark where merchandise is without opening the invoice. Status pickers load from the same `status-options` endpoint.

Delivered merchandise labels retain the daily route that delivered them; their route cannot be reassigned or removed. Completed appointments likewise retain the route that completed them. New route assignments must use a daily route dated today or later. Incomplete appointments can be moved onto another valid daily route (assign overwrites the previous route) or unassigned; every explicit assignment clears stop order (`orderNumber`) for re-optimization. Authoritative business timezone and remaining barcode route-removal contract notes: `docs/backend-api-gaps.md`.

API PR #424 adds `DELETE /v1/barcodes/{id}/route` for catalog barcodes. The Portal uses DELETE for route-only clears and `PUT /v1/barcodes/{id}` with `route: null` for combined edits such as a clear with a scan timestamp. Both require the labels update and direct-edit grants. An unfinished piece assigned to a daily route returns to DEV-RD and loses its route, delivery and trip number. A piece linked only to a legacy numeric delivery keeps that association.

### Inventory

Inventory manages the company's **internal supplies and materials**, separate from customer merchandise. Stock belongs to persistent warehouse, employee, vehicle or route-crew holders. Current wire models are in `.reference/emsys-api/docs/swagger.json`; remaining integration work is in `docs/inventory-workflow.md`.

Stock belongs to a persistent **holder**: a warehouse, employee, vehicle, or route crew (`/inventory/holders`). A daily route is context only, never a stock destination. Quantities are never stored on items; they come from read-only **stock balances** per item, holder and condition (`AVAILABLE` / `QUARANTINED`).

The sub-tables under Inventory use that contract:

- **Stock** (`/inventory/items`): supply catalog (`name`, `sku`, `category`, `unitOfMeasure`, `defaultSellingPriceMinor`, `reorderThreshold`, `isActive`). Available / quarantined quantities are summed from `/inventory/stock`. Items are **deactivated**, not deleted (the API has no DELETE). "Adjust stock" creates and posts an `/inventory/adjustments` document.
- **Receipts**: multi-line purchases from a supplier into a **warehouse** holder (`lines[]` of item, quantity, `unitCostMinor`). Posting increases stock and valuation.
- **Dispatches**: multi-line transfers from a warehouse to an employee, vehicle or crew holder (optional responsible employee and daily-route context). Dispatches record **no revenue**.
- **Suppliers**: `companyName`, `contacts[]` (`{name, phone, email}`), `addresses[]`, `isActive`. Deactivated, not deleted.

Receipts and dispatches are versioned documents: created as **DRAFT**, edited with PATCH + `If-Match`, then **posted** (`If-Match` + `Idempotency-Key`) or **cancelled** (`If-Match`). Posting submits the document as **PENDING_CONFIRMATION**. A receipt adds stock only when the **warehouse** confirms it. A dispatch reserves the source stock and moves it to the holder only when both the **warehouse** and the **custodian** (responsible employee, holder employee, crew member or route supervisor) confirm the handoff. Either party can reject with a reason, which returns the document to DRAFT. Confirmations need `canConfirmInventoryWarehouse` / `canConfirmInventoryCustodian` plus the API's per-user `allowedActions`. The same user cannot confirm both sides. Pending, posted and cancelled documents are read-only. The Stock table also shows **In warehouse** and **Pending** (in custody with employees, vehicles or crews, not reconciled yet). Remaining acceptance: `docs/inventory-workflow.md`; wire models: `.reference/emsys-api/docs/swagger.json`. Money is integer USD cents (`…Minor`); `receivedAt` / `dispatchedAt` / `occurredAt` are UTC instants; `businessDate` is a calendar date. The server-owned `audit` block (`createdAt`, `createdBy`, `updatedAt`, `updatedBy`) is never sent.

**Supply operations** (`/inventory/workflow`, behind `NEXT_PUBLIC_INVENTORY_WORKFLOW_ENABLED=true`) covers the rest of the lifecycle: returns, loss & damage dispositions, physical counts, adjustments, aggregate supply sales, payments and allocations, office cash handovers, collection obligations and settlements, daily closeouts (preview, close, reopen, revisions), holder custody and reassignment, item price history, route crews, daily routes, and the stock-valuation / sales / obligations / discrepancy reports, audit events and journal entries. Closeout requires available and quarantined counts that reconcile with a fresh server preview; financial differences require an explanation. Reopening needs `closeout.reopen` and a reason, and creates a new immutable revision. Retained stock persists overnight with its holder.

Daily Income **Add transaction categories** are Income (Invoice payment or other / `SALES`), Expense, Inventory (Inventory movement, Inventory payment), Loan (New loan, Additional loan amount when enabled, Loan payment), Transfer, then flat root **Invoice Surcharge** and **Invoice Discount** tiles at the bottom (least common; balance adjustments, not income). On wide layouts the chooser uses a two-column grid; multi-option groups open a second step before the type is chosen. Narrow layouts keep the list drill-down. Journal creation uses Assignment → type-specific details → payment when applicable → reference & notes when a payment is recorded or for invoice surcharge/discount → optional sender/receiver for new invoices → Review. Assignment selection advances automatically after validation; Next validates the current step, Previous preserves the draft, and Save appears only at review. Invoice payments offer a full-balance shortcut; discounts and surcharges retain their amount presets. Saving another journal retains shared defaults and returns to details. Loan creation, increases, and repayments use assignment, details, and review stages inside transaction entry. On wide desktop layouts, guided loan workflows keep a right-hand draft summary of selections with per-section Edit actions (same idea as the Daily Income session panel), so the review step does not repeat that card when the summary is available. Inventory payments keep the pending-dispatch chooser and use items/outcomes, payment/details, and review inside reconciliation; the standalone inventory page retains its existing flow. In guided entry, complete option sets of five or fewer render as wrapping single-choice buttons; larger lists, loading lists, and remote-search fields retain searchable dropdowns. Placeholder prompts do not count toward the cutoff. No API contracts or financial rules change.

**Register new loan / Register loan payment** reuse the dedicated loan creation and employee loan-payment dialogs and existing loan APIs, including the existing payment allocation rules. They do not post a generic `LOAN` journal directly. Loan creation, payment, increase, and decrease are restricted to employees and loans in the signed-in user’s branch; branch-directory permissions do not broaden this financial scope. Their journals post to the current open Daily Income closeout for that same user branch. Payment loans load only after selecting an employee. When payment, increase, or decrease is opened from an existing loan, the employee picker is hidden—the loan owns the employee after create and it cannot be reassigned. Creating a new loan requires an open Daily Income closeout for the user branch; when missing or closed, the form uses the same ensure/create path as Daily Income **Add transaction** (including RD currency/rate setup) before continuing. Loan actions use dedicated loan grants (`canListLoan`, `canViewLoan`, `canCreateLoan`, `canPayLoan`, `canIncreaseLoan`, `canDecreaseLoan`). Until tenants run `seed-loan-permissions`, the portal still aliases journal grants and the API keeps a temporary journal fallback; the API remains authoritative for loan permissions. New-loan journals debit the selected **loan receivable** for the full principal and credit only a **cash or bank funding account** (never accounts receivable as the funding source).

**Additional loan amount** adds to an employee's existing active loan: debit the loan's account, credit a source asset account, and **raise principal and amount owed**. Employee and branch are immutable after loan creation; payment, increase, and decrease payloads identify only the loan, and the API derives those identities from the stored loan. The portal adapter sends a stable UUID `requestId`, source account, and amount to `POST /loans/{id}/increases`; within the mounted entry session, uncertain identical submissions retain their UUID and payload, and concurrent identical submissions share one request. Missing/mismatched loan responses remain unconfirmed. The action is available by default and can be hidden with `NEXT_PUBLIC_LOAN_INCREASE_ENABLED=false`. Browser-reload recovery is not established.

**Loan principal decrease** forgives principal without receiving money. It debits the server-owned **LOAN PRINCIPAL REDUCTIONS** expense account and credits the loan receivable; cash/bank accounts and paid amount stay unchanged. It requires a positive outstanding balance and a positive cent-precision amount that **cannot exceed the open balance** (principal − paid). Exactly zero outstanding closes the loan as PAID. The portal sends a stable UUID to `POST /loans/{id}/decreases`, without a source account or payment method, and keeps uncertain retries within the mounted session. A distinct DECREASE transaction / LOAN-DECREASE journal records the loss separately from payments. The tenant chart-accounts seed must install the fixed loss account before posting; authenticated deployed acceptance remains required. Browser-reload recovery is not established. **Loan payment** records money received, raises paid amount and lowers amount owed without changing principal, and also cannot exceed the open balance.

**Register new invoice** starts an `INITIAL-PAYMENT`; **Register invoice payment** starts a `PAYMENT` for an existing invoice. Both retain Assignment → Invoice details → Payment → Reference & notes → Review (new invoices also include optional sender/receiver before Review). Their invoice mode is fixed by the chosen category. Existing invoices display sender, receiver, total, discount, paid, and balance read-only above the payment amount. New invoices allow system or custom numbers, optional sender/receiver, and Total/Discount/Paid with the calculated Balance. After saving, the same category remains active and shared employee/daily-route and payment-method selections carry forward. These fast invoice entries (payment, new invoice, surcharge, discount) open in a popup dialog from Daily Income and from the Invoices directory; when started from a selected invoice, that invoice is prefilled.

**Register inventory payment** opens the existing Inventory → Pending Transactions dispatch reconciliation/payment workspace. This card requires inventory dispatch list and reconcile permissions; it does not introduce a journal transaction type or a new endpoint. **Register new inventory** reuses the existing `INVENTORY` journal entry form.

**Register inventory change** still posts a journal with `transactionType: "INVENTORY"` (its own journal contract). Do not record the same supply movement both there and through receipts/dispatches.

### Routes

Routes organize day-to-day appointment stops and delivery stops.

**Route crews** require at least two distinct employees when adding or editing in the portal. The API must enforce the same minimum. For a single employee, assign the `employee` field instead of creating a crew. They are reusable people templates: **status**, **branch**, and **crew members**. They have no `name` (the crew members already identify it), date, vehicle, or driver/supervisor/helper roles. The portal labels a crew by its member names. Listing and create/edit are scoped to the signed-in user’s branch; users with branch list/view/CRUD permissions (`canListBranch` / `canViewBranch` / create / update / delete) may list and CRUD route crews for any branch (branch filter in advanced filters and form branch picker).

**Route crew management** (`/routes`) opens from the **Route Crews** header action on Daily Routes or beside route-crew selectors in the daily-route form and shared crew-assignment dialog, subject to the existing route-view permission. It has no separate sidebar entry. Inventory crew holders use their separate `/route-crews` catalog.

**Daily Routes** (UI name; `/daily-routes`) sets up each day’s vehicle, crew, roles, and exchange rate. Like Daily Transactions, the directory opens on the company **business date** (today) and a day navigator lets users browse previous dates; the list is scoped to the selected calendar day. These daily routes are the dated working route for a visit or delivery day: **branch**, **date**, **vehicle**, and **employees with roles** (driver, supervisor, helper(s)). Listing and create/edit are scoped to the signed-in user’s branch; users with branch list/CRUD permissions may list and CRUD daily routes for any branch (branch filter in advanced filters and form branch picker). Dropdowns and search pickers that load daily routes stay on the signed-in user’s branch unless the caller has those branch permissions, in which case a company-wide or explicit other-branch query is allowed. The vehicle picker is always scoped to the route’s selected branch (branch-specific fleet); users who can view/CRUD vehicles from any branch manage other fleets via Vehicles or by switching the route branch. Daily routes do not store a route crew. In the form, employees can be added one by one, or filled in from a route crew as a shortcut (the crew is not saved). The minimum is one employee who is both driver and supervisor; the first hand-picked employee takes any lead role still open. If the branch is RD, the form also includes **container** and **exchange rate**. They have no status/active flag, no `dayOfWeek` (derived from the date), and no legacy `type` (`routeType` is canonical). Daily-route names are generated by the API as `YYYY-MM-DD_Vehicle_Supervisor+Employee+…` from the date, vehicle, supervisor, driver and helpers, are read-only, and are never included as a top-level `name` in Add/Edit requests. Roles are assigned on the daily route, never on the crew template.

A new daily route can start from a previous day’s configuration. Copying to another date is allowed; the API rejects duplicates using the exact employee ID set (independent of order), vehicle, and date.

The same employee can be driver and supervisor, or driver, or supervisor, or helper. A helper holds only the helper role. Every daily route needs exactly one supervisor and one driver (they can be the same person); the portal blocks saving with missing or multiple lead-role holders, and the API enforces the same. Financial assignment displays the route supervisor rather than offering a separate supervisor choice. Ambiguous legacy crews must be corrected before new financial assignment.

**Predefined routes** (`/predefined-routes`) are reusable named coverage filters for Appointments, separate from route crews and daily routes. The catalog opens from the **Predefined routes** header action on Appointments and from the Routes submenu. The list shows ID, name, Cities, and ZIP codes (including inclusive `NNNNN-NNNNN` ranges). The form retains one ordered mixed city/ZIP/ZIP-range textbox list. Data is persisted through `/v1/predefined-routes` in the tenant `predefined_routes` collection. The appointment Route selector (below advanced filters) sends `predefinedRoute.id`; the API matches the customer sender address city (case-insensitive) OR exact ZIP OR ZIP range and combines this restriction with existing filters using AND before counting/pagination. Add is available beside the selector; Edit/Delete are only in the catalog (selection header and view-sheet footer; row click opens view). Tenares `list_routes` maps 1:1 with preserved ids — see `docs/contracts/predefined_routes_migration_instructions.md`; API shapes: `.reference/emsys-api/docs/swagger.json`.

Route concepts and wire-model boundaries:

**Route crews** (`/v1/routes`): reusable people templates. Persist only **active**, **branch** (`id` + `code` + `name`), and **employees** (`id` + `name`, at least two distinct ids). Do not persist `name`, date, vehicle, trip number, or driver/supervisor/helper roles on the crew. Strip those fields from existing crew records. Reject create/update when another crew in the same company already has the same **branch** and the same **employee id set** (order-independent; compare ids, not names).

**Daily routes** (`/v1/vehicle-routes`): dated working route. Persist **branch**, **date**, **routeType**, **vehicle** (`id` + `name`, optional `branch`), **supervisor**, **driver** (each `id` + `name`; may be the same employee), **helpers** (`id` + `name` list, helper role only), and **employees with roles** (`driver` | `supervisor` | `helper`). The portal sends the canonical `supervisor`, `driver` and `helpers` fields and never sends `name`, `dayOfWeek`, `type` or a `route` crew reference (drop `route` from the model; it is ignored on read). Invoices and Daily Income journals no longer copy a crew from the daily route: invoice `receivedBy`/`route` carry only the daily route `id` + `name`, an invoice update sends `routeCrew: null`, and journal route assignees have no nested crew. The API validates that every assigned employee exists, and generates the `name` and regenerates it whenever the date, vehicle or assigned employees change. RD/DR/DO branches also require **container** and may include **rate**. Daily-route `employees` are chosen freely within the branch (they need not match any crew). `vehicle` is required. Do not use `active` as a user-facing status. Duplicate detection compares the exact **employee ID set + vehicle + date**, independent of employee order; the API enforces company/branch scope. Copying a previous day’s configuration onto a new date is allowed. Backfill legacy daily routes that stored vehicle only on the crew, or that have extra/missing employees vs the linked crew.

Daily routes can be created from the Daily routes workspace, or when assigning appointments or invoice barcodes (choose an existing daily route, or open the add daily route form).

The system allows us to:

- Group appointments and deliveries by route crew
- Assign routes to workers
- Order and sequence appointments
- Order deliveries
- Organize stops efficiently
- Track route activity and performance

This section helps coordinate the day-to-day movement of employees and merchandise.

#### Deliveries

**Complete delivery balance gate:** Completion requires an authoritative finite invoice balance of exactly zero and no linked uncleared receipts. Cash receipts apply immediately; bank receipts apply through journal clearance. The wizard rechecks the API balance before completion; it does not subtract pending payments locally or offer an uncleared-payment override. Payments remain independent of delivery cancellation. Payment entry uses the collecting branch's current closeout and its permissions; opening a missing period requires the separate closeout-create grant. USD/DOP display uses the documented route rate. Remaining atomicity, assignment and balance-case acceptance is in `docs/delivery-completion-api-contract.md`.

Portal route: `/deliveries` (**Deliveries** in the Routes sidebar). This is the restricted barcode work table: **Deliver** and **Print invoice** are its only record actions. `canViewDelivery` returns all tenant pending pieces; `canViewAssignedDeliveries` returns only the linked designated supervisor’s delivery work. The same controls apply to both scopes; the API enforces assignment isolation. The API may include pending pieces without a route or numeric delivery for broad-access users. Delivery requires a valid numeric delivery; invoice printing requires only a linked invoice. Columns include barcode, invoice, balance and its DOP equivalent, daily-route rate, merchandise, container, sender/receiver contact details, address and city. Server sorting defaults to city ascending. On phones, records become cards grouped by city when sorting by city. The Delivery Supervisor chooses which assigned barcodes to deliver. The main **Barcodes** table also exposes permission-gated **Deliver** (CONDUCE, ALM-RD, or DEV-RD with invoice and numeric delivery — warehouse pickup included), reusing the same delivery wizard. ALM-RD / DEV-RD pieces are restored to CONDUCE before completion so the delivery API accepts them. **Print invoice** stays on Invoices (and Deliveries), not Barcode Manager.

Assigned-only access (`canViewAssignedDeliveries` without `canViewDelivery`) opens with `routeEmployee=me`. The API resolves the authenticated portal user's active linked employee and returns only pieces whose daily route designates that employee as its canonical `supervisor`. Driver/helper membership never grants Delivery Supervisor access. An explicit `canViewDelivery` grant can open Filters and must scope the list by **supervisor** (`routeEmployee=<id>`) or **daily route** (`route.id` only — `routeEmployee` is omitted so the list is that route, not every pending piece). Until a supervisor or daily route is chosen, that broad-view list stays **empty** and does not fetch — never `me` and never the full tenant. The supervisor filter lists employees and sends the exact employee id; the API matches only `dailyRoute.supervisor.id`, never names or general crew membership. Daily-route scope uses the route document id, not the display name. Pieces appear in receiver city, invoice number, and barcode number order.

The list comes from `GET /v1/deliveries/assigned-barcodes` and `POST /v1/deliveries/assigned-barcodes/search`; the API owns tenant, pending status, and assigned-only scope and joins invoice parties. The portal does not resolve employee membership client-side. Completion accepts `canUpdateDelivery` or `canUpdateAssignedDeliveries`, alongside the required invoice access. Contract: `docs/delivery-completion-api-contract.md`.

#### Route Appointments

`/route-appointments` reuses the Appointments table with the same search, filters, server pagination, viewing, editing, completion, printing and invoice creation workflows, subject to each action’s permission. Route management, deletion and standalone appointment creation are absent in this workspace, including mobile cards and detail sheets. PageHeader **View in map** opens the map for selected (or page) stops without ordering. **Reorder route manually** / **Optimize route** open one scheduled route so supervisors can manually renumber stops and optionally run Optimize route — from a selected single route, or from an active supervisor / daily-route filter without selecting every stop; assignment and removal stay off. Its map (`/route-appointments/map`) is view-only unless opened for reorder. General Appointments keeps its existing controls. Both list and search on Route Appointments send `routeEmployee=me`; the API resolves the authenticated user's active linked employee and matches only daily routes where that employee is the designated `supervisor`. Drivers and helpers do not inherit Appointment Supervisor access. Users with the explicit `canViewPickup` grant can open Filters and scope by **supervisor** (employee list → exact `routeEmployee=<id>` matched against `dailyRoute.supervisor.id`) or **daily pickup route** (exact `route.id`) the same way as Deliveries; an active scope never falls back to all routed appointments. The default order groups daily routes and follows their saved stop numbers, with appointment ID as the tie breaker. General Appointments keeps its ordinary list scope. Updates accept the ordinary or assigned-appointment update grant; assigned-only writes cannot change route assignment. The UI does not filter an already downloaded page to infer assignment.

**Deliver** is an invoice-level logistics operation scoped to the selected
route/delivery and its pending merchandise pieces, including pieces beyond the
visible table page. The API owns group membership and permitted selection.
Operational DR daily-route identity and legacy numeric delivery identity must
not be substituted for each other without the agreed wire contract; remaining
identity/migration work is in `docs/delivery-completion-api-contract.md`.

The wizard reviews balance, selects pieces, optionally uploads photos, captures
the actual receiver and signature, and submits completion. The delivery receiver
may differ from the invoice receiver; signing never changes the customer party.
Signature images are write-only and rendered into PDFs server-side. Read and
completion responses expose metadata, not image bytes.

Completion uses the documented atomic API command with a stable UUID and exact
payload on retry. It associates the selected photos, saves the private receipt
and changes only selected pieces together. Uploaded attachments persist
independently when completion fails or is cancelled. Printing uses metadata-only
signature options and the existing server PDF endpoint. API permissions, versions,
assignment checks and failure behavior remain authoritative.

### Customers

Staff choose Sender or Receiver when creating a customer. The edit form displays the saved type and omits it from updates. Saving appointments, invoices, or legacy imports can refresh contact details while preserving the customer’s original type.

Customers manages our clients and their information.

Customers can be associated with both:

- Appointments
- Invoices

This allows us to maintain a complete history of a customer's interactions, including their appointments, shipments, invoices, and merchandise.

### Vehicles

Vehicles manages the company's fleet.

The system stores and manages information about company vehicles, including their assignments and operational use.

Each vehicle belongs to a **branch**. Creating a vehicle always assigns the signed-in user’s branch; the add form does not show a branch section. Compliance tracks **inspection**, **registration**, and **insurance** expiration dates. Without branch list/CRUD permissions, users view and update/delete vehicles for their signed-in branch only. Users with those permissions may view vehicles from any branch and may change a vehicle’s branch when editing (branch filter in advanced filters + edit-form branch selector). The branch filter is visible only to users with those branch permissions. Vehicle dropdowns/search pickers stay on the user’s branch unless branch list/CRUD permissions allow a company-wide or explicit other-branch query.

**Daily route vehicle selection** follows the same rule: the picker is scoped to the daily route’s selected branch. Users with cross-branch vehicle access can switch the route (or Vehicles directory) branch and then work with that branch’s fleet; others stay on their branch.

The Vehicles API uses optional `YYYY-MM-DD` calendar dates for **Inspection expires** (`inspectionDate`), **Registration expires** (`registrationDate`), and **Insurance expires** (`insuranceDate`). The portal uses these values as expiration dates in the directory and alerts.

Vehicles can also be associated with employees, routes, and deliveries where applicable.

### Accounting

In the daily sidebar band (with Appointments, Invoices, Accounting, Routes, and Barcodes), Change requests is a top-level item outside the Accounting submenu — it covers ops and finance corrections (appointments, customers, invoices, journals), not only financial transactions.

Accounting manages financial activity both inside and outside of the system.

It includes:

- Payments
- Transactions
- Income
- Expenses
- Transaction records
- Historical financial records
- Bank activity
- Accounting classifications

The goal is to maintain a centralized financial history of the company's operations.

### Daily Transactions (Daily Income)

Daily Transactions (`/accounting/daily-income`) records and browses a closeout's
invoice registrations/initial payments, existing-invoice payments, adjustments,
income, expenses, inventory changes and account transfers. Loan creation and
loan payments use their dedicated feature APIs. There is no separate New closeout
action—**New transaction** starts today’s closeout when needed (including RD
currency/rate setup). Chart of Accounts opens from the page header (left of
Print), not the Accounting sidebar. The page opens on the **server
business date** for the selected branch and shows that day’s closeout when it
exists (Active or Closed) or the empty state when it does not—never a prior day’s
still-open closeout. Historical closeouts remain available via the date control;
financial writes use the server-selected current period.
Closeout browsing and transaction entry are scoped to the signed-in user’s
branch; users with branch list/CRUD permissions may switch to any branch.
Employee and daily-route dropdowns/search used while registering transactions
stay on the user’s branch unless branch list/CRUD permissions allow a
company-wide or explicit other-branch query.

**Register income** covers invoice payment (`PAYMENT` / `INITIAL-PAYMENT`) and
other income (`SALES`). Invoice surcharge and discount are flat first-step tiles
because they adjust balance rather than record income. Registration with zero
initial payment does not represent money received. This clarification does not
rename API transaction types or change accounting recognition rules.

**Pending Reconciliation** (`/accounting/pending-financial-activity`) verifies
money custody and supporting documents. **Pending Clearance**
(`/accounting/pending-clearance`) records financial settlement. Both span all
closeouts, use separate journal statuses and can contain the same transaction.
Only explicitly authorized actions are available; role names do not grant access.
Reconciliation never applies invoice receipts. Clearance applies deferred bank
receipts once without changing the original ledger date or period.

**Confirmed reconciliation/clearance policy (November 14, 2026; portal aligned
November 17, 2026):** reconciliation confirms internal receipt by the responsible
party and never clears a payment. Bank receipts can therefore be reconciled while
clearance remains outstanding. Clearance confirms actual payment posting and
atomically reconciles the record as well; if already reconciled, retain the
original confirmation actor/time and record clearance actor/time separately.
Clearance applies deferred invoice payments exactly once; reconciliation alone
does not apply them. Separate action permissions remain enforced. The portal
Pending Reconciliation queue no longer blocks uncleared bank rows.

Queries, advanced filters and pagination run on the server. Matching and selected
Income / Expenses / Net totals use `/journals/summary`, preserve currency groups,
and do not substitute a current-page total for all matching records. Optional
`groupByMoneyAccount` (and existing `groupByPaymentMethod`) splits those totals
by cash/bank money account (`sourceAccount`, else `paymentAccount`) so
reconciliation confirm can show net income per account within a payment-method
batch. Stable account ID is the identity across historical snapshot-name changes.
Batch reconcile/clear selection is limited to one payment method.
Different cash/bank money accounts may share a batch, including loan
issues/increases and loan payments; accounts are not batch keys.
Clearance is limited to eligible bank-method transactions;
cash transactions can reconcile but cannot clear. The reconciliation confirm
summary keeps loans under Other and splits them into Issued / increased vs
Payments received.

**Register inventory change** records company supplies as received or dispatched.
Received entries select supplier/item/quantity/cost and link an expense journal
to a receipt. Dispatched entries select item/quantity/value and responsible
holders and link a sales journal to a dispatch. The journal and linked document
commit together; stock changes follow the required receipt/handoff confirmations.
A permitted `autoReconcile` command must enforce the corresponding backend rules.
A daily route supplies attribution, not ownership of every crew member's stock.

A financial entry belongs to an employee or a daily vehicle-route with its
responsible supervisor. With neither supplied, the API resolves the creator's
linked employee. Employee entries clear route aliases; route entries preserve
route attribution and the supervisor in `employee`. Inventory entries send
`employee: null` and use `inventoryHolders`. Local assignee discriminators are
not persisted.

The internal `refNumber` is separate from `external_reference_number` and the
paper check number. A duplicate-payment conflict (`DUPLICATE_PAYMENT`, message
`Duplicate payment warning`) requires explicit confirmation before retrying the
same values with `allowDuplicatePayment: true`; other conflicts do not authorize
an override. Never carry that override into another payment.

Financial writes respect current grants, versions and backend `allowedActions`.

**Direct journal edit (same-day outstanding):** Daily Income Edit and
`PUT /journals/{id}` correct unrestricted journals in the **current open
closeout** while reconciliation is `OUTSTANDING` and bank clearance is not
`CLEARED` — typical fixes are amount typos, wrong payment method or funding
account, and description. Period membership cannot change. Invoice registrations
(`INITIAL-PAYMENT`), inventory-backed journals, and loan journals keep dedicated
workflows. After reconciliation, clearance, void/reversal, closeout closure, or a
pending change request, use audited void / reverse / correct or
`/change-requests` instead of direct edit.

Protected corrections use an audited void/reversal/correction or approved change
request, with dedicated invoice, inventory and loan lifecycles preserved. Pending
work is in `docs/financial-controls.md` and `docs/payment-accounts-api-contract.md`.

**Portal Edit / Delete lifecycle:** Edit updates an eligible outstanding journal
in the current open closeout; otherwise an explicit API `allowedActions.correct`
grant opens an audited correction confirmation with a required reason. The API
reverses and replaces the entry atomically in today's open closeout. Delete is
an audited cancellation: prefer an explicitly allowed void; otherwise use an
explicitly allowed reversal. No journal is hard-deleted. Confirmations explain
the affected closeout and that no bank refund is initiated. Reconciliation and
clearance evidence remains in history. Both original and offset leave pending
clearance (`NOT_REQUIRED`). Only the active offset requires reconciliation
(`OUTSTANDING`); the original retains a prior `RECONCILED` state or becomes
`NOT_REQUIRED`. A replacement follows normal reconciliation and bank clearance,
without inheriting approval or auto-clear consent. Historical or
verified entries require the protected API correction grants, not merely a date
check or a severe alert. Approval requests remain separate; authorized
self-approval is unchanged. Dedicated invoice registration, inventory and loan
workflows remain authoritative.

### Checks

Checks manages invoice payments made by check.

CHECK or CHEQUE invoice payments (`INITIAL-PAYMENT` and `PAYMENT`) create an **outstanding check** and do **not** update the invoice `payment` / `balance`. The invoice payment is applied only when the check is marked **cleared**.

The Checks workspace is a read-only clearing directory. Settlement is performed
through the journal's permitted clearance command in Accounting → Pending
Clearance; it is independent of internal reconciliation. Status and audit data
come from the API and linked journal.

**Check number vs internal reference:** The UI always labels this **Check number**. On the backend that value is `paymentReference` (legacy `checkNumber` still dual-read/written). The portal normalizes it to `checkNumber` for UI/code. Keep it as a **string** so leading zeros are preserved when it carries into generated checks. `refNumber` is the **internal** transaction reference only — never use it as the paper check number.

Each check stores:

- Check number (UI `checkNumber` ← API `paymentReference`)
- Internal reference (`refNumber`)
- Amount
- Date posted
- Linked invoice
- Optional journal
- Status (outstanding or cleared)
- Cleared date
- Historical audit fields

### Zelle, Deposits, and Credit Cards (clearing directories)

These directories show bank-channel invoice receipts and their linked journal
settlement state. Outstanding bank receipts apply to invoice balances only through
the permitted journal-clearance command. The directories are read-only; internal
reconciliation and bank clearance are separate operations.

The API resources are `/v1/zelle-payments`, `/v1/deposits` and
`/v1/credit-card-payments`, with their documented read permissions. Current payloads
and independent journal commands are defined in `.reference/emsys-api/docs/swagger.json`.

**Auto-approve in Daily Income:** `autoClear` is the existing wire flag for
internal auto-reconciliation and requires `canReconcileJournal`. It does not grant
or substitute for bank clearance. The frontend must preserve that distinction
and never infer clearance rights from per-method update permissions. Bank invoice
payments and bank Income/Expense transactions do not send the ambiguous create
flag `autoClear` to request internal confirmation. Standalone internal reconciliation
is allowed by the confirmed policy above; backend/portal alignment remains pending.

**Auto-clear bank transactions:** the frontend-only `clearPaymentOnSave`
option defaults to false and requires `canClearJournal`. For PAYMENT,
INITIAL-PAYMENT, SALES (Income), and EXPENSE bank transactions, it creates the journal and then calls the existing
`POST /journals/clear` command with a UUID request ID. Clearance itself reconciles
atomically; do not add a separate reconciliation call or require its standalone
grant for this combined action. The option is never sent as a journal payload
field or mapped to `autoClear`. Changing the method or destination account resets
consent. If clearance cannot be confirmed after creation, report the saved payment
and direct the user to Pending clearance; never retry journal creation.

Each clearable payment stores:

- Payment reference (API `paymentReference`; UI label varies by method)
- Internal reference (`refNumber`)
- Amount
- Date posted
- Linked invoice
- Optional journal
- Status (outstanding or cleared)
- Cleared date
- Historical audit fields

### Chart of Accounts

Chart of Accounts (`/accounting/accounts`) opens from the **Chart of Accounts**
header action on Daily Transactions (left of Print), subject to chart-account
view permission. It has no separate Accounting sidebar entry.

The Chart of Accounts defines the different financial categories used throughout the accounting system.

Greenfield / forward-only cutover: tenants start from the canonical **30-record
seed** (system posting accounts + master hierarchy). **Legacy transactions and
legacy charts stay in the legacy system** as an archive; EMSYS records only new
postings after go-live. Legacy company charts are not migrated into EMSYS. The
portal workspace is **tree-first** (ERPNext-inspired hierarchy browse with Add
Child); a flat List view remains available for filters and pagination. See
`docs/chart-account-roles.md` for Group/Ledger and Cash/Bank/Receivable role
derivations.

This includes:

- Income accounts/groups
- Expense accounts/groups
- Bank accounts
- Other financial account categories

These accounts provide the structure used to classify and organize financial transactions.

**Cash and bank umbrellas:** `CASH ON HAND` is the default cash account; any ASSET account nested under it (via Parent account, any depth) is a user-defined cash account. A general `BANK` system account is the bank umbrella; user-defined bank accounts sit under it, and sub-banks under another bank. Cash income lands in a chosen cash account (default CASH ON HAND); bank receipts use a bank account (the general bank when none are defined). Cash expenses leave a chosen cash account; other expenses leave a chosen bank account. Cash-account selection, Debit card/Wire and non-cash expenses are behind `NEXT_PUBLIC_PAYMENT_ACCOUNTS_ENABLED` until the remaining acceptance work in `docs/payment-accounts-api-contract.md` is resolved.

**Credit-card processor clearing:** initial/subsequent invoice card payments,
other-income card receipts, and card refunds use the API's
`CARD PROCESSOR RECEIVABLE` asset. Receipt forms do not request or send a bank
account, including stale selections from another method. Cards retain the bank
clearance workflow: an outstanding invoice card receipt does not reduce its
invoice balance until cleared. Card-paid expenses still select their bank source.

### Invoice items

Invoice items (`/items`, opened from **Invoices → Invoice items**) are predefined
merchandise references that can be used when creating invoices.

They are not required for an invoice. They simply provide a convenient shortcut that allows workers to quickly select commonly used merchandise instead of entering the information manually every time.

### Containers

Containers manages the shipping containers used to transport customer merchandise.

Invoices and their associated merchandise can be organized into containers so the system can track which shipments are being transported together and where they are in the shipping process.

Identity code `name` is `{namePre}-{yy}` (for example `91-26`). Staff enter **`namePre`**; the API assigns the system business-year suffix on create. Edits may change the prefix and other logistics fields (`bookingNumber`, `transportCompany`, seal, dates, …) while keeping the existing year and server-owned `barcodeSequence` / `deliverySequence`. Legacy import maps `designation` → `name`, `booking_number` → `bookingNumber`, `trans_company` → `transportCompany` — see `docs/contracts/container_migration_instructions.md`.

The containers page KPI **Average value per container** is the mean **invoice merchandise total** (not container shipping `cost`) across containers that **departed** in the selected rolling window (`7d`, `30d`, `3m`, `6m`, `1y`). The portal reads `GET /v1/containers/stats/average-value?period=…`.

That aggregation:

1. Takes containers whose `departureDate` is in the rolling window (exclude future scheduled departures).
2. Assigns **non-void** invoices by `invoice.container._id`. Invoice digitize/`createdAt` date is **not** filtered.
3. Sums invoice detail merchandise totals, falling back to invoice `cost` when there are no details.
4. Averages across every departed container in the window. Containers with no invoices count as `$0`.
5. Returns `average`, `previousAverage`, `containerCount`, `totalValue`, plus `period` / `timezone` / window metadata.

### Complaints

Hidden portal-wide unless `NEXT_PUBLIC_COMPLAINTS_ENABLED=true` (sidebar, `/complaints`, related sections on appointment / employee / daily-route views, topbar complaint notifications, and unresolved sidebar badge). Code and API permissions remain in place for when the flag is turned on.

Portal route: `/complaints` (operations sidebar band with Containers, Reports, Customers, Vehicles, and Inventory when enabled). Staff log customer complaints taken by phone: caller, category, optional severity, subject, description, category-specific details from `GET /complaint-categories`, and at least one target (a directory employee, or a typed appointment / order / invoice / other reference). The API assigns the `C-YYYY-NNNNN` number.

**Business complaint types.** Every complaint is about one of three things: an **appointment** (employee behavior, prices, etc.), a **barcode item delivery** (pieces of an invoice: employee, damage, lost), or the company in **general** (employee behavior, overall service). Target workflow: choose the type; for appointments search the sender then pick the appointment; for deliveries search the invoice (optionally the barcodes); add zero or more employees; attach customer photos/videos as proof; then work the case through its status, a case history of everything done, and a written solution. The API still serves its generic built-in categories (appointment, delivery, billing, customer service, progress, quality, general, other) and lacks media upload, full history and an editable solution; the requested changes are B17–B19 in `docs/backend-handoffs/complaints.md`. The portal keeps the current model until they ship.

The red sidebar badge counts **unresolved** complaints: the API's `pending` flag (open, in progress, or waiting on the customer), read from `POST /complaints/search` `total`. It is independent of the per-user notification inbox (`GET /complaints/notifications`), which appears in the topbar notifications; opening an item marks it read for that user. The table defaults to the Unresolved view and can switch to All.

Workflow commands send the loaded `version` in `If-Match`; a 412 or 409 reloads the record. Open → In progress or Rejected; In progress → Waiting on customer, Resolved (summary + action taken) or Rejected; Waiting on customer → In progress or Rejected; Resolved → Closed or back to In progress; Rejected → Open; Closed → Reopen with a reason (`canReopenComplaint`). Assignee, severity and internal notes are editable until closed. Legacy linked-origin complaints (no `category`) are read-only.

Permissions: `canViewComplaint` (company-wide), `canViewOwnComplaint` (own `loggedBy` only — Appointment Supervisor), `canCreateComplaint`, `canUpdateComplaint` (`complaint`), `canReopenComplaint` (`complaint_reopen`). The API returns numeric user IDs for assignee, logger and timeline actors, and numeric employee IDs for targets. The portal shows names from the users / employees directories when the viewer can list them, otherwise `User #id` / `Employee #id`; returning name snapshots from the API would remove that lookup. Staff can replace what or who a complaint is about, add staff-only attachment links (HTTPS URL, type, size; the file stays with its host) and open Insights (category, employee, reopen and resolution-time summary for a UTC date range). Category administration is not in the portal.

### Employees

Employees groups the employee directory and its supporting catalogs in one sidebar section:

- Employees (`/employees`)
- Employee titles (`/employee-titles`): tenant job-title catalog with a name and active status; employees reference the title name. New tenants receive stock seed titles (for example Driver, Dispatcher, Warehouse, Support, Planner, Admin, Manager, Supervisor).
- Employee departments (`/employee-departments`): tenant department catalog with a name and active status; employees reference the department name. New tenants receive stock seed departments (for example Operations, Warehouse, Fleet, Customer Service, Administration, Accounting).

Renaming a title or department updates every employee in the company whose stored value matches the previous name. The API saves the catalog and employee changes in one transaction and rejects a rename if the old or new name identifies another catalog entry. The portal refreshes employee records after a rename.

Listing and create/edit are scoped to the signed-in user’s branch; users with branch list/CRUD permissions may list and CRUD employees for any branch (branch filter in advanced filters and form branch picker). Dropdowns and search pickers that load employees stay on the signed-in user’s branch unless the caller has those branch permissions, in which case a company-wide or explicit other-branch query is allowed.

On employee create, `active` is optional in the API payload: omitted defaults to active; explicit `false` stays inactive. The portal form defaults to active and always sends the chosen boolean.

### Users

Users groups portal login accounts and the company-wide audit log in one sidebar section:

- Users (`/users`)
- User Activity (`/user-activities`): audit log of who did what across the system

Listing and create/edit are scoped to the signed-in user’s branch; users with branch list/CRUD permissions may list and CRUD portal users for any branch (branch filter in advanced filters and form branch picker). Dropdowns and search pickers that load users stay on the signed-in user’s branch unless the caller has those branch permissions, in which case a company-wide or explicit other-branch query is allowed.

### Admin

Admin manages the company's system configuration and administrative information.

This includes:

- Roles and permissions
- Branches
- Users and employees
- Other administrative controls

System settings (`/settings`) open from the header / sidebar profile menus, not the Admin sidebar list.

#### User Activity (Users)

Replaces the legacy screen at `tenares.embarqueros.com` → `#menu/useractivities`.

Portal route: `/user-activities` (Users sidebar). The portal is a **read-only consumer** of activities recorded by the API.

The API exposes normalized user activity rows for the current company tenant through
`GET /v1/user-activities` and advanced search through
`POST /v1/user-activities/search`.

- Activities include timestamp, user, description, origin, entity `id`, quantity, and API-owned severity.
- Portal invoice “activity” timelines are **frontend-synthetic** (built from invoice create/payment/comment data) — not a system-wide audit log.

Do not confuse:

| Concept | Means |
| --- | --- |
| Users → User Activity | Company-wide audit of user actions (`origin` + entity `id`) |
| Invoice view → Activity | Per-invoice synthetic timeline in the portal only |

##### Portal rules (read-only consumer)

- Display `user.name` (and other activity fields) **exactly as returned** by list/search.
- Do **not** resolve, enrich, or “fix” actors by looking up users (or any other resource) client-side when `user.name` is an id, email, or empty.
- Do **not** write user-activity rows from the portal; the API owns the write path for all clients.
- The API classifies reconciliation as common, clearing and edits as uncommon (yellow), deletes and operational voids as rare (red), and transaction reversals and voids as severe (bold red).

##### Backend activity contract

1. **Data model** (every activity):
   - `timestamp` — when it occurred
   - `user` — who performed it; required shape:
     ```json
     "user": { "id": "<stable-user-id>", "name": "<canonical display>" }
     ```
     - `id` — always the EMSYS user id (consistent type across writers)
     - `name` — always a human display value (prefer email or full name; **never** put the raw numeric id in `name`)
   - `description` — human-readable action text
   - `origin` — module/entity type (`invoice`, `payment`, `income_statement`, …)
   - `id` — **entity** record id (with `origin`, identifies the referenced record; **not** a separate `invoice` field)
   - `quantity` — optional, only when relevant
   - `severity` — `common` | `uncommon` | `rare` | `severe` (API-owned; never computed on the frontend)
   - Document primary key: expose as `_id` / `activityId` so it does not collide with entity `id`

2. **Centralized severity mapping** (API decides from action type), e.g.:
   - Common — routine activity and reconciliation
   - Uncommon — edits, bank clearing, posting payments, closing daily incomes
   - Rare — deletes, operational voids, reopening cuadres
   - Severe — transaction reversals and transaction voids

3. **Write path** — record activities in the **API** on relevant mutations so all clients (portal, legacy, scripts) are covered. Frontend must not be the sole writer.

4. **TODO (API): Normalize `user` on every user-activity row**

   **Problem:** The same actor can appear as either a numeric id (`"73"`) or an email (`"elk@elk.com"`) in User Activity, depending on which write path recorded the row (e.g. legacy label/manifest writers vs newer invoice / income-statement / pickup writers). The portal only displays `user.name` and must not resolve this client-side.

   **Work items:**
   1. **Centralize the write helper** — one `RecordUserActivity` (or equivalent) that always builds `UserRef` from the authenticated user (`id` + email/fullName). Ban ad-hoc string/id-only actor writes.
   2. **Audit all activity writers** — especially label/barcode/manifest paths that still store a bare numeric id as the actor label; route them through the helper.
   3. **Legacy / historical backfill** — when mapping old rows, if `user` is only a numeric id, resolve to `{ id, name }` via the users table; if resolution fails, keep `id` and set `name` to a clear fallback (e.g. `User #73`), not the bare id alone when email is known.
   4. **Contract test** — list/search fixtures assert `user.id` and `user.name` are both present and `name` is not a pure numeric string when a user record exists.

   **Out of scope for portal:** frontend stays a read-only consumer; do not “fix” by looking up users client-side.

5. **Legacy alignment** — map historical user-activity rows into the new shape without dropping data:
   - `time_created` / `user`|`created_by` / `description_for_user`|`description` → `timestamp` / `user` / `description`
   - legacy `origin` labels (`Pickup`, `Customer`, `Invoice`) → collection origins (`pickups`, `customers`, `invoices`)
   - legacy activity row `id` → `legacyActivityId` (upsert key); entity `id` is parsed from the description (`#490153`), not the activity PK
   - legacy `amount` → `quantity` (including explicit `0.00`)
   - assign historical `severity` / `eventType` from action/type mapping
   - blank origin maps to `legacy`; the API retains the original mapped fields as storage-only source metadata
   - an exact and unique tenant username can resolve to an EMSYS actor snapshot; otherwise the API preserves the source label and omits the EMSYS user ID
   - Import procedure: `docs/contracts/user-activity-migration-instructions.md` (portal) and `emsys-api` `docs/contracts/legacy-to-new-user-activity-migration.md`

6. **List API** (portal directory):
   - `GET /v1/user-activities` — paginated list (default sort `timestamp:desc`)
   - `POST /v1/user-activities/search` — Stripe-style search (user, description, origin, entity `id`, severity, date range)
   - Permission: `canViewUserActivity`, granted to `Administrador`
   - OpenAPI/Swagger documents the model and endpoints

### Reports

Reports lives in the operations sidebar band with Containers, Customers, Vehicles, and Inventory / Complaints when those features are enabled.

Reports generates printable PDFs from operational records (pickup manifests, invoices, labels, income statements, journals, loans, and delivery manifests). The Reports workspace is the generate-and-download hub; print actions also live on those source workspaces.

The API only exposes generate endpoints (`POST /reports/{type}`) plus a public download (`GET /public/reports/{token}`). There is no list or CRUD collection of saved reports.

### Insights

Insights provides analytics and business intelligence that can help management improve operations and make better decisions. The Dashboard already surfaces these KPIs, so Analytics is not listed in the sidebar (the `/analytics` route may still exist for deep links).

Dashboard KPI insight panels and all-time weekday/month charts use `dashboard:view`:

- `GET /v1/insights/kpis?period=7d|30d|3m|6m|1y` — rolling current + previous windows in one aggregation per KPI (`newAppointments`, `newInvoices`, `newCustomers`, `departedContainers`, `averageValuePerContainer`)
- Containers **Average value per container** uses the dedicated `GET /v1/containers/stats/average-value` endpoint instead of the insights field
- `GET /v1/insights/histograms/{appointments|clients|invoices}` — weekday/month histograms in the company/app timezone
- `GET /v1/insights/invoices/senders` — requires invoice view permission. One tenant-scoped aggregation returns the sender with the most invoices and the greatest summed invoice cost for rolling `3m`, `6m`, `1y`, `5y`, and all-time windows. Void/reserved invoices and missing senders are excluded; stable sender ID is the identity across historical snapshot-name changes, with normalized name only as a legacy fallback. Invoice totals use integer USD minor units (`invoiceTotalMinor`).
- `GET /v1/insights/appointments/pending-by-city` — requires appointment view permission. One tenant-scoped aggregation groups current non-void, incomplete appointments by the saved sender address city. The response is bounded to 50 city buckets and preserves complete totals with separate unspecified-city and other-city counts.

Examples include:

- Driver/employee efficiency
- Route efficiency
- Income trends
- Expense trends
- Business trends
- Operational performance
- Shipping volume
- Other key performance indicators

The goal is to turn the operational and financial data collected throughout the system into useful information for decision-making.

### Daily route attribution and accountability

**Daily route = operational attribution and analytics. Supervisor = financial accountability and reconciliation. Inventory holders = one or more employees and/or a vehicle jointly responsible for one inventory assignment.** These stay independent; referencing a daily route never makes every crew member or the vehicle responsible for a record. Contract: `docs/daily-route-accountability.md`.

- **Inventory:** dispatched supplies keep the optional daily route for analytics and require at least one holder (single employee, several employees, a vehicle, or a vehicle with employees). "Use route vehicle and crew" is only a shortcut; users decide who is responsible. All holders share one assignment (20 boxes to a vehicle and two employees is 20 boxes, not 60); reconciliation clears it once for all holders and keeps the route reference.
- **Appointments and invoices** keep their NY daily-route / `receivedBy` association for analytics and receive history only; an appointment creates no financial accountability unless a payment is recorded. Invoice `dailyRoute` must not own later invoice journals.
- **INITIAL-PAYMENT** (invoice creation) uses the assignee chosen at creation (employee or route supervisor). The invoice may still store the NY receive route for recordkeeping / insights.
- **Later payments, surcharges, discounts, income and expenses** choose their own assignee per transaction. When attributed to a daily route, they register under that route's **single responsible supervisor**, never the whole crew. The recorded supervisor survives later route edits and is independent of the invoice’s creation route.
- **Barcode / invoice-item routes** are RD delivery routes and are separate from invoice `receivedBy` / `dailyRoute`.
- **Accounting → Pending Transactions** reconciles per supervisor (`employee`), payment method and collection date, and shows the journal’s own daily route when present.

The inventory ledger dispatch documents (`/inventory` workflow) still use a single destination holder; joint holders there await a backend ledger design.

### Daily-route supervisor terminology

Supervisor is the canonical crew role (`supervisor`) in API payloads, filters,
forms, tables and details. Daily routes expose `supervisor` alongside `driver`.
Driver/supervisor combined assignments and singleton lead-role behavior remain
supported. Deploy with the API supervisor contract change; legacy role data must
be migrated before switching clients.

### Closeouts and pending financial activity

Closeouts are opened explicitly using the server date and branch timezone.
RD/DR/DO branches supply currency/rate; other branches use USD/rate 1. Journals
use the current authorized location period, never a viewed historical date or
caller-selected old period. Closed periods remain read-only for membership;
later reconciliation and settlement do not reopen them. A closeout is a daily
entry window and operational summary, not a finalized accounting-period lock.
Registered amounts remain attributed to the entry day; status-based reconciled/
cleared breakdowns can update as existing transactions progress, with explicit
labels and audit history. Clearance must not count the receipt as new income again. The closeout summary
separately shows bank income receipts pending clearance and cleared bank receipts,
using live settlement status for that closeout even after closure. Its registered
entry-day totals remain unchanged. Cash, bank expenses, loans, transfers and
reversal offsets do not contribute to those two receipt totals.

Missing-period recovery follows `CLOSEOUT_REQUIRED`. Pending transaction inputs
must survive setup failure/cancellation and must not be reposted if already
committed. See `docs/transaction-triggered-closeouts.md` for remaining acceptance.

Accounting's two pending queues use server search, sorting, totals and scoped
permissions. Reconciliation checks internal custody; clearance settles bank
receipts. Backend versions and `allowedActions` govern edits and audited
corrections. Current unresolved work is in `docs/financial-controls.md`.

**Inventory → Pending Transactions** (`/inventory/pending-transactions`) tracks
posted supplies until every unit is accounted for. Reconciliations cover sold,
returned, damaged, lost, missing and stolen quantities; unaccounted stock stays
with its holder. Sold supplies can include payments and an unpaid collection
obligation. Notes explain losses and credit. Warehouse and responsible custodian
confirm before effects apply. Entries whose sales were recorded at dispatch
cannot record that revenue twice. This workspace has its own dispatch-list and
reconciliation permissions, independently of accounting access. Remaining cases
and contract decisions are in `docs/inventory-workflow.md`.

Journal summaries preserve currencies and exclude non-income/expense transfers,
discounts, surcharges and loans according to the shared classification helper.
Current contracts are defined in `.reference/emsys-api/docs/swagger.json`; pending implementation and
migration work is indexed in `docs/backend-api-gaps.md`.

### Add transaction starts the current closeout

Daily Income's Add transaction action is available with a selected branch and
journal-create/closeout-view permissions even when no closeout is open. The action
refreshes the server-selected current closeout. If missing (null or HTTP 404) or
closed, it requires `canCreateIncomeStatement` and posts to the documented
`POST /income-statements` endpoint with branch, currency, and rate only. No browser
or historical date is sent. RD/DR/DO branches show currency/rate setup; others use
USD at 1. Successful creation continues into transaction entry on desktop or
mobile using the returned closeout. Setup failures preserve the currency/rate
inputs and allow retry. Other lookup errors never trigger creation. Rapid clicks
are serialized, and changed company/user/branch context prevents continuation.

This implements setup **before transaction entry**. A draft rejected at submission
time with `CLOSEOUT_REQUIRED` (for example after midnight) is handled separately by
the closeout rollover dialog; this action does not automatically retry a journal
mutation or reopen a closed period. Backend creation must enforce the
reported server-date/timezone, stale-period closure, and concurrency invariants.

### Financial controls

Reconciliation records internal verification; bank
clearance records settlement and applies deferred invoice receipts. Backend
`allowedActions` and version checks govern direct edits, voids, notes and
reversals. Daily-route operators request protected changes through
`/change-requests`; authorized reviewers may approve their own requests. Explicit
closeout opening remains in place, and neither later verification nor settlement
reopens a historical period.

The shared desktop/mobile journal editor uses direct PUT only for an explicitly
eligible, outstanding, uncleared entry in the server-selected current open
closeout, with update permission and a valid expected version. Reconciled, cleared
or historical entries use an authorized, reason-confirmed atomic correction.
Missing reconciliation/version metadata and pending changes block generic
edits/cancellations; dedicated invoice, inventory and loan workflows stay separate.
An unconfirmed update keeps the draft open. Nonfinancial notes have their own
audited permission. Administrator roles do not bypass lifecycle eligibility.

### Protected daily-route records

“Street Team” refers to employees assigned to a dated daily route. Request actions
must be authorized by the API for that record; frontend role names and route
filters do not enforce ownership. The portal's shared workflow has entry points
from operational and customer detail views, validated target/version/action checks,
stable retries, and no journal hard-delete client. Customer requests reuse the
complete customer form; approval requires ordinary customer-update authority and
rechecks the source version.

Approval, assignment isolation, atomic corrections and audit invariants require
server enforcement. Their remaining acceptance cases are in
`docs/financial-controls.md`.

### Authentication context isolation

Redux transport keeps actor/company identity and a client context version. Login,
logout and actor/company transitions clear the prior Query cache and remount
child views so old rows and placeholder data cannot carry into a new context.
Ordinary token renewal preserves the context/cache. The central Axios client
rejects delayed responses and refresh retries from ended contexts and rebuilds
auth/company headers centrally. These controls do not undo committed server
mutations or replace API authorization. Real Firebase, stored workspace/draft
scope and local-origin CORS acceptance remain tracked under F03 in
`docs/backend-api-gaps.md`.
