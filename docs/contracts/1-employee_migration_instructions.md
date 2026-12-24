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

EMSYS allocates the employee ID. The API's operations CLI saves the employee
and its legacy-to-EMSYS ID mapping in one transaction. Its tenant collection,
`legacy_employee_id_mappings`, is separate from employee documents, so edits in
the Portal preserve the mapping. The public employee API does not accept or
return `legacyEmployeeId`.

### Durable mapping

Each entry is uniquely keyed by the target company ID, source system
(`tenares`), and legacy employee ID. Back up the mapping collection with the
tenant database and retain it for later migrations. A CLI report can be exported
for downstream jobs, and the persistent collection remains the source of truth.

### Import and rerun

1. Assemble all source pages into one frozen JSON extract. Run the read-only
   preview using the [API import commands](https://github.com/embarques/emsys-api/blob/dev/CLI.md#tenares-employee-import).
2. Review the results, apply with the UID of a prepared tenant audit user, and
   record the mapping export and source extract in the cutover log. Keep both
   in restricted storage.
3. After an interruption, rerun the same command with the same extract. A
   committed row reports `existing` and retains any Portal edits. A mapping
   whose employee is missing requires manual reconciliation.
4. Route, invoice, delivery, inventory, complaint, and loan imports must resolve
   each legacy employee from the same company and source. Stop records with
   missing mappings for review.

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
| `date_hire` | `startDate` | Use `YYYY-MM-DD` or RFC3339 when present. Blank and null dates are omitted. |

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

Approve the remap table and apply it to the frozen extract before running the CLI. Unmapped values fail the preview.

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
7. Duplicate source IDs and mappings whose target employee is missing.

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
- [ ] Verify interrupted imports can be resumed and that a downstream migration
      resolves the expected EMSYS employee ID from the map.
- [ ] In the Portal, check that an imported employee appears in the expected
      branch directory, opens and saves normally, and shows up in an assignment
      picker when active and eligible for that workflow.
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

Employee fields written by the CLI with Option A catalog strings:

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

If EMSYS allocates employee ID `412`, the CLI records this ID pair. The JSON
report groups it under the company and source system:

```json
{
  "companyId": "<target company ID>",
  "sourceSystem": "tenares",
  "rows": [
    { "legacyEmployeeId": 6, "emsysEmployeeId": 412, "status": "created" }
  ]
}
```

## Related follow-ups (not this document)

- Employee ↔ portal **user** linking for assigned-appointment / delivery scope.
- **Loan** balance import / cutover (attach to migrated employee ids).
- Daily **route** / invoice **supervisor** migrations that depend on employee
  identity.
- Portal field mapping canvas (analysis aid): Cursor canvas
  `legacy-vs-emsys-employees`.
