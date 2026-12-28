# Tenares chart of accounts and transaction migration

**Status** — Review draft for the historical migration. The [account crosswalk](tenares-coa-migration-crosswalk.csv) covers the supplied page. Finance approval and a complete frozen export are required before importing history.

This is the historical migration path requested for Tenares. The [existing go-live checklist](coa-cutover-database-and-seeding.md) describes the separate forward-only path. Record the tenant's approved cutover choice before using either procedure. Use the same canonical EMSYS chart in both paths.

## 1. Source inventory and evidence

The supplied chart-of-accounts response reports 66 accounts. It contains 40 distinct IDs with start 0 and limit 40, leaving 26 advertised rows outside the supplied page. Source branch 1 (NY) has 13 rows, branch 2 (RD) has 24, and three rows have a null branch. The filtered income lookup in the request is for account search. Export the unfiltered catalog and all posting account IDs found in the historical journals.

The attachment's SHA-256 is `0fdeb94e299d180954919bfd90cc50581050ec1aa5cf38bc0738ea9f150825dd`. Keep the raw export in approved migration storage. The crosswalk excludes the list's balance field. Several list balances carry more than two decimal places, and the page does not establish their cutoff, currency basis or rounding. Use the signed source trial balance and frozen journal export for reconciliation.

| Export | Fields or checks needed |
| --- | --- |
| Complete account catalog | Stable ID, internal name, display name, type ID, parent, branch, system flag, normal side and archival status. Include inactive and hidden accounts referenced by journal history. Use a frozen export or deterministic pagination. Reconcile the advertised and exported counts and investigate differences. |
| Journal headers and lines | Source transaction ID and number, stable line ID, source account ID, debit or credit, original and normalized amounts, currencies and recorded rate, business date and closeout, branch, invoice or loan references, payment method and audit evidence. Include non-invoice sales, expenses, transfers, refunds and other transaction families in scope. |
| Invoice and bank settlement evidence | Invoice gross, discounts, surcharges, applied receipts, unapplied receipts and open balance. Include clearing and reconciliation status, timestamps, actors and source evidence where available. |
| Identity maps and control reports | Branch, invoice, employee, customer, loan and closeout IDs. Obtain a trial balance by account, branch and currency at the same cutoff, plus receivable and loan detail totals. |

Record a shared cutoff, timezone, source and target tenant identities, file hashes, counts and inclusion filters. Unresolved source identities or inconsistent cutoffs block the affected transactions from loading.

## 2. Approve the account crosswalk

Map by source tenant and source account ID. Use branch, account type, counterparty lines and funding evidence to resolve identity. Add an explicit branch crosswalk and verify which target branches match NY and RD. A null legacy branch needs a scope decision supported by history.

The CSV contains proposals. `PROPOSED_SYSTEM` identifies a candidate seeded account. `PROPOSED_CUSTOM` identifies a likely custom posting classification. `REVIEW` needs a classification or identity decision. Fill `approved_target_account_id`, `review_status`, `reviewed_by` and `evidence_ref` after Finance verifies the account. Record explicit approval and evidence for any many-to-one mapping. A verified reporting-only row can be excluded when the full journal export proves it has zero posting references.

| Source IDs | Review |
| --- | --- |
| 1, 9 | `1 EFECTIVO` is a cash candidate. Confirm its postings before mapping to canonical `1 CASH ON HAND`. `9 MATERIALES DE ALMACEN` is a warehouse supplies expense. It requires a separate target identity even if the target already has the legacy cash alias at ID 9. |
| 19 | `ABONO` is a legacy initial-payment account. Use complete invoice registration and receipt lines to establish its posting role. |
| 8, 53, 54, 55, 84 | `BANCO`, the Banreservas entries, `DOLARES`, and `GASTOS FINANCIEROS` have labels, notes or legacy types that need confirmation against their postings. |
| 52, 81 | `52 CHASE` is typed `RETIROS`. `81 BANCO CHASE` is typed `BANCO`. Preserve both source identities and review statements and journal lines before approving any consolidation. |
| 71, 80, 85 | The two RD `CAJA CHICA` entries have different IDs and are typed `BANCO`. Confirm their roles separately. Establish whether `EFECTIVO EN CAJA Y BANCO` receives postings or only appears in reports. |
| 20, 30 | The gasoline accounts have different scope. Preserve NY and RD attribution. |

## 3. Prepare the target in a disposable tenant

1. Capture the target accounts, branches, counters and any previously imported journals. Verify the isolated tenant identity, company mapping and closeout timezone.
2. Review the [canonical chart seed](backend-handoffs/legacy-chart-account-seed.md) and index prerequisites. Use the existing API seed path and preflight all protected IDs, names and master-chart parents. Stop for review when an existing ID or name conflicts. Seed the chart on the isolated target after preflight.
3. Resolve custom rows to an existing account with verified identity and scope or create them through the supported chart-account allocation path. Custom IDs are normally allocated from `31–9999`. Retain available legacy IDs only when the approved target import supports them and the ID is free or belongs to the same account. Confirm BANK parentage and posting code ranges with the [API chart contract](../.reference/emsys-api/docs/contracts/master-chart-of-accounts.md).
4. Verify each approved mapping points to an eligible posting account and has the correct type, branch, parent and active status. Preserve raw source account IDs and names as provenance. Version the final crosswalk alongside the export manifest.

## 4. Import transactions after the chart is approved

The current [legacy invoice sync](../.reference/emsys-api/docs/contracts/invoice-legacy-migration.md) copies selected invoice-linked journals and header balances. Its journal mapper uses the legacy `AccountChartID` as the journal account ID. A historical importer that consumes this crosswalk must resolve every source account ID first and retain source line IDs and labels separately. This handoff specifies the mapping and validation contract. Importer implementation and execution are separate work.

1. Generate a dry-run manifest with every source transaction and line accounted for as eligible, previously imported, excluded by an approved scope decision, or blocked. Report unmapped account or branch IDs, collisions, missing linked entities, currency/rate gaps and inconsistent journal groups. A partially mapped journal remains blocked as a whole.
2. Compare against previously imported history. The current bridge keys journals with `sourceSystem = legacy-api` and a `journal-transaction:<number-or-id>` source key. Compare existing source keys and line identities to the frozen export. Reuse matching prior imports and report differences for an approved decision. Count each source transaction once across the old and new import paths.
3. Validate each complete journal in its documented currency and precision. Preserve debit/credit direction, business dates, closeout membership and posted account snapshots. Compare normalized amounts to the source and investigate conversion or rounding differences. Use integer minor units for comparable ledger lines. Reject unbalanced groups on the approved basis. Assign line ordinals deterministically so retries reproduce the same lines.
4. Backfill journals and ledger lines through a dedicated historical import. Write fully scoped journal and ledger records atomically with stable source keys. Preserve original dates and audit evidence. Keep replay separate from operational posting, clearance and reversal commands, which can reapply invoice payments or assign today's closeout. Imported records retain their legacy lifecycle restrictions. Record committed checkpoints and verify an identical rerun creates zero additional rows. [Ledger adoption design](../transaction-ledger-mongo-spec.md#emsys-adoption-design)
5. Verify settlement separately from posting. Uncleared bank receipts remain unapplied to operational invoice balances. Carry application evidence for settled receipts and compare invoice balances to the source separately from posted receivables. Keep portal balances on the current read path until the ledger comparison and settlement-aware cutover are approved. [Financial controls](financial-controls.md)
6. Pick one balance basis at the cutoff. Full migrated history supplies the balances covered by that history. A truncated migration may require reviewed opening balances for periods outside its scope. Reconcile the opening-to-closing roll-forward to the source trial balance and avoid overlapping opening balances with imported history.

## 5. Acceptance and cutover

| Check | Acceptance evidence |
| --- | --- |
| Source completeness | All catalog pages and posting IDs are present or explicitly accounted for. Every in-scope journal line maps to an approved tenant-local posting account. |
| Accounting identity | Zero unresolved source/target collisions or unexplained many-to-one mappings. Seeded accounts match the API contract. Custom posting types, parentage and branch scope match the approved crosswalk. |
| Ledger parity | Match counts and debit/credit totals by tenant, branch, period, currency and mapped account. Reconcile signed trial balances at the cutoff. Sample legacy reversals, transfers, expenses, discounts and non-invoice income. |
| Operational parity | Compare applied/unapplied bank receipts, invoice and loan balances, and closeout and stock-linked activity in scope. Verify old closeouts and reversal links. |
| Safe replay and rollback | Retry an identical batch and verify stable IDs, identical counts and equivalent balances. Inject a failed line and show the journal and its effects roll back together. Verify tenant isolation and restore the isolated snapshot during rehearsal. |

Finance signs the crosswalk, exceptions and reconciliations. Engineering signs validation, replay and rollback evidence. The migration owner records the frozen source cutoff, target snapshot and read-switch decision. Pause the legacy feed during cutover so late writes respect the agreed boundary.
