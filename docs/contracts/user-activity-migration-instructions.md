# User activity migration instructions

Import each Tenares user-activity row into the tenant `activity_log` collection
so Users → User Activity (`/user-activities`) shows the historical audit trail.

Source: `GET /api/users/user_activities/list/` (Tenares ExtJS list).  
Target: EMSYS activity documents / `GET|POST /v1/user-activities` (`emsys-api`).

Authoritative API mapper and import procedure live in the `emsys-api` repo:
`docs/contracts/legacy-to-new-user-activity-migration.md` (ships with
`MapLegacyActivity` in `internal/user_activity`).

Portal model reference: `src/lib/user-activities/types.ts`, adapters in
`src/lib/user-activities/api/user-activities-api.ts`. Business context:
`APP_CONTEXT.md` (User Activity).

## Goals

1. Bring every legacy activity into EMSYS without dropping description, actor,
   origin, amount, or timestamp (~3M rows for Tenares).
2. Upsert by `legacyActivityId` (legacy numeric `id`) so re-runs do not
   duplicate rows.
3. Leave the portal as a **read-only** consumer — never resolve actors
   client-side; never write activity rows from the portal.

## Required field map

| Legacy (Tenares list) | EMSYS API / portal field | Rule |
| --- | --- | --- |
| `id` | `legacyActivityId` (storage) / new `activityId` | Legacy `id` is the **activity row** PK, **not** the entity `id`. |
| `time_created` | `timestamp` | ISO-8601 → UTC. |
| `description_for_user` | `description` | Prefer over `description`. |
| `description` | `description` | Fallback. |
| `origin` (`Pickup`, `Customer`, `Invoice`, …) | `origin` (`pickups`, `customers`, `invoices`, …) | Normalize PascalCase labels to collection names. |
| `amount` (`"0.00"`, `"180.00"`) | `quantity` | Parse decimal; keep explicit zeros. |
| `user` / `created_by` | `user.name` (+ `user.id` when resolved) | Username string until import resolves `created_by_id`. |
| `created_by_id` (DB export) | `user.id` | Prefer when exporting from Postgres. |
| *(parsed from description)* | entity `id` | First `#<n>`; else `(#n)`; else first bulk-complete id. |
| — | `eventType`, `severity` | Inferred by API mapper from description verbs. |

### Example (production list sample)

```json
{
  "id": 4547840,
  "origin": "Invoice",
  "amount": "180.00",
  "description_for_user": "La factura #490153 fue editada. … Costo = 180.0",
  "time_created": "2026-12-09T17:47:30.493157+00:00",
  "user": "geraldine",
  "created_by": "geraldine"
}
```

Maps to:

```txt
legacyActivityId = 4547840
origin / collection = invoices
entity id = 490153
quantity = 180
user.name = geraldine (enrich at import/read when user record exists)
eventType = INVOICE_UPDATED
severity = uncommon
timestamp = 2026-12-09T17:47:30.493157Z
```

## Portal rules after migration

- Directory columns read the normalized EMSYS shape only.
- `normalizeUserActivity` tolerates legacy aliases (`time_created`,
  `description_for_user`, `amount`, PascalCase `origin`) for defensive
  fixtures — production traffic should already be migrated API rows.
- Display `user.name` exactly as returned. Do not look up users client-side.

## Prerequisites / order

1. Company tenant ready.
2. Users available for username / id enrichment when possible.
3. Entity migrations optional beforehand; historical entity `id` stores the
   **legacy business number** from the description, not a Mongo ObjectId.
4. API index on `legacyActivityId` before the full load.

## Out of scope for portal

- Import CLI / bulk writer (API ownership).
- Translating historical Spanish descriptions.
- Dual-reading the live Tenares list endpoint from the portal.
