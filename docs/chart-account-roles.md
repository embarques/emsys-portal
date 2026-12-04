# Chart of account roles (EMSYS ↔ ERPNext)

Greenfield / forward-only cutover: tenants use the canonical **30-record chart
seed** (10 system posting accounts + 20 master-hierarchy groups). Legacy
transactions remain in the legacy system; EMSYS is for **new postings only**.
Legacy company charts are **not** migrated into this model.

## Group vs ledger

| Kind | EMSYS signal | ERPNext analogue |
| --- | --- | --- |
| Group | `nonPosting === true` or `templateLayer === 3` | `is_group` |
| Ledger | posting account (`!nonPosting`) | leaf account |

Groups organize the tree and allocate code ranges. Ledgers receive journal
postings.

## Behavioral roles (derived)

EMSYS does **not** store ERPNext’s free-form `account_type` field. The portal
derives roles in `src/lib/accounting/chart-accounts/account-roles.ts`:

| Role | Derivation | ERPNext `account_type` cousins |
| --- | --- | --- |
| Cash | `CASH ON HAND` + ASSET descendants | Cash |
| Bank | `type === "BANK"` | Bank |
| Receivable | system IDs 2, 5, 4000000001, 4000000002 | Receivable |
| Revenue / Contra / Expense / Liability / Equity / Loan / Asset | from `type` | Income / Expense / … |

Cash and bank pickers in Daily Income consume the same helpers via
`payment-accounts.ts`.

## Create flow

- Blank **New account** uses Classification → Subtype → Parent for balance-sheet
  types (master layer-3 parents).
- Tree **Add Child** prefills parent (and type) from the selected group or
  cash/bank umbrella (`create-from-parent.ts`).

## Future API (optional)

A persisted `accountType` on the API is **not** required for this UX. If added
later, keep it aligned with the derivations above and do not weaken the fixed
system umbrellas.

## Related

- `APP_CONTEXT.md` — Chart of Accounts
- `docs/backend-handoffs/legacy-chart-account-seed.md` — canonical seed contract
- ERPNext docs: [Chart of Accounts](https://docs.frappe.io/erpnext/chart-of-accounts)
