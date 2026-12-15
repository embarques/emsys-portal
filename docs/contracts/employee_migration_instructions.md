# Employee migration instructions

Import each Tenares employee row into the tenant `employees` collection for the
company cutover.

Source: `GET /api/employees/list/` (Tenares ExtJS list).  
Target: EMSYS employee document / `GET|POST /v1/employees` (`emsys-api`).

Portal model reference: `src/lib/employees/types.ts`, adapters in
`src/lib/employees/api/employees-api.ts`. Business context: `APP_CONTEXT.md`
(Employees).

## Goals

1. Bring every active legacy employee into EMSYS with stable identity for later
   route, invoice, delivery, inventory, complaint, and loan references.
2. Upsert safely so re-runs do not duplicate employees.
3. Seed title and department catalogs so employee forms and filters resolve.
4. Leave portal-only concepts empty when the legacy list has no source
   (`user` link, loans) rather than inventing values.

## Prerequisites (import order)

1. **Company / tenant** exists and `x-company-id` is correct for the import job.
2. **Branches** exist with the same numeric ids the portal already assumes for
   this company:
   - `1` → NY / USA (`code: "NY"`)
   - `2` → RD / DR (`code: "RD"`)
3. **Employee titles** catalog (`/employee-titles`) contains every distinct
   legacy `title` string that will be imported (or remapped — see catalogs).
4. **Employee departments** catalog (`/employee-departments`) contains every
   distinct legacy `department` string that will be imported (or remapped).
5. **Users** are optional for this import. Do **not** invent `employee.user`
   links from the legacy list; link accounts later via
   `PUT /employees/{id}/user-link` (or the portal Employees → user link UI).

Do **not** import loans, journal history, or daily routes as part of this
employee job. Those are separate migrations that must resolve employees by the
identity strategy below.

## Identity and upsert key

The public `POST /v1/employees` assigns the EMSYS employee ID. Use the ID
returned by the API. Keep the legacy ID in a separate, persistent migration
store. The employee API does not store `legacyEmployeeId`, and a normal employee
edit replaces the employee document and removes that field if it was written
directly to MongoDB.

### Durable mapping

Store one mapping per target company, source system, and legacy employee ID.
The migration store must enforce uniqueness on
`(companyId, sourceSystem, legacyEmployeeId)`. A completed entry contains the
numeric `emsysEmployeeId` and must survive job restarts and employee edits.
Back up the store and retain it for subsequent migrations. A per-run export or
log can support review, but the importer must read from the persistent store.

### Import and rerun

1. Look up the mapping for the current company, source, and legacy ID. For a
   completed mapping, verify that the target employee exists in that company and
   update that employee by its EMSYS ID when needed. Preserve fields owned by
   EMSYS, such as user links and loan balances, on reruns.
2. For an unmapped row, durably reserve the key as pending before sending
   `POST /v1/employees`. Only the worker that acquires the reservation may send
   the create. On success, record the returned EMSYS ID and mark the mapping
   complete.
3. If a create times out or the job stops before recording the returned ID,
   leave the reservation pending and reconcile the outcome before retrying.
   If the employee was created, verify its identity and record its ID. Send
   another create only after confirming the first did not create an employee.
   A missing mapped employee, an ambiguous match, or a conflicting mapping
   requires manual reconciliation. Names are insufficient to establish identity.
4. Route, invoice, delivery, inventory, complaint, and loan imports must use
   the completed mapping in the same company and source scope. Report missing
   or pending mappings and stop the affected records for review.

## Required field map

| Legacy (Tenares) | Target (EMSYS) | Rule |
| --- | --- | --- |
| `id` | `legacyEmployeeId` in the migration store | Pair the Tenares ID with the EMSYS ID returned by the API. |
| `name` | `name` | Trim. Required. Reject empty / whitespace-only names in dry-run. |
| `title` | `title` | Trim. Must match an active employee-title catalog **name** after catalog strategy (below). Required. |
| `department` | `department` | Trim. Must match an active employee-department catalog **name** after catalog strategy. Required. |
| `email` | `email` | Trim; omit or `""` when `null` / blank. |
| `phone` | `phones[]` | See Phones. |
| `address` | `address.address1` | Trim; `null` → `""`. |
| `city` | `address.city` | Trim; `null` → `""`. |
| `country` | `address.country` | Trim; keep source (`US`, `DO`, …). Do not rewrite from branch. |
| `region` | `address.state` | Trim; `null` → `""`. Legacy **region** → EMSYS **state**. |
| `zipcode` | `address.zipcode` | Trim; `null` → `""`. |
| `branch_id` | `branch.id` | Required. Must resolve to an existing branch (1 NY / 2 RD for Tenares). |
| `branch_name` | `branch.name` | Prefer the live EMSYS branch name for that id; use legacy name only as a fallback / review hint. |
| — | `branch.code` | Set from the EMSYS branch record (`NY`, `RD`, …), not from legacy (legacy has no code). |
| `date_hire` | `startDate` | Parse when present; `null` / blank → omit or `""`. |

### Phones

Legacy has a single nullable `phone` string.

```txt
phone → phones: [{ type: "other", number: <normalized>, isPrimary: true }]
null / blank → phones: []
```

- Type **`other`** (same default as customer migration when type is unknown).
- Omit blank / whitespace-only numbers.
- Normalize with the same phone normalizer the API uses for writes.

### Address object

Legacy keeps address pieces on the employee root. Import as one nested
`address` object (not a list):

```txt
address: {
  address1: <address>,
  address2: "",
  apartment: "",
  city: <city>,
  country: <country>,
  state: <region>,
  zipcode: <zipcode>
}
```

- Do not invent `address2` / `apartment` from this endpoint.
- Keep source `country` as-is; do not force `US`/`DO` from `branch_id`.

### Branch object

```txt
branch: {
  id: <branch_id>,
  name: <EMSYS branch.name for that id>,
  code: <EMSYS branch.code for that id>
}
```

| Legacy `branch_id` | Expected portal branch |
| --- | --- |
| `1` | NY / USA (`code: "NY"`) — sample name “Embarque Tenares” |
| `2` | RD / DR (`code: "RD"`) — sample name “Embarque Tenares (RD)” |

Fail the row (or the company dry-run) if `branch_id` is missing or does not
exist in EMSYS for that tenant.

## Catalog strategy (title / department)

EMSYS employees store **catalog names** as plain strings (`title`,
`department`). Forms load options from `/employee-titles` and
`/employee-departments`. Stock seeds (Driver, Supervisor, Warehouse, … /
Operations, Warehouse, Fleet, …) do **not** match Tenares free-text values.

Observed values on the first legacy page (40 of 187 — illustrative, not
company-wide):

| Legacy `title` | Count (sample page) |
| --- | --- |
| `supervisor` | 26 |
| `employee` | 14 |

| Legacy `department` | Count (sample page) |
| --- | --- |
| `driver` | 22 |
| `warehouse` | 14 |
| `office` | 4 |

**Choose one strategy before import (document which in the go-live log):**

### Option A — Preserve legacy strings (recommended for fidelity)

1. Before employee upsert, ensure each distinct legacy `title` exists as an
   active employee-title name (e.g. `supervisor`, `employee`).
2. Ensure each distinct legacy `department` exists as an active
   employee-department name (e.g. `driver`, `warehouse`, `office`).
3. Copy trimmed legacy strings onto the employee unchanged.

### Option B — Remap to stock EMSYS seeds

Publish an explicit map, for example:

| Legacy | Target title / department name |
| --- | --- |
| `title: supervisor` | `Supervisor` |
| `title: employee` | (pick seed, e.g. `Driver` / `Warehouse` by department — **must be decided**) |
| `department: driver` | `Fleet` or seed `Driver` title + department `Operations` — **must be decided** |
| `department: warehouse` | `Warehouse` |
| `department: office` | `Administration` or `Customer Service` — **must be decided** |

Do not ship Option B without a signed remap table. Unmapped values fail dry-run.

## Defaults for fields not on the legacy list

| EMSYS field | Import rule |
| --- | --- |
| `active` | `true` (legacy list sample has no inactive flag). If another legacy source marks terminated employees, honor that instead and set `endDate` when known. |
| `endDate` | Omit / `""` unless a trusted end-date source exists. |
| `user` | `null`. Link later; do not guess from name/email. |
| `totalLoanGiven`, `totalPaymentReceived`, `loanAmountOwed`, `loanBalanceUpdated` | Leave at API defaults (`0` / empty). Loan migration is separate and must attach to the resolved employee id. |
| `createdAt` / `updatedAt` | Let the API set on create, or set from a trusted legacy audit source if one exists outside this list endpoint. Do not invent timestamps. |
| `address.address2`, `address.apartment` | `""`. |

## Explicit non-goals / drop list

| Legacy / temptation | Rule |
| --- | --- |
| `num_line` | **Drop.** Display/order only. Do not store as business data. |
| Portal user link | **Out of scope** for this import. |
| Employee `cost` | **Removed** from EMSYS employees (API + portal). Do not import or invent. |
| Loan balances | **Out of scope** (separate accounting migration). |
| Daily route roles (driver / supervisor / helper) | **Out of scope.** Roles live on dated daily routes, not on the employee master. |
| Renaming people | Do not “fix” nicknames (PUPY, BEJE, …) on import; staff can edit later. |
| Duplicate display names | Allowed if legacy IDs differ (sample has two `PUPY` rows). Resolve identity through the company- and source-scoped mapping. |

## List API differences (source pagination)

When extracting from Tenares, page through the full set:

| Legacy list | Notes |
| --- | --- |
| `GET /api/employees/list/?page=&start=&limit=` | ExtJS style; sample uses `limit=40`, `totalCount=187`. |
| `_dc=` | Cache buster; ignore. |
| Envelope | `{ success, totalCount, data[] }` |

Import against the full `totalCount`, not a single page. Prefer a stable sort
(e.g. by `id`) for reproducible dry-runs.

## Dry-run report (required)

For each company/tenant, produce:

1. Source count and counts of mapped rows, proposed creates, and rows needing
   reconciliation.
2. Distinct `title` / `department` values and whether each exists in (or maps to)
   the catalogs.
3. Distinct `branch_id` values and resolution to EMSYS branches.
4. Rows with empty `name`, missing `branch_id`, or unmapped catalog values.
5. Duplicate names (informational only).
6. Phone normalize failures.
7. Duplicate source IDs, conflicting mappings, pending creates, and mappings
   whose target employee is missing.

Stop the company migration for manual reconciliation if required fields fail,
catalog or branch coverage is incomplete, or identity conflicts are unresolved.

## Acceptance checklist

- [ ] Titles catalog ready (Option A seeded **or** Option B remap signed).
- [ ] Departments catalog ready (same).
- [ ] Branches `1` / `2` (or company-specific map) resolve with correct `code`.
- [ ] Dry-run clean for name, branch, title, department.
- [ ] Verify each imported legacy ID has a completed mapping to the correct EMSYS
      employee in the company.
- [ ] In a non-production rehearsal, edit a mapped employee normally and verify
      the map still resolves the same EMSYS ID. Rerun the import against the same
      source set and confirm **0** new employees.
- [ ] Verify a pending create is reconciled before retry and that a downstream
      migration resolves the expected EMSYS employee ID from the map.
- [ ] Spot-check reshape, e.g. legacy id `6` BRONELY:
  - `title` / `department` as decided by catalog strategy
  - `branch.id === 1`, `branch.code === "NY"`
  - `address.city === "NEW YORK"`, `address.country === "US"`
  - `phones` empty when legacy `phone` was null
  - `active === true`, `user == null`, loan fields at defaults
- [ ] Spot-check RD row (e.g. id `10` IVO): `branch.id === 2`, `branch.code === "RD"`, `address.country === "DO"`.
- [ ] Confirm `num_line` was not persisted.
- [ ] Record the catalog strategy (A/B), source extract timestamp, row counts,
      mapping store location, and any identity exceptions in the company
      go-live log.

## Example transform

Legacy (Tenares list row):

```json
{
  "id": 6,
  "name": "BRONELY",
  "title": "supervisor",
  "department": "driver",
  "email": null,
  "phone": null,
  "address": null,
  "city": "NEW YORK",
  "country": "US",
  "region": null,
  "zipcode": null,
  "branch_id": 1,
  "branch_name": "Embarque Tenares",
  "date_hire": null,
  "num_line": 1
}
```

EMSYS create payload with Option A catalog strings:

```json
{
  "name": "BRONELY",
  "title": "supervisor",
  "department": "driver",
  "active": true,
  "branch": { "id": 1, "name": "New York", "code": "NY" },
  "address": {
    "address1": "",
    "address2": "",
    "apartment": "",
    "city": "NEW YORK",
    "country": "US",
    "state": "",
    "zipcode": ""
  },
  "phones": []
}
```

If EMSYS returns employee ID `412`, save this completed entry in the migration
store:

```json
{
  "companyId": "<target company ID>",
  "sourceSystem": "tenares",
  "legacyEmployeeId": 6,
  "emsysEmployeeId": 412,
  "status": "complete"
}
```

## Related follow-ups (not this document)

- Employee ↔ portal **user** linking for assigned-appointment / delivery scope.
- **Loan** balance import / cutover (attach to migrated employee ids).
- Daily **route** / invoice **supervisor** migrations that depend on employee
  identity.
- Portal field mapping canvas (analysis aid): Cursor canvas
  `legacy-vs-emsys-employees`.
