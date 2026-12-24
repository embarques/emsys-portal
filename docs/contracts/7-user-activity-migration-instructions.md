# User Activity migration verification in Portal

The Tenares User Activity history appears in **Users → User Activity**
(`/user-activities`) after EMSYS imports it into the selected company.
Follow the EMSYS API runbook at
`docs/contracts/legacy-to-new-user-activity-migration.md` for export,
preview, apply, and rerun reconciliation. [API PR #439](https://github.com/embarques/emsys-api/pull/439)

Portal reads `GET /v1/user-activities` for the directory and
`POST /v1/user-activities/search` when filters or search are active. Both
require the User Activity view grant. The API owns actor resolution, event
classification, and storage. The Portal does not call Tenares or write audit
rows.

| API field | What to verify in Portal |
| --- | --- |
| `activityId` | Stable activity row key allocated by EMSYS. The source row ID is retained as `legacyActivityId` in MongoDB. |
| `id` | Related legacy business number, if one was parsed. This is the entity ID shown in the directory. |
| `timestamp` | API UTC instant at millisecond precision, formatted by the Portal's existing audit-date formatter. |
| `description` and `origin` | Original human-facing description and the normalized collection name, for example `pickups`, `customers`, or `invoices`. |
| `quantity` | Source amount in its original units. Verify both an explicit zero and an absent amount. |
| `user.name` | Verified EMSYS display name when available, otherwise the preserved source actor label or legacy numeric fallback. |
| `severity` and `eventType` | API-assigned classifications. Creates are common, edits and completions uncommon, deletes rare. |

## Staging acceptance

1. Use a company with a completed rehearsal import. Sign in as a user with
   `canViewUserActivity` and open **Users → User Activity**.
2. Compare at least one create, edit, delete, and bulk completion with the
   export and the API readback. For example, a legacy invoice activity row
   `4547840` referencing invoice `#490153` with amount `180.00` should display
   entity ID `490153`, origin `invoices`, quantity `180`, and uncommon
   severity. The same imported activity retains its separate EMSYS row key
   on rerun.
3. Filter by entity ID, origin, date range, actor name, quantity, and
   severity. Verify server-side paging and that native activities continue to
   render. If an identity is unresolved, verify the source label without
   looking up actors in the Portal.
4. Switch to another permitted company and confirm the rehearsal rows stay
   scoped to their company. Verify a user without the grant cannot access the
   directory or read rows through the API.

Portal uses the normalized API response in staging and production. Adapter
tests also cover defensive handling of old fixtures with `time_created`,
`description_for_user`, and `amount`.

```sh
node --experimental-strip-types --test tests/unit/user-activity-route-change.test.mjs
```
