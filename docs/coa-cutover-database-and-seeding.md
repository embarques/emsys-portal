# Chart of Accounts — Database & Seeding Go-Live Checklist

Status: forward-only cutover (legacy = archive; EMSYS posts from go-live only)  
Related: `docs/backend-handoffs/legacy-chart-account-seed.md`, `docs/chart-account-roles.md`, `APP_CONTEXT.md` (Chart of Accounts)

Use this checklist **per go-live company**. Mark each step when done. Do not mark a company complete until Database verification and Seeding verification both pass.

---

## Database

### 1. Indexes/constraints supporting parent lookups and “has children” checks

Goal: deletes and tree ops can answer “who is my parent?” and “do I have children?” without full-table scans, and the DB rejects orphaning structures.

- [ ] Confirm `chart_accounts` (or equivalent) has a **tenant/company-scoped** `parent_account_id` (or `parentId`) column that is nullable for roots.
- [ ] Add/verify an index on `(company_id, parent_account_id)` (or tenant-equivalent) so “list children of X” and “has children?” are O(index).
- [ ] Add/verify an index on `(company_id, id)` primary/unique lookup used by parent resolution.
- [ ] Confirm API delete path runs a **has-children** query using that index before delete (reject with a clear error if any child exists).
- [ ] Confirm API create/update path resolves parent by id within the **same company/tenant** only (no cross-tenant parent).
- [ ] Add a regression or SQL smoke test: insert parent + child → delete parent fails; delete child succeeds; re-query children of parent is empty.
- [ ] Document the exact error codes/messages the portal should surface for “has children” rejects.

**Done when:** parent lookup and child-existence checks are indexed, enforced in the API, and covered by at least one automated or scripted check.

---

### 2. Unique/protected identity for seeded system IDs/names per tenant

Goal: the 10 system posting + 20 master hierarchy identities cannot collide or be silently overwritten per company.

- [ ] Enforce **unique** `(company_id, id)` for chart accounts (system high IDs included).
- [ ] Enforce **unique** `(company_id, name)` for internal account names (at least for `systemAccount = true`; prefer company-wide uniqueness).
- [ ] Protect seeded rows: `systemAccount = true` (and master `templateLayer` / template version rows) cannot change **id, name, type, nonPosting, templateLayer, codeRange, customizationPolicy**, or be deleted.
- [ ] Preflight seed: if a required system **ID** is occupied by a different **name**, or a required **name** exists under a different **ID**, **abort** — do not renumber, merge, or overwrite.
- [ ] Confirm reserved IDs stay reserved:

| ID | Internal name |
|---:|---|
| 1 | `CASH ON HAND` |
| 2 | `ACCOUNTS RECEIVABLE` |
| 3 | `SALES DISCOUNTS` |
| 4 | `SALES` |
| 5 | `LOAN RECEIVABLE` |
| 4,000,000,001 | `CARD PROCESSOR RECEIVABLE` |
| 4,000,000,002 | `CHECKS TO DEPOSIT` |
| 4,000,000,003 | `CARD PROCESSING FEES` |
| 4,000,000,004 | `BANK` |
| 4,000,000,005 | `LOAN PRINCIPAL REDUCTIONS` |

- [ ] Confirm the normal chart-account ID counter does **not** allocate into reserved high IDs or overwrite master hierarchy IDs.
- [ ] Scripted verify after seed: all 10 posting rows have `systemAccount: true`, `default: true`, `branchAccount: false`, `nonPosting: false`, exact name/type.

**Done when:** uniqueness constraints exist, seed preflight fails loudly on collision, and identity update/delete on protected rows is rejected by the API.

---

### 3. No migration of legacy journal/chart rows into EMSYS

Goal: EMSYS CoA and journals are greenfield from cutover — legacy stays in the archive system.

- [ ] Confirm cutover policy for this company: **no** import of legacy chart accounts into EMSYS.
- [ ] Confirm cutover policy: **no** import of legacy journals / ledger lines into EMSYS.
- [ ] Disable or remove any migration job/flag that copies legacy CoA or journals into the EMSYS tenant DB for this company.
- [ ] Verify empty (or seed-only) chart before company custom accounts: after seed, count = **30** canonical records only (plus any intentional post-seed company accounts created in EMSYS).
- [ ] Verify journal tables have **zero** legacy-imported rows for this company at cutover (EMSYS journals only after go-live).
- [ ] Record in the company go-live log: “legacy CoA/journals = archive only; not loaded into EMSYS.”

**Done when:** ops attestation + DB counts show no legacy chart/journal import for the company.

---

### 4. Optional: `disabledAt` / `disabled` column if soft-delete is chosen

Goal: only if product chooses soft-deactivate instead of (or in addition to) hard delete for company-owned accounts.

Skip this entire section if hard-delete-with-guards is the chosen go-live behavior.

- [ ] Product decision recorded: soft-disable **yes/no** for go-live (default recommendation: defer; use hard delete guards first).
- [ ] If yes: add nullable `disabled_at` (timestamptz) and/or boolean `disabled` on chart accounts, company-scoped.
- [ ] Index active lists: e.g. `(company_id) WHERE disabled_at IS NULL` (or equivalent) so pickers stay fast.
- [ ] API: “delete” for company accounts becomes disable (or separate disable endpoint); system/master rows still cannot be disabled/deleted.
- [ ] API list/picker defaults **exclude** disabled accounts; admin list can include them with an explicit filter.
- [ ] Reject posting to a disabled account.
- [ ] Portal follow-up (after API ships): disable UI + clear “account disabled” errors — track separately from DB migration.

**Done when:** decision is documented; if enabled, column + indexes + API exclude/reject rules are live. If deferred, mark N/A and leave unchecked without blocking go-live.

---

### 5. Do not rewrite historical EMSYS journals for CoA UX (there should be none pre-cutover)

Goal: CoA tree/parent/display changes never backfill or mutate journal snapshots. Pre-cutover there should be no EMSYS journals to fix.

- [ ] Pre-cutover audit: journal/posting count for the company is **0** (or only known non-prod test rows that will be wiped).
- [ ] Confirm no migration/script rewrites journal `accountId` / account name snapshots when CoA parents or display names change.
- [ ] Confirm CoA edit (display name, parent on empty company accounts) does **not** trigger journal UPDATE jobs.
- [ ] After go-live: any account rename/reparent policy must leave existing journal lines pointing at the original account id; statement presentation uses stored snapshots or current account metadata by id — **no mass rewrite**.
- [ ] Add a release note / runbook line: “CoA UX changes must not rewrite journals.”

**Done when:** pre-cutover journal count is verified empty (or wiped), and no CoA tooling path updates journal history rows.

---

## Seeding

### 1. Run full chart-accounts seed per go-live company

Goal: every go-live company gets the canonical template via the supported CLI — not hand inserts.

- [ ] Obtain company id(s) for this go-live wave.
- [ ] For **each** company, run:

```bash
emsys-cli db seed --target chart-accounts --company <company-id>
```

- [ ] Use the API seed implementation (`SeedSystemChartAccounts` / equivalent) — do not hand-SQL the 30 rows.
- [ ] Capture CLI output (inserted/updated/skipped counts, errors) into the company go-live log.
- [ ] On failure: stop that company; do not proceed to portal verify or freeze legacy writes.

**Done when:** seed command exits successfully for every company in the wave and logs are retained.

---

### 2. Verify 30 records: 10 system posting + 20 master hierarchy `1.0.0`

Goal: canonical set is complete before any company-owned accounts are treated as the baseline.

- [ ] Query/count chart accounts with `systemAccount = true` (and/or seed markers) for the company → expect **30**.
- [ ] Verify **10** system **posting** accounts (`nonPosting = false`) with the IDs/names in Database §2.
- [ ] Verify **20** master hierarchy accounts: `nonPosting = true`, `systemAccount = true`, template version **`1.0.0`**.
- [ ] Spot-check layers: classifications Assets / Liabilities / Equity present; layer-3 parents include Cash & Cash Equivalents, Bank Accounts, Accounts Receivable, Notes Receivable, etc.
- [ ] Confirm no duplicate names among the 30 seeded rows.
- [ ] Record verification timestamp + operator in the go-live log.

**Done when:** counts and flags match 10 + 20 = 30 for template `1.0.0`.

---

### 3. Verify system parents/ranges

Goal: posting umbrellas hang under the correct master ranges; BANK stays the bank umbrella.

| Account | Expected master parent / behavior | Code range |
|---|---|---|
| `CASH ON HAND` | under Cash & Cash Equivalents | `1000-1099` |
| `ACCOUNTS RECEIVABLE` | under Accounts Receivable | `1200-1299` |
| `CARD PROCESSOR RECEIVABLE` | under Accounts Receivable | `1200-1299` |
| `CHECKS TO DEPOSIT` | under Accounts Receivable | `1200-1299` |
| `LOAN RECEIVABLE` | under Notes Receivable (Lender Loans) | `1300-1399` |
| `BANK` | **top-level** posting umbrella (not nested under master Bank Accounts for storage) | create path uses `1100-1199` for company bank codes |

- [ ] SQL or API inspect: cash → parent in `1000-1099`.
- [ ] AR family (IDs 2, 4000000001, 4000000002) → parent in `1200-1299`.
- [ ] Loan receivable → parent in `1300-1399`.
- [ ] `BANK` is top-level umbrella; master `1100-1199` governs **creation/code allocation** for company banks; company bank accounts parent under canonical `BANK`.
- [ ] Confirm `SALES`, `SALES DISCOUNTS`, `CARD PROCESSING FEES`, `LOAN PRINCIPAL REDUCTIONS` remain protected posting accounts **without** requiring a master balance-sheet parent.
- [ ] In portal Chart of Accounts (tree): visually confirm cash / AR / loan / bank structure matches the table above.

**Done when:** parent/range checks pass in DB **and** tree looks correct in the portal for that company.

---

### 4. Idempotent re-seed safe (no duplicates / ID collisions)

Goal: re-running seed is safe; collisions fail before writes.

- [ ] Re-run the same seed command for the company:

```bash
emsys-cli db seed --target chart-accounts --company <company-id>
```

- [ ] Expect: no duplicate rows; count still **30** system/master seed records (plus any company-created accounts unchanged).
- [ ] Expect: no identity changes (same id ↔ name pairs).
- [ ] Simulate collision in a **non-prod** copy only: occupy a system id with a wrong name → seed must **fail preflight** without mutating data.
- [ ] Confirm production runbook: on collision, stop for manual reconciliation — never force-overwrite.

**Done when:** second seed is a no-op success, and collision preflight is proven in non-prod.

---

### 5. Go-live checklist: seed → verify tree in portal → freeze legacy writes → post only in EMSYS

Execute **in order** per company. Do not skip steps.

1. **Seed**
   - [ ] Run `emsys-cli db seed --target chart-accounts --company <company-id>`.
   - [ ] Confirm CLI success + log retained.

2. **Verify tree in portal**
   - [ ] Sign in with a user that can view Chart of Accounts for that company.
   - [ ] Open CoA tree: confirm 30 seeded structure, cash/AR/loan/bank placement, master groups non-posting.
   - [ ] Optional smoke: create one **test** company ledger under a permitted parent (or defer until after freeze if policy forbids pre-go-live posts).
   - [ ] Confirm system accounts cannot be edited/deleted in UI (API is still authoritative).

3. **Freeze legacy writes**
   - [ ] Put legacy system in **read-only** (or disable finance write roles) for this company as of cutover datetime.
   - [ ] Confirm no dual-write job remains enabled for journals/CoA.
   - [ ] Announce cutover time to ops/accounting.

4. **Post only in EMSYS**
   - [ ] From cutover datetime, all new receipts/journals/loans/daily income post **only** in EMSYS.
   - [ ] Spot-check: create one real or UAT posting path that depends on seed (e.g. cash invoice payment or loan payment) and confirm it hits the canonical accounts.
   - [ ] Legacy UI used for **history lookup only**.

**Done when:** all four phases completed and signed off for the company.

---

### 6. Opening balances (if needed): one-time new-system entries only — not legacy history import

Goal: if balances must start non-zero on day one, enter them as controlled EMSYS journals against the new CoA — never by importing legacy ledger history.

Skip if opening balances are zero / not required.

- [ ] Finance decides whether opening balances are needed for this company.
- [ ] If no: record “opening balances = N/A” in the go-live log and stop.
- [ ] If yes: prepare a **one-time** opening-balance journal (or approved opening entry workflow) dated on/after go-live, using **only** EMSYS chart account ids from the seeded + company chart.
- [ ] Do **not** import multi-year legacy journal lines to “rebuild” balances.
- [ ] Prefer a single balanced entry (or small controlled set) per account or control total, with supporting worksheet stored outside EMSYS if needed.
- [ ] Post in EMSYS; reconcile control totals to the legacy archive trial balance **as of cutover** (manual compare — archive remains source for history).
- [ ] Lock/mark the opening entry as reviewed; do not leave an open migration pipeline.

**Done when:** either N/A, or opening entries exist only as new EMSYS postings with sign-off against archive control totals.

---

## Explicitly out of scope (do not do)

- Migrating legacy CoA or journals into EMSYS
- Reparenting/repairing old company charts for statement continuity in EMSYS
- Dual-write to legacy after cutover
- Rewriting EMSYS journal history for CoA display changes

---

## Per-company sign-off

| Field | Value |
|---|---|
| Company id / name | |
| Seed run at (UTC) | |
| Seed operator | |
| DB verification passed | ☐ |
| Portal tree verified | ☐ |
| Legacy writes frozen at (UTC) | |
| Opening balances | ☐ N/A ☐ Posted & reviewed |
| EMSYS-only posting from (UTC) | |
| Approver | |
