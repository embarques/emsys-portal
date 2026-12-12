# Containers API handoff — namePre, bookingNumber, transportCompany

Portal / cutover companion: `docs/contracts/container_migration_instructions.md`.

## Summary

Shipping containers need three contract fixes:

1. **Canonical field names:** `booking` → `bookingNumber`, `company` → `transportCompany`.
2. **Identity code:** `POST /containers` generates `name = "{namePre}-{yy}"` where `yy` is the API/system business year (e.g. `26` from `2026`). Clients send `namePre`, not the year.
3. **Mutable after create:** staff may edit `namePre` and other logistics fields; API keeps the existing year suffix and **never** lets clients overwrite `barcodeSequence` / `deliverySequence`.

## Create

```txt
POST /v1/containers
```

Required:

- `namePre` (normal create) **or** full `name` for import when preserving a historical designation
- `bookingNumber`

Optional: `containerNumber`, `sealNumber`, `itn`, `broker`, `transportCompany`, `cost`,
`departureDate`, `arrivalDate`, doc types.

Server:

- Composes `name` from `namePre` + system year when `name` is omitted
- Allocates `id`, audit fields
- Initializes sequences to `0` (ignore client-supplied sequences)
- Applies default sender/receiver doc types when omitted

## Update

```txt
PUT /v1/containers/{id}
```

- Accept `namePre` to rebuild `name` with the **existing** year suffix from stored `name`
- Accept other mutable fields (`bookingNumber`, `transportCompany`, dates, …)
- Preserve `barcodeSequence` and `deliverySequence` from the existing document

## Search / filters

Allow-list and docs should expose `bookingNumber` and `transportCompany`. Temporary
dual acceptance of `booking` / `company` is fine during rollout; prefer canonical
names in new clients.

## Migration / BSON

Extend the existing `MigrateLegacyContainerFields` aliases:

| From | To |
| --- | --- |
| `booking_number`, `booking` | `bookingNumber` |
| `trans_company`, `company` | `transportCompany` |
| `designation` | `name` |
| …existing seal / date aliases… | unchanged |

Read paths that already call `containerFromDocument` / normalize must keep working
for unmigrated documents.

## Portal expectations

- Create form: user enters **pre** only; year shown as assigned-on-save (or
  existing suffix when editing).
- Remove portal-side next-name allocation as source of truth.
- Dual-read `booking`/`bookingNumber` and `company`/`transportCompany` until API
  rollout is complete; write canonical names.

## Tests / docs

- Unit: compose name from pre + year; update pre keeps year; sequences preserved
- Import: full `name` accepted without re-stamping year
- Regenerate Swagger/Scalar when annotations change
- Update search allow-list tests
