# Predefined routes

Reusable named coverage filters for Appointments (cities, ZIP codes, and
inclusive ZIP ranges). Persisted at `/v1/predefined-routes`.

## Coverage syntax

Mixed ordered `content` list (comma-separated):

- City — any non-ZIP token; appointment match is exact and **case-insensitive**
- ZIP — `NNNNN` or ZIP+4 `NNNNN-NNNN`
- ZIP range — `NNNNN-NNNNN` (start ≤ end); matches sender ZIPs whose first five
  digits fall in the inclusive range (including ZIP+4)

## Migration

Tenares `list_routes` maps 1:1 with preserved ids. Follow
[predefined_routes_migration_instructions.md](./contracts/predefined_routes_migration_instructions.md).

API shapes: `.reference/emsys-api/docs/swagger.json` and
`.reference/emsys-api/docs/contracts/predefined-routes.md`.
