# Appointment Supervisor — role permissions (seed)

Seed contract for a new tenant role: **Appointment Supervisor**.

This document lists the **minimum permissions** required for the supervisor
workflow. Use it when adding the role to every company tenant database. Roles
are **company-scoped** (one role document per tenant DB). Branch access comes
from the user’s branch membership / assignment, not from separate per-branch
role copies.

Related product context: `APP_CONTEXT.md` (Appointments, Invoices, Route
Appointments, Change Requests, responsibility policy). Related API contracts:
`.worktrees/*/docs/contracts/assigned-workflow-permissions.md`,
`docs/assigned-invoice-api-contract.md`, `docs/financial-controls.md`.

---

## Role intent

The Appointment Supervisor:

1. Views appointments on daily routes where **their linked employee** is the
   designated **supervisor** (not driver/helper membership).
2. Marks those appointments **complete** (and may renumber / optimize stops on
   their assigned route).
3. Creates invoices with `canCreateInvoice` — **from blank** (walk-up / random
   clients) or **from an assigned appointment**. No appointment create.
   Numbering may use the company sequence **or consume** invoice numbers from
   the supervisor’s offline mobile pool.
4. Applies **payments** (initial and later) as journals where **they** are the
   responsible party — create and view **own responsible journals only**.
5. Does **not** create appointments, and does **not** directly edit invoices,
   senders, receivers, appointments, or journals — those edits go through
   **Change Requests**.
6. Logs **customer complaints** from the field (phone / on-route intake) and
   may view **only complaints they created** (`loggedBy` = self). Does **not**
   browse company-wide complaints, and does **not** update, resolve, or reopen
   cases — office / ops owns the case workflow.
7. Remains responsible for the appointments they work, the invoices they create,
   and the payments they post (defaults to linked employee; no responsibility
   reassignment grants).

### Hard prerequisites (not permissions)

| Prerequisite | Why |
| --- | --- |
| Active **employee ↔ user** link | Assigned appointment / invoice / payment scope resolves the authenticated user’s linked employee. Without it, assigned APIs fail closed. |
| Designated as daily-route **supervisor** | Driver/helper membership never grants Appointment Supervisor access. |

Do **not** seed `canLinkEmployeeUser` onto this role. Linking is an admin action.

**Offline invoice pool:** create auto-consumes numbers office assigned to them
(then falls back to company sequence). Pool remaining adjusts on claim/release.
They do **not** need `canViewInvoicePool`. They must **not** assign or generate
pool numbers for others.

---

## Workflow → minimum permissions

### 1) Open Route Appointments and view assigned stops

| Surface | Permission | Resource | Why |
| --- | --- | --- | --- |
| `/route-appointments`, map | `canViewAssignedAppointments` | `pickup` | List/search/detail limited to daily routes where linked employee is `supervisor`. |

**Do not grant** `canViewPickup` — that opens company-wide Appointments and
broad filters on Route Appointments.

Portal page gate: `PAGE_PERMISSIONS["/route-appointments"]`.
API: `GET/POST /pickups`, `GET /pickups/{id}` accept
`canViewPickup` **or** `canViewAssignedAppointments`.

---

### 2) Mark completion (and stop reorder / optimize)

| Action | Permission | Resource | Why |
| --- | --- | --- | --- |
| Complete assigned appointment | `canUpdateAssignedAppointments` | `pickup` | Completion sync (`POST /pickups/sync/{id}/complete`) and assigned PUTs. Cannot reassign or clear route. |
| Manual reorder / optimize finalize | same | `pickup` | Writes `orderNumber` on owned assigned pickups. |

**Do not grant** `canUpdatePickup` — that allows company-wide appointment edits
and route assign/clear.

Product rule: identity / party / merchandise field edits still belong on Change
Requests even though this update grant is required for **completion** and stop
order.

---

### 3) Create invoices (blank or from an assigned appointment)

One create grant covers both paths: blank invoices for walk-up / random clients,
and create-from-appointment on route stops. Supervisors do **not** create
appointments. Do **not** seed `canCreateAssignedInvoice` — `canCreateInvoice` is
enough.

| Action | Permission | Resource | Why |
| --- | --- | --- | --- |
| Blank or from appointment | `canCreateInvoice` | `invoice` | Ordinary invoice wizard (Invoices → Add, or from a route appointment). Covers random clients and assigned stops. |
| Invoice context from pickup | `canCreateInvoice` (+ assigned appointment view) | — | `GET /pickups/{id}/invoice-context` accepts ordinary invoice create with pickup view. |
| Initial payment with create | `canCreateJournal` | `journal` | Initial-payment sync needs journal **create**. |

Responsibility still defaults to the linked employee without assignment grants.

#### Invoice numbering / offline pool

Claim/consume is **automatic during invoice create**. `canCreateInvoice` already
authorizes pool `claim` / device `return`. The API prefers a number from the
signed-in user’s assigned offline pool, then falls back to the company sequence;
remaining pool count adjusts as numbers are claimed or released. Supervisors do
**not** need the Assign invoice numbers directory to create.

| Permission | Resource | Required? | Why |
| --- | --- | --- | --- |
| `canCreateInvoice` | `invoice` | **Yes** | Create + automatic claim/consume from own offline pool (or sequence fallback). |
| `canViewInvoicePool` | `invoice_pool` | **No** | Only opens the reserved-numbers directory / search. Optional if they should browse remaining numbers in UI. |
| `canAssignInvoicePool` | `invoice_pool` | **No** | Office assigns numbers to users; supervisors must not reassign. |
| `canGenerateInvoicePool` | `invoice_pool` | **No** | Company pool generation is office-only. |
| `canGenerateOwnInvoicePool` | `invoice_pool_self` | **No** | Default: office assigns; create consumes automatically. |

#### Supporting create grants

| Permission | Resource | Required? | Why |
| --- | --- | --- | --- |
| `canViewCustomer` | `customer` | **Yes** | Search / select sender or receiver. |
| `canCreateCustomer` | `customer` | **Yes** | Add sender/receiver on blank or appointment-linked invoices. |
| `canViewContainer` | `container` | **Yes** (picker) | Container dropdown list/read. |
| `canPrintInvoice` | `invoice` | Recommended | Print after create. |
| `canDisableAutomaticInvoiceNumber` | `invoice_manual_number` | **No** | Automatic numbering only (offline pool first, then company sequence). |
| `canApplyInvoiceDiscount` | `invoice_discount` | **No** unless product expands | Separately gated. |
| `canAssignInvoiceResponsibility` | `invoice_responsibility` | **No** | Defaults to linked employee / self-as-route-supervisor. |
| `canAssignPaymentResponsibility` | `payment_responsibility` | **No** | Same for INITIAL-PAYMENT collector. |

---

### 4) List / open responsible invoices

| Permission | Resource | Why |
| --- | --- | --- |
| `canOperateDailyRoute` | `daily_route_work` | Activates **route-scoped** operator mode: list/view invoices (and related pickup/journal reads) whose daily route supervisor **or** direct merchandise responsibility is the linked employee. Portal `/invoices` accepts this **or** `canViewInvoice`. |

**Do not grant** `canViewInvoice` as the primary grant — company-wide invoice
browse is broader than this role. Prefer `canOperateDailyRoute` for scope.

**Do not grant** `canManageDailyRouteRecords` — that exits scoped mode and
restores broad management behavior.

**Do not grant** `canUpdateInvoice` / `canDeleteInvoice` — invoice edits/voids
go through Change Requests.

---

### 5) Journals / payments (own responsibility only)

Supervisors may **create** and **view** journals where they are the responsible
party (linked employee / self as route supervisor). They must **not** browse or
mutate other collectors’ journals. Direct journal edit / void / reconcile /
clear is denied — corrections go through **Change Requests**.

`canOperateDailyRoute` (without `canManageDailyRouteRecords`) is what scopes
journal list/read/create to that responsibility set. Pair it with explicit
journal create/view grants below.

Payments start from Invoices (or Daily Income) and post into the branch Cuadre.
Supervisors may **view** the current closeout when one is open and **create**
today’s closeout when missing/closed so they can post. On any closeout they open
or view, they must see **only their own responsible journals** — not other
collectors’ lines, totals, or activity. That isolation comes from
`canOperateDailyRoute` journal scope (plus create/view journal grants), not from
income-statement CRUD alone.

| Permission | Resource | Why |
| --- | --- | --- |
| `canCreateJournal` | `journal` | Create PAYMENT / INITIAL-PAYMENT (and portal “Add payment”) attributed to self. |
| `canViewJournal` | `journal` | Read **own** responsible journals only (including when browsing a Cuadre). |
| `canViewIncomeStatement` | `income_statement` | See whether today’s Cuadre is open before posting. |
| `canCreateIncomeStatement` | `income_statement` | Open today’s Cuadre when none is open (or after rollover). |

Scoped operators may use exact payment-invoice lookup
(`GET /journals/payment-invoice/lookup`) without company-wide invoice browse.

**Do not grant**: `canUpdateJournal`, `canListJournal` as a substitute for
broad financial ops, `canReconcileJournal`, `canClearJournal`, `canVoidJournal`,
`canAnnotateJournal`, `canUpdateFinancialActivity`,
`canCreateFinancialAdjustment`, `canAssignPaymentResponsibility`. Journal
UPDATE/VOID → Change Requests.

**API/portal note:** closeout detail and Daily Income transaction lists must
filter to the linked employee’s responsibility when `canOperateDailyRoute` is
active without `canManageDailyRouteRecords`. Do not show branch-wide journal
grids to this role.

---

### 6) Change Requests (only path for protected edits)

| Permission | Resource | Why |
| --- | --- | --- |
| `canCreateChangeRequest` | `change_request` | Submit UPDATE/VOID proposals for appointments, invoices, customers (sender/receiver), and **own responsible journals**. |
| `canViewChangeRequest` | `change_request` | Open `/change-requests` and track own requests. Portal also treats create as sufficient to view; seed both for API clarity. |

**Do not grant** `canApproveChangeRequest` — reviewers / office approve.
`canOperateDailyRoute` already blocks self-approval in portal guards.

Customer profile updates: requester needs `canCreateChangeRequest` + ability to
**view** the customer (`canViewCustomer`). Approval still requires the
reviewer’s ordinary `canUpdateCustomer`.

---

### 7) Complaints (create + own-created view only)

Supervisors take complaint intake on route or by phone. They need `/complaints`
to submit and to track **their own** logged cases. Seed **own-view + create** —
do **not** seed company-wide `canViewComplaint` (same split as
`canViewAssignedAppointments` vs `canViewPickup`).

Scope rule (API authoritative): list, search, get-by-id, related-record
complaint sections, unresolved badge, and notifications under
`canViewOwnComplaint` must only expose complaints where **`loggedBy` is the
authenticated user**. Requests for another user’s complaint fail closed
(404/403). Company Insights stay office-only (`canViewComplaint`). Case
progression (status, assignee, resolve, reopen) stays with office / ops.

| Permission | Resource | Why |
| --- | --- | --- |
| `canViewOwnComplaint` | `complaint` | Open `/complaints` and read **own logged** complaints only (`loggedBy` = self). |
| `canCreateComplaint` | `complaint` | New complaint intake (blank or pre-linked from appointment / invoice / etc.). |

**Do not grant** `canViewComplaint` — that is company-wide complaint directory /
Insights. Prefer the dedicated own-view grant.

**Do not grant** `canUpdateComplaint` / `canReopenComplaint` — supervisors log
cases; they do not own resolve / reopen / assignment workflow.

**API/portal note:** `canViewOwnComplaint` must be added to the API permission
catalog and enforced on complaint list/search/get (and related surfaces). Portal
gates `/complaints` on `canViewComplaint` **or** `canViewOwnComplaint`. Until
the API permission + scope ship, do not treat own-only acceptance as done solely
because the role document was written.

---

### 8) Landing / shell (minimal)

| Permission | Resource | Why |
| --- | --- | --- |
| `canViewDashboard` | `dashboard` | Home route `/` page gate. |

---

## Canonical seed grant list

Seed these permission **documents** (by `name` + `resourceType`) onto the
**Appointment Supervisor** role in **every company** tenant. Additive seed;
do not strip unrelated roles.

```text
# Identity / shell
canViewDashboard              dashboard

# Appointments (assigned list + completion only — no create)
canViewAssignedAppointments   pickup
canUpdateAssignedAppointments pickup

# Invoices (blank + from appointment) + scope
canCreateInvoice              invoice
canOperateDailyRoute          daily_route_work
canPrintInvoice               invoice            # recommended
canViewContainer              container

# Customers (directory + invoice parties; no direct update)
canViewCustomer               customer
canCreateCustomer             customer

# Journals / payments (create + view own responsible only; edit via CR)
canCreateJournal              journal
canViewJournal                journal
canViewIncomeStatement        income_statement
canCreateIncomeStatement      income_statement

# Change requests (edits to invoices / parties / appointments / journals)
canCreateChangeRequest        change_request
canViewChangeRequest          change_request

# Complaints (create + own logged view — no company browse / update / reopen)
canViewOwnComplaint           complaint
canCreateComplaint            complaint
```

### Explicitly excluded (do not seed on this role)

```text
canViewPickup / canCreatePickup / canUpdatePickup / canDeletePickup
canCreateAssignedInvoice       # ordinary canCreateInvoice covers blank + from appointment
canUpdateInvoice / canDeleteInvoice / canSyncLegacyInvoices
canViewInvoice                 # prefer canOperateDailyRoute for scoped list
canManageDailyRouteRecords
canAssignInvoiceResponsibility / canAssignPaymentResponsibility
canUpdateCustomer / canDeleteCustomer
canApproveChangeRequest
canUpdateJournal / canReconcileJournal / canClearJournal / canVoidJournal
canAnnotateJournal / canUpdateFinancialActivity / canCreateFinancialAdjustment
canViewComplaint               # company-wide; use canViewOwnComplaint instead
canUpdateComplaint / canReopenComplaint   # office / ops owns case workflow
canViewAssignedDeliveries / canUpdateAssignedDeliveries   # Delivery Supervisor, not this role
canLinkEmployeeUser
canGenerateInvoicePool / canAssignInvoicePool / canViewInvoicePool  # office pool UI; create auto-consumes
canGenerateOwnInvoicePool
canDisableAutomaticInvoiceNumber  # offline pool + online sequence only
```

Optional ops expansions (only if product asks):

```text
canViewInvoicePool            invoice_pool        # browse own/reserved numbers UI only
canApplyInvoiceDiscount       invoice_discount
canViewReport                 report              # broader report center
```

---

## Seed shape (API)

Permissions already exist in the API catalog
(`internal/permission/seed/permissions.json`) and additive CLIs
(`seed-assigned-permissions`, `seed-workflow-permissions`). What is missing is
a **named role** that references this subset.

Suggested role document (per tenant DB `roles` collection):

```json
{
  "name": "Appointment Supervisor",
  "active": true,
  "permissions": [
    { "_id": "<resolved permission id for each grant above>" }
  ]
}
```

Spanish UI label may be localized in the portal; store a stable English role
`name` (or match existing tenant naming, e.g. `Supervisor de Citas`) consistently
across companies.

### Rollout sketch

```sh
# Ensure permission documents exist (already additive / safe to re-run)
go run ./cmd/cli db seed-assigned-permissions --company all --apply
go run ./cmd/cli db seed-workflow-permissions --company all --apply

# Then: additive role seed (new CLI or one-shot) that upserts
# "Appointment Supervisor" with the grant list above for --company all.
# Dry-run first; commit per tenant; do not replace Administrador / User grants.
```

After seed, assign the role to supervisor users and confirm each has an active
employee link. Refresh sessions (permission cache ≈ 60s on API).

### Branch note

Seeding “for all companies and branches” means:

1. **Every company tenant** gets the role + permission references.
2. Users keep working in their **signed-in branch**; no duplicate role per branch.
3. Payments use the branch Cuadre: view if open, create today’s closeout when
   needed; journal lines on that closeout are **own responsibility only**.

---

## Known implementation tension (completion vs scoped operator)

Product wants **both**:

- `canOperateDailyRoute` — scoped invoice/journal access and “edits via Change
  Requests”
- `canUpdateAssignedAppointments` — mark completion / reorder stops

Today:

1. **API** `DailyRoutePolicy` denies non-create mutations for route-scoped
   actors, including pickup completion / PUT, unless a dedicated exemption is
   added.
2. **Portal** `permissionIsGranted` returns false for any `canUpdate*` on
   `pickup` / `invoice` / `journal` while `canOperateDailyRoute` is present
   without `canManageDailyRouteRecords`, which hides completion controls.

**Seed the grants above anyway** (they are the correct long-term minimum). Before
relying on this role in production, API + portal need an explicit exception so
**appointment completion and stop-order updates** remain allowed under
`canUpdateAssignedAppointments` while identity/party invoice and customer
updates stay Change Request–only.

Until that exception ships, do not treat end-to-end supervisor acceptance as
done solely because the role was seeded.

---

## Acceptance checklist (per company)

- [ ] Role exists and is active
- [ ] All canonical grants resolved by id on the role
- [ ] Excluded grants absent (`canCreatePickup`, `canCreateAssignedInvoice`, `canAssignInvoicePool`, `canViewPickup`, `canViewComplaint`, etc.)
- [ ] Test user: role assigned + active employee link + supervisor on a daily route
- [ ] Route Appointments lists only their supervised routes
- [ ] Cannot create appointments
- [ ] Completion works (after scoped-update exception)
- [ ] Blank invoice create works for walk-up / random clients; responsibility defaults to self
- [ ] Invoice create from an assigned appointment works via `canCreateInvoice`
- [ ] Invoice create auto-claims from own offline pool (or sequence fallback); pool remaining adjusts; no pool directory required
- [ ] Cannot assign/generate invoice pool for others
- [ ] Can create/view own responsible journals/payments only (not other collectors’)
- [ ] On any open closeout, only own journals are visible (not branch-wide activity)
- [ ] Cannot directly edit/void/reconcile/clear journals; journal changes via Change Request
- [ ] Can view open closeout and create today’s Cuadre when needed to post payments
- [ ] Direct invoice / customer / appointment identity edit hidden or denied; Change Request create works
- [ ] Cannot approve Change Requests
- [ ] Can open `/complaints` via `canViewOwnComplaint` and create a new complaint (blank or linked)
- [ ] Complaints list/detail/related sections/badge show **only** complaints logged by that user
- [ ] Cannot open another user’s complaint by id (fail closed)
- [ ] Complaint Insights hidden / denied without `canViewComplaint`
- [ ] Cannot update / resolve / reopen complaints (`canUpdateComplaint` / `canReopenComplaint` absent)
```
