# Customer migration instructions

Import Tenares customers into the tenant `customers` collection after checking
for duplicates. Identify each source row by its legacy numeric `id`. Store the
canonical row's ID as `legacyCustomerId` on the EMSYS customer. Do **not** use
portal `oldID` — that name is obsolete; the API bridge field is
`legacyCustomerId` only.

Source: `GET /api/customers/list/` (Tenares). Target: `customer.Customer`
(`emsys-api`).

## Merge duplicate customers

- Within the same tenant, merge rows when the names match after trimming and
  case-insensitive comparison and at least one nonblank phone number matches
  after API normalization. Compare all phone numbers across rows, including
  `phone1` against `phone2`. A name match alone or a phone match alone is
  insufficient.
- Keep one canonical EMSYS customer with all distinct normalized phone numbers
  and source addresses. Keep one primary phone when phones exist and one primary
  address when addresses exist.
- Preserve the mapping from every merged legacy customer ID to the canonical
  EMSYS customer. Use that mapping for import re-runs and for customer
  references in downstream appointment and invoice imports.
- Report conflicting customer types or account balances in the dry run for
  review before merging those rows.

## Required field map

| Legacy (Tenares) | Target (EMSYS) | Rule |
| --- | --- | --- |
| `id` | `legacyCustomerId` | Store the canonical Tenares ID. Generate a Mongo `_id` / `id` on first insert. Resolve merged IDs to the canonical customer on re-runs. |
| `phone1` | `phones[]` entry | Include when non-empty after trim. **`isPrimary: true`**. `type: "other"`. |
| `phone2` | `phones[]` entry | Include when non-empty after trim. **`isPrimary: false`** (unless `phone1` was empty — then this entry is primary). `type: "other"`. |
| `c_type` | `customerType` | Remap values (see below). Immutable after create in the new API. |
| `id_number` | `IDNumber` | Copy as string; treat `null` as `""`. |
| `account_bal` | `accountBalance` | Copy numeric balance as stored; do not recompute from invoices. |
| `created_by_id` | `createdBy` | Resolve against **Users**, not employees (see audit actors). |
| `user_modified_id` | `updatedBy` | Resolve against **Users**, not employees (see audit actors). |
| `address_id`, `address1`, `address2`, `apt`, `city`, `state`, `zipcode`, `country` | `addresses[0]` | Flatten into the **primary** address (see Address). |

### Phones

```txt
phone1 → { type: "other", number: <normalized phone1>, isPrimary: true }
phone2 → { type: "other", number: <normalized phone2>, isPrimary: false }
```

- Both phones use type **`other`** (not `mobile` / `home` / `business`).
- Omit blank / whitespace-only numbers from `phones[]`.
- If only `phone2` is present, that entry is primary.
- Normalize with the same phone normalizer the API uses for writes.

### `c_type` → `customerType`

Legacy and current enums are **not** the same integers.

| Legacy `c_type` | Meaning | Target `customerType` |
| --- | --- | --- |
| `0` | Sender | `1` |
| `1` | Receiver | `2` |

Do not copy `c_type` verbatim. `1` in Tenares is receiver; `1` in EMSYS is sender.

Sender vs receiver is **only** `customerType`. Do not use customer branch for that
distinction.

### Address → `addresses[0]` (primary)

Legacy keeps one address on each customer row. For a single row, import it at
`addresses[0]` with `isPrimary: true`. When merging rows, keep their distinct
addresses in `addresses[]` with the primary address first.

| Legacy | `addresses[0]` |
| --- | --- |
| `address_id` | `legacyAddressId` (or equivalent) — preserve for joins / upserts |
| `address1` | `address1` |
| `address2` | `address2` |
| `apt` | `apartment` |
| `city` | `city` |
| `state` | `state` |
| `zipcode` | `zipcode` |
| `country` | `country` |

```txt
addresses: [
  {
    legacyAddressId: <address_id>,
    address1, address2, apartment: apt,
    city, state, zipcode, country,
    isPrimary: true,
    active: <customer.active>
  }
]
```

- Always one primary address on import (`addresses[0].isPrimary = true`).
- Do not leave address fields on the customer root.
- Do not invent Google `location` / `verification` on import.
- Keep source `country` on the address as-is; do not rewrite it from branch.

### Audit actors (`createdBy` / `updatedBy`)

`created_by_id` and `user_modified_id` are **legacy user ids**, not employee ids.

- Resolve each id in the tenant **Users** collection / user directory.
- Write `core.User` references (`createdBy`, `updatedBy`) with at least `{ id, name }` when the user is found.
- If the id is `null` / missing / unresolved, omit that actor (or leave empty) and report unresolved user ids in the import review — do **not** look them up as employees.
- Import `users` before (or with) customers so these references can resolve.

## Supporting field map

| Legacy | Target | Rule |
| --- | --- | --- |
| `name` | `name` | Copy trimmed string. |
| `email` | `email` | Copy trimmed string. |
| `active` | `active` | Copy boolean. |
| `notes` | `notes` | Copy string. |
| `time_created` | `createdAt` | Parse `"YYYY-MM-DD HH:mm:ss"` into API timestamp. |
| `time_modified` | `updatedAt` | Same. |
| `branch_id` | — | **Ignored.** Customer import does not set or care about branch. |

## Explicit non-goals

- Do **not** write portal `oldID` on customers.
- Do **not** expose `legacyCustomerId` on customer list/detail JSON unless a later product decision changes `json:"-"`; it remains the Mongo import key.
- Do **not** map audit actors through the employees collection.
- Do **not** import or derive customer `branch` from Tenares `branch_id` (or from type/country). Sender/receiver is `customerType` only.
- Do **not** invent Google `location` / `verification` on import; leave unverified until staff verify in the portal.

## Import order / acceptance

1. Import (or seed) **users** so `created_by_id` / `user_modified_id` can resolve.
2. Dry-run customer import per tenant. Report duplicate groups, merge conflicts,
   unresolved users, unmapped `c_type`, and empty or placeholder names.
3. Upsert by canonical `legacyCustomerId`. Verify that each merged legacy ID
   resolves to the same EMSYS customer and a re-run creates no duplicates.
4. Spot-check:
   - `c_type: 0` → `customerType: 1` (sender)
   - `c_type: 1` → `customerType: 2` (receiver)
   - address fields live in `addresses[]` with one primary when present
   - `phone1` is primary on a single-row import, and all imported phone types are `other`
   - the same name and one shared normalized phone merge even when their phone slots differ
   - rows sharing only a name or only a phone remain separate
   - `IDNumber` / `accountBalance` match source
   - `branch_id` is unused; no customer branch is set from this import
