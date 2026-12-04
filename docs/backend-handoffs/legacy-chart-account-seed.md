# Legacy migration: default chart-of-accounts seed

Status: backend implementation handoff  
Decision date: December 1, 2026

## Decision

Every company migrated from the legacy system must run the API's canonical
`chart-accounts` seed. The migration must not maintain a second, migration-only
list of defaults.

The seed installs:

1. the 10 protected system posting accounts listed below; and
2. the 20 protected, non-posting master-chart hierarchy records from template
   version `1.0.0`.

The expected canonical result is therefore 30 seeded records before any
company-owned accounts are considered. Legacy company accounts are preserved in
addition to these records; they are not replaced by the default seed.

## Required system posting accounts

These identities are global within each company's tenant database. IDs, internal
names and types are part of the accounting contract and must remain exact.

| ID | Internal name | Display name | Type | Posting purpose |
|---:|---|---|---|---|
| 1 | `CASH ON HAND` | Cash on Hand | `ASSET` | Default physical-cash account and umbrella for company cash accounts |
| 2 | `ACCOUNTS RECEIVABLE` | Accounts Receivable | `ASSET` | Outstanding customer invoice balances |
| 3 | `SALES DISCOUNTS` | Sales Discounts | `CONTRA-REVENUE` | Reductions of recognized sales revenue |
| 4 | `SALES` | Sales | `REVENUE` | Revenue recognized from invoice sales |
| 5 | `LOAN RECEIVABLE` | Loan Receivable | `ASSET` | Outstanding employee or business loans |
| 4,000,000,001 | `CARD PROCESSOR RECEIVABLE` | Card Processor Receivable | `ASSET` | Card receipts awaiting processor settlement |
| 4,000,000,002 | `CHECKS TO DEPOSIT` | Checks to Deposit | `ASSET` | Checks received but not yet deposited |
| 4,000,000,003 | `CARD PROCESSING FEES` | Card Processing Fees | `EXPENSE` | Fees retained by card processors |
| 4,000,000,004 | `BANK` | Bank | `BANK` | Default bank account and umbrella for company bank accounts |
| 4,000,000,005 | `LOAN PRINCIPAL REDUCTIONS` | Loan principal reductions | `EXPENSE` | Non-cash loss from forgiven loan principal |

Every record above must have:

- `systemAccount: true`
- `default: true`
- `branchAccount: false`
- `nonPosting: false`
- no branch assignment

The API must protect these records from deletion and from changes to their
identity, name, type, protected hierarchy metadata or accounting role.

## Master-chart hierarchy

Run the complete template seed, not only the 10 posting accounts. Template
`1.0.0` adds 20 immutable, `systemAccount: true`, `default: true`,
`nonPosting: true` hierarchy records across Assets, Liabilities and Equity.
Their layer-three parents and ranges are:

| Classification | Subtype | GL parent | Code range | Custom accounts |
|---|---|---|---|---|
| Assets | Current Assets | Cash & Cash Equivalents | `1000-1099` | Permitted |
| Assets | Current Assets | Bank Accounts | `1100-1199` | Permitted |
| Assets | Current Assets | Accounts Receivable | `1200-1299` | Restricted |
| Assets | Current Assets | Notes Receivable (Lender Loans) | `1300-1399` | Permitted |
| Assets | Current Assets | Prepaid Expenses | `1400-1499` | Permitted |
| Assets | Non-Current Assets | Property, Plant & Equipment (PP&E) | `1500-1699` | Permitted |
| Assets | Non-Current Assets | Intangible Assets | `1700-1799` | Permitted |
| Liabilities | Current Liabilities | Accounts Payable | `2000-2099` | Restricted |
| Liabilities | Current Liabilities | Credit Cards | `2100-2199` | Permitted |
| Liabilities | Current Liabilities | Accrued Liabilities & Short-Term Debt | `2200-2299` | Permitted |
| Liabilities | Non-Current Liabilities | Long-Term Debt (Borrower Loans) | `2600-2799` | Permitted |
| Equity | Equity | Share Capital & Retained Earnings | `3000-3499` | Restricted |

The seed assigns canonical posting accounts to these parents where applicable:

- `CASH ON HAND` → `1000-1099`
- `ACCOUNTS RECEIVABLE`, `CARD PROCESSOR RECEIVABLE`, and `CHECKS TO DEPOSIT` →
  `1200-1299`
- `LOAN RECEIVABLE` → `1300-1399`

The canonical `BANK` posting umbrella remains top-level. The `1100-1199` Bank
Accounts parent governs creation and code allocation, while persisted
company-created bank accounts are children of the canonical `BANK` umbrella.

The master hierarchy intentionally does not replace company Income, Revenue,
Contra-Revenue or Expense accounts. System `SALES`, `SALES DISCOUNTS`,
`CARD PROCESSING FEES`, and `LOAN PRINCIPAL REDUCTIONS` remain protected posting
accounts without a master balance-sheet parent.

## Legacy migration rules

### Preflight before writing

The migration must validate the complete 30-record template before inserting or
updating any seeded record. Stop the company migration for manual reconciliation
when either condition is true:

- a required ID is occupied by a different name; or
- a required internal name exists under a different ID.

Do not renumber a system account, overwrite the conflicting legacy account,
silently merge accounts by name, or rewrite historical journal snapshots.

### Preserve legacy identities and history

- Preserve all unambiguous company-created accounts and their IDs.
- Preserve historical journal and ledger account snapshots.
- Do not infer classification from a legacy display name alone.
- Do not silently move a legacy account whose classification or intended parent
  is ambiguous. Put it in a reconciliation report for reviewed mapping.
- Keep existing valid five-digit account IDs readable and referenceable.
- Advance the normal chart-account counter to at least 30, but keep tenant-created
  accounts in the normal low-ID allocation range. The reserved high IDs and
  master hierarchy IDs must not change tenant allocation behavior.
- Reparent existing top-level `BANK` accounts beneath the canonical `BANK`
  account only after the system-account preflight succeeds.

The known legacy `CASH ACCOUNT` record at ID 9, when it is a direct ASSET child
of `CASH ON HAND` ID 1, duplicates the default cash posting role. The portal hides
that exact legacy record when the canonical cash account exists. Migration must
not delete it or rewrite its historical postings automatically. Any consolidation
requires a separate audited financial migration.

### Idempotency and atomicity

Use the existing API seed implementation (`SeedSystemChartAccounts`) through the
supported CLI, rather than hand-written inserts:

```text
emsys-cli db seed --target chart-accounts --company <company-id>
```

The command must be safe to rerun. A collision must fail before template writes.
For the surrounding legacy migration, do not mark the company complete until
index migration, chart seeding and post-seed verification all succeed.

## Post-seed verification per company

The migration result should record the company/tenant, seed version, timestamp,
matched/updated/inserted counts, and any reconciliation failures. Verify:

1. all 10 required posting IDs have the exact name, type and protected flags;
2. all 20 hierarchy records exist with template version `1.0.0` and are
   non-posting;
3. the total canonical seed set is 30 records;
4. every seeded posting account is eligible for its intended posting path;
5. `BANK` is top-level and existing bank accounts are beneath it;
6. the system posting accounts have the expected master parents listed above;
7. the chart-account counter is at least 30 and does not collide with preserved
   tenant accounts;
8. no legacy account or historical journal snapshot was deleted or renumbered;
9. rerunning the seed produces no duplicates and no identity changes.

At minimum, run backend regressions for cash invoice creation/payment, invoice
discounts, check and card clearing, card settlement fees, loan issue/payment, and
loan principal reduction. These flows directly depend on the canonical accounts.

## Source of truth

This decision is derived from the current API implementation and contracts:

- `.reference/emsys-api/internal/chart_account/model.go` — stable IDs/names
- `.reference/emsys-api/internal/seed/chart_accounts.go` — canonical seed and
  collision behavior
- `.reference/emsys-api/internal/chart_account/template.go` — hierarchy and ranges
- `.reference/emsys-api/internal/seed/tenant_create.go` — new-tenant provisioning
- `.reference/emsys-api/docs/contracts/master-chart-of-accounts.md` — migration
  constraints
- `.reference/emsys-api/docs/accounting-rules.md` — posting behavior
- `docs/financial-controls.md` — loan principal-reduction dependency

If these sources diverge, the backend team must update the API implementation,
its canonical accounting rules, tests, and this handoff together. In particular,
the older accounting-rules table currently omits `BANK` and
`LOAN PRINCIPAL REDUCTIONS`; the seed implementation and its completeness test
define the current 10-account requirement.
