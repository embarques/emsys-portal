# Customer migration instructions

Import each Tenares customer row into the tenant `customers` collection. Identify
the row by legacy numeric `id` stored as `legacyCustomerId`. Do **not** use
portal `oldID` — that name is obsolete; the API bridge field is
`legacyCustomerId` only.

Source: `GET /api/customers/list/` (Tenares). Target: `customer.Customer`
(`emsys-api`).

## Required field map

| Legacy (Tenares) | Target (EMSYS) | Rule |
| --- | --- | --- |
| `id` | `legacyCustomerId` | Keep the numeric Tenares customer id. New Mongo `_id` / `id` is generated. Upsert by `legacyCustomerId` so re-runs do not duplicate. |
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

Legacy keeps one address on the customer row. Import it as a **single** embedded
entry at `addresses[0]` with `isPrimary: true`.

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
2. Dry-run customer import per tenant; report unresolved users, unmapped `c_type`, and empty/placeholder names.
3. Upsert by `legacyCustomerId`; re-run must not create duplicates.
4. Spot-check:
   - `c_type: 0` → `customerType: 1` (sender)
   - `c_type: 1` → `customerType: 2` (receiver)
   - address fields live only on `addresses[0]` with `isPrimary: true`
   - `phone1` is primary; both phone types are `other`
   - `IDNumber` / `accountBalance` match source
   - `branch_id` is unused; no customer branch is set from this import
