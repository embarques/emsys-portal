# Predefined routes migration instructions

Import Tenares pickup routes into the tenant `predefined_routes` collection for
the company cutover. These are appointment coverage filters (city / ZIP / ZIP
range), not daily routes or route crews.

Source: `GET /api/pickup/list_routes/` (Tenares ExtJS list).

Target: EMSYS predefined route document / `GET|POST /v1/predefined-routes`
(`emsys-api`).

Portal model: `src/lib/predefined-routes/types.ts`. Business context:
`APP_CONTEXT.md` (Predefined routes). API contract:
`.reference/emsys-api/docs/contracts/predefined-routes.md`.

## Goals

1. Map every legacy pickup route **1:1** into EMSYS with the **same numeric
   `id`**, `name`, and city coverage so appointment filters stay stable.
2. Allow operators to add ZIP codes and inclusive ZIP ranges
   (`NNNNN-NNNNN`) later without changing the route id.
3. Upsert safely so re-runs do not duplicate routes.
4. Keep city matching **case-insensitive**; ZIP / range matching follows the
   API (exact ZIP case-insensitive; ranges inclusive on the five-digit prefix,
   including ZIP+4).

## Prerequisites

1. Company / tenant exists; `x-company-id` is correct.
2. API build that supports `zipcodeRanges` derivation and
   `predefinedRoute.id` filter expansion (cities OR exact ZIPs OR ranges) is
   deployed.
3. Role permissions for `predefined_route` (view/create/update/delete; seed ids
   190–193) are present; refresh session permission cache after seeding.
4. Do **not** treat sample browser-only rows as production data. Do **not**
   auto-copy `legacy_routes` documents.

## Identity and upsert key

| Decision | Rule |
| --- | --- |
| Required | Preserve legacy numeric `id` as EMSYS predefined route `_id` / `id`. |
| Create | `POST /v1/predefined-routes` with explicit `id` in the body (API allocates only when `id` is omitted / `0`). |
| Re-run | Compare the saved route by ID and skip it if it matches. Update that ID only after confirming it identifies the same route. Stop on an unrelated ID collision. |
| Counter | The API allocates above the highest existing ID and the `predefined_routes_id` counter. After importing through ID **13** into a fresh tenant, the next ID is **14**. |

## Reviewed 1:1 map (Tenares → EMSYS)

Preserve spelling from the legacy `cities` field (including historical typos).
Normalize separators to comma+space in `content`. Leave ZIP / range lists empty
unless a reviewed ZIP plan is attached for that tenant.

| Legacy id | Name | Content (cities only for initial cutover) |
| ---: | --- | --- |
| 2 | MANHATTAN | MANHATTAN |
| 5 | BROOKLYN | BROOKLYN |
| 10 | BRONX | BRONX |
| 7 | QUEENS | FAR ROCKAWAY, LONG ISLAND CITY, QUEENS |
| 9 | 516 | BALDWIN, BRENTWOOD, CENTRAL ISLIP, COPEY, ELMONT, FREEPORT, HEMPTEAD, HICKSVILLE, HUNTINGTON, LONG BEACH, LONG ISLAND, MELVILLE, VALLEY STREAM, WEST ISLIP, WEST BABILON |
| 3 | 203 | BRIDGEPORT, FAIRFIELD, GREENWICH, NORWALK, STAMFORD, STRATFORD |
| 6 | WESTCHESTER COUNTY | MT VERNONT, NEW ROCHELLE, NEW YORK, OSSINIG, PORCHESTER, SLEEPY HOLLOW, TARRY TWOON, TERRY TOW, WECHESTER, WHITE PLAINS, YONKERS, YORK |
| 13 | 973 | ATLANTIC CITY, BAYONNE, BELLE VILLE, BLOOMFIELD, BLOONFIELD, CALDWELL, CARETER, CLIFTON, CLINTON, DOVER, EAST NEWARK, EAST ORANGE, EAST RUTHERFORD, ELIZABETH, GARFIELD, HACKENSAC, HALEDON, HARRISON, HILLSIDE, IRVINGTON, KEARNY, LINDEN, LITTE FERRY, LODY, LYNDHURST, MADISON, MAYWOOD, MONTCLAIR, NEW BRUNSWICK, NEW JERSEY, NEW MILFORD, NEWARK, NORTH ARLINGTON, NORTH PLANFIELD, NUTLEY, ORANGE, PASSAIC, PASSAIC PARK, PATERSON, PERTH AMBOY, PLAINFIELD, RAHWAY, RIDGEFIELD PARK, ROSELLE, ROSELLE PARK, RUTHERFORD, SADDLE BROOK, SOUTH AMBOY, STATEN ISLAND, TOTOWA, TRENTON, UNION, VERONA, WALLINGTON, WAYNE, WEST ORANGE, WOODLAND PARK |
| 4 | 201 | BERGENFIELD, BOGOTA, CLIFFSIDE PARK, DUMONT, EDGEWATER, ELMWOOK PARK, ENGLEWOOD, FAIR LAWN, FAIRFIELD, FAIRVIEW, FORT LEE, GLEN ROCK, GUTTENBERG, HASBROUCK HEIGHT, HAWTHORNE, HOBOKEN, JERSEY CITY, MAYWOOD, MOONACHIE, NEW JERSEY, NORTH BERGEN, PALISADES PARK, PARAMUS, RIDGEFIELD, SECAUCUS, TEANECK, UNION CITY, WEEHAWKEN, WEST NEW YORK |

Notes:

- Legacy `cities` strings sometimes repeat the same city; EMSYS normalization
  drops case-insensitive duplicates while preserving first-seen order.
- Whitespace inside names is collapsed (e.g. `WEST  ISLIP` → `WEST ISLIP`).
- Unused legacy ids (`1`, `8`, `11`, `12`, …) are not created.

### Example create payload

```json
{
  "id": 7,
  "name": "QUEENS",
  "content": "FAR ROCKAWAY, LONG ISLAND CITY, QUEENS"
}
```

### Optional ZIP / ZIP range additions (post-cutover)

Append to `content` (same mixed ordered list) and PUT the route:

```txt
..., 11101, 10001-10040
```

Rules:

- Exact ZIP: `NNNNN` or ZIP+4 `NNNNN-NNNN`.
- Range: `NNNNN-NNNNN` with start ≤ end (inclusive). An appointment matches
  only a valid five-digit ZIP or ZIP+4 whose five-digit prefix is in the range.
- Cities remain free text; appointment city match is case-insensitive.

## Required field map

| Legacy (Tenares) | Target (EMSYS) | Rule |
| --- | --- | --- |
| `id` | `id` / `_id` | Preserve exactly. |
| `name` | `name` | Trim. Required. |
| `cities` | `content` (+ derived `cities`) | Split on commas; trim; collapse inner whitespace; drop blank / case-insensitive duplicates. |
| — | `zipcodes` / `zipcodeRanges` | Derived by API from `content` when ZIPs / ranges are present. Do not send as authoritative write fields. |

## Import steps

1. Dry-run: build the nine payloads above; report duplicate ids, empty names, and
   any existing `predefined_routes` documents that collide.
2. Create each missing route with its explicit `id`. On a rerun, compare the
   saved name and ordered coverage and skip matching records. Reconcile any
   conflicts before updating an existing ID.
3. In a disposable tenant, create one route without an ID and verify its
   allocation is above the highest imported ID.
4. Smoke: Appointments → Route filter → each imported id returns pickups whose
   sender city matches (case-insensitive) or sender ZIP matches exact / range
   entries once ZIPs are added. Verify both range boundaries, ZIP+4 values inside
   the range, and exclusion of malformed values.
5. Confirm catalog `/predefined-routes` lists all nine rows with expected cities
   columns; ZIP column empty until ZIPs are added.

## Out of scope

- Daily routes / vehicle routes / barcode assign routes.
- Rewriting legacy city typos (optional cleanup is a separate reviewed edit).
- Deleting leftover `legacy_routes` documents (retire only after verification).

## Verification checklist

- [ ] Ids `2,3,4,5,6,7,9,10,13` exist with matching names
- [ ] City coverage matches the table (after duplicate/whitespace normalization)
- [ ] Appointment `predefinedRoute.id` filter is case-insensitive on cities
- [ ] Adding a ZIP and a `NNNNN-NNNNN` range to one route filters correctly
- [ ] Creating a new route in the portal allocates id ≥ 14
