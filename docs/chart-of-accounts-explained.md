# Chart of Accounts, explained simply

This is a working guide. Read it top to bottom. Each section answers one question, then the next section uses that answer.

Related technical notes: `docs/chart-account-roles.md`, `docs/backend-handoffs/legacy-chart-account-seed.md`, and the API posting rules in `.reference/emsys-api/docs/accounting-rules.md`.

---

## 1. What problem this solves

The business does many kinds of money events:

- a customer pays an invoice
- a worker records rent
- cash moves from the drawer to the bank
- an employee receives a loan

If every event was stored as “$40 happened,” nobody could later answer:

- How much cash do we have?
- How much do customers still owe us?
- How much did we earn from shipping?
- How much did we spend on fuel?

The **chart of accounts** is the company’s list of labeled buckets. Every money event is written into two or more of those buckets. That write is called a **journal**.

Open it from Daily Transactions → **Chart of Accounts** (`/accounting/accounts`).

---

## 2. The only two kinds of rows you will see

Every row in the chart is one of these:

| Kind | What it does | Can a transaction land here? |
| --- | --- | --- |
| **Folder** (group) | Organizes the tree. Owns a number range. | No |
| **Bucket** (ledger) | Holds real balances. | Yes |

A simple picture:

```text
Assets                          ← folder
  Current Assets                ← folder
    Cash & Cash Equivalents     ← folder, codes 1000–1099
      Cash on Hand              ← bucket. Money can land here.
        Petty cash              ← bucket you can add. Money can land here.
```

Rule to remember: **folders organize. Buckets receive money.**

If you try to post a journal to a folder, the system rejects it.

---

## 3. How to read one account

Each account has several labels. They do different jobs.

| Label | Plain meaning | Example |
| --- | --- | --- |
| **ID** | Permanent internal identity. Journals store this. | `1` for Cash on Hand |
| **Name** | Internal system name. Usually uppercase. | `CASH ON HAND` |
| **Display name** | What staff see in the portal. | `Cash on Hand` |
| **Code** | 4-digit filing number for company buckets. | `1101` |
| **Type** | What kind of bucket it is. | Asset, Bank, Expense, Revenue… |
| **Parent** | Which row it sits under. | Cash on Hand sits under Cash & Cash Equivalents |
| **System** | Built in. Protected. | Cash on Hand, Sales, Bank… |

The **ID never changes**. Journals remember the ID. Once a journal uses a bucket, its details are locked.

The **code** is for humans and reports. Codes must be unique in the company.

---

## 4. Account types, in everyday language

| Type | Everyday meaning | Typical examples |
| --- | --- | --- |
| **Asset** | Something the company has or is owed | Cash, customer balances, prepaid rent |
| **Bank** | Money sitting in a bank | Chase checking |
| **Loan** | Money an employee or business still owes back | Branch employee-loan bucket |
| **Liability** | Something the company owes | Credit cards, short-term debt |
| **Equity** | Owner’s stake | Share capital |
| **Revenue** | Money earned | Invoice sales, other income |
| **Contra-revenue** | Reduces earned money | Sales discounts |
| **Expense** | Money spent to run the business | Fuel, rent, card fees |

Two special umbrellas behave like both a bucket and a folder:

- **Cash on Hand** is a real cash bucket **and** the parent of extra cash buckets.
- **Bank** is a real bank bucket **and** the parent of company bank buckets.

Anything nested under Cash on Hand is treated as cash. Anything with type Bank is treated as bank.

---

## 5. The default chart: 30 starter rows

A new company starts with **30 seeded rows**:

1. **20 folders** — the master tree for Assets, Liabilities, and Equity
2. **10 buckets** — the accounts the posting engine already knows how to use

After that, the company adds its own buckets. Legacy charts and old journals stay in the old system. EMSYS records new postings from go-live.

### 5.1 The 20 folders

These folders are locked. Nobody edits or deletes them.

```text
Assets
  Current Assets
    Cash & Cash Equivalents                 1000–1099    you may add buckets
    Bank Accounts                           1100–1199    you may add buckets
    Accounts Receivable                     1200–1299    locked; system buckets only
    Notes Receivable (Lender Loans)         1300–1399    you may add buckets
    Prepaid Expenses                        1400–1499    you may add buckets
  Non-Current Assets
    Property, Plant & Equipment (PP&E)      1500–1699    you may add buckets
    Intangible Assets                       1700–1799    you may add buckets

Liabilities
  Current Liabilities
    Accounts Payable                        2000–2099    locked; no company buckets
    Credit Cards                            2100–2199    you may add buckets
    Accrued Liabilities & Short-Term Debt   2200–2299    you may add buckets
  Non-Current Liabilities
    Long-Term Debt (Borrower Loans)         2600–2799    you may add buckets

Equity
  Equity
    Share Capital & Retained Earnings       3000–3499    locked; no company buckets
```

“Locked” folders are **restricted**. The system uses them. Staff cannot hang extra company buckets under them.

### 5.2 The 10 starter buckets

These are the accounts day-to-day posting already depends on.

| ID | Display name | Type | What it is for |
| ---: | --- | --- | --- |
| 1 | Cash on Hand | Asset | Default physical cash. Also the cash umbrella. |
| 2 | Accounts Receivable | Asset | Unpaid customer invoice balances |
| 3 | Sales Discounts | Contra-revenue | Discounts that reduce sales |
| 4 | Sales | Revenue | Invoice sales |
| 5 | Loan Receivable | Asset | Seeded loan receivable bucket |
| 4,000,000,001 | Card Processor Receivable | Asset | Card payments waiting to settle |
| 4,000,000,002 | Checks to Deposit | Asset | Checks received, not yet in the bank |
| 4,000,000,003 | Card Processing Fees | Expense | Fees kept by the card processor |
| 4,000,000,004 | Bank | Bank | Default bank. Also the bank umbrella. |
| 4,000,000,005 | Loan principal reductions | Expense | Loss when loan principal is forgiven |

### 5.3 Where those 10 buckets sit in the tree

Some starter buckets hang under a master folder. Some sit at the top of the tree because Income and Expense live outside the Assets/Liabilities/Equity template.

```text
Assets
  Current Assets
    Cash & Cash Equivalents
      Cash on Hand                         ← starter bucket, and cash umbrella
    Bank Accounts                          ← folder used for bank codes 1100–1199
    Accounts Receivable
      Accounts Receivable                  ← starter bucket
      Card Processor Receivable            ← starter bucket
      Checks to Deposit                    ← starter bucket
    Notes Receivable (Lender Loans)
      Loan Receivable                      ← starter bucket
    Prepaid Expenses                       ← empty until the company adds buckets
  Non-Current Assets
    PP&E                                   ← empty until the company adds buckets
    Intangible Assets                      ← empty until the company adds buckets

Liabilities
  ... starter folders only

Equity
  ... starter folders only

Bank                                       ← starter bank umbrella, top-level
Sales                                      ← starter revenue, top-level
Sales Discounts                            ← starter contra-revenue, top-level
Card Processing Fees                       ← starter expense, top-level
Loan principal reductions                  ← starter expense, top-level
```

One bank detail that looks odd at first:

- The **Bank Accounts** folder owns codes `1100–1199`.
- The actual **Bank** bucket stays at the top of the tree.
- Company banks are stored as children of **Bank**, not as children of the folder.

So when you open the tree, bank accounts live under **Bank**. When you create a bank, the system still uses the `1100–1199` range.

Income, expense, revenue, and contra-revenue accounts are also outside the master folders. A company can nest them under another account of the **same type**.

---

## 6. How a transaction is classified

Every journal uses the same recipe.

### Step A. Name what happened

The system first looks at the **transaction type**, not at the account names. Examples:

- Register invoice
- Pay an invoice
- Other income
- Expense
- Transfer
- Loan issued / loan paid / loan forgiven
- Discount / surcharge
- Refund / void

### Step B. Split the event into two sides

Accounting always writes two sides that add up to the same amount:

- **Debit** = this bucket went up, or this cost happened
- **Credit** = this bucket went down, or this income was recognized

You do not need the debit/credit vocabulary to use the portal. You do need this idea: **every event names where value came from and where it went.**

### Step C. Fill in the buckets

There are two ways a bucket gets chosen:

1. **The system chooses it.** Invoice sales always use Sales. Customer unpaid balances always use Accounts Receivable. Discounts always use Sales Discounts.
2. **A person chooses it.** Other income needs a revenue bucket. An expense needs an expense bucket. Zelle needs a bank. A transfer needs a “from” and a “to.”

### Step D. Check that the chosen bucket is allowed

The system then checks:

- Is this a real bucket, not a folder?
- Is the type right for this job? Expense transactions need an Expense bucket. Zelle needs a Bank bucket.
- If it is a cash or bank child, does it sit under the right umbrella?
- If the bucket belongs to a branch, does it match this closeout’s branch?

If any check fails, the journal is rejected.

### The classification recipe, as a sentence

> Look at the transaction type. Let the system fill in the locked buckets. Ask the user only for the buckets that this company is allowed to customize. Then write both sides so they balance.

---

## 7. Which transactions use which buckets

Use this as the map. “System” means the posting engine fills it in. “User” means staff pick it on the form.

### Invoice sale (register invoice)

What happened: we sold a shipment. The customer may pay some now, owe the rest, and get a discount.

| Side | Bucket | Who chooses |
| --- | --- | --- |
| Debit | Cash, bank, checks-to-deposit, or card processor, depending on payment method | Method + optional cash/bank picker |
| Debit | Accounts Receivable, for the unpaid remainder | System |
| Debit / credit | Sales Discounts and Accounts Receivable, if there is a discount | System |
| Credit | Sales | System |

Example: $100 invoice, $40 Zelle, $60 still owed.

```text
Chase Bank              +40
Accounts Receivable     +60
Sales                   +100 earned
```

The $60 is **not** new cash. It is a customer IOU.

### Later invoice payment

```text
Cash or bank            +25
Accounts Receivable     −25
```

This moves value between buckets. It does **not** create new sales. Sales were already recorded when the invoice was registered.

### Other income

Other income is money that is **not** an invoice.

| Side | Bucket | Who chooses |
| --- | --- | --- |
| Debit | Cash or bank, by payment method | Method + optional picker |
| Credit | A **company** Revenue bucket | User |

The starter **Sales** bucket is reserved for invoices. The other-income picker only offers company revenue accounts, so the company must create at least one, such as “Box sales” or “Storage fees.”

### Expense

| Side | Bucket | Who chooses |
| --- | --- | --- |
| Debit | Expense bucket | User |
| Credit | Cash or bank that paid it | User, with Cash on Hand as the cash default |

The company must create expense buckets such as Fuel, Rent, or Office supplies. The two starter expenses, Card Processing Fees and Loan principal reductions, are reserved for those specific jobs.

### Discount on an existing invoice

```text
Sales Discounts         cost of the discount
Accounts Receivable     customer owes less
```

Staff do not pick accounts. The system uses the two starter buckets.

### Surcharge on an existing invoice

```text
Accounts Receivable     customer owes more
Sales                   more revenue
```

Again, system-chosen.

### Transfer

A transfer moves money from one money bucket to another.

```text
To account              + amount
From account            − amount
```

Both sides are cash or bank buckets the user picks. No income and no expense are created.

### Employee loan issued

Operational loans use a **company Loan-type bucket**, and that bucket must belong to a branch.

```text
Loan bucket             + amount owed back
Cash or bank            − amount handed out
```

The seeded Loan Receivable row is type Asset. Day-to-day loan screens require type **Loan**, so the company creates its own branch loan buckets under Notes Receivable.

### Employee loan paid back

```text
Cash or bank            + amount received
Loan bucket             − amount still owed
```

### Loan principal forgiven

```text
Loan principal reductions   loss recorded
Loan bucket                 amount owed goes down
```

No cash moves. The system uses the starter expense bucket. Staff do not pick a funding account.

### Refund

```text
Accounts Receivable     customer owes again
Original cash/bank      money leaves
```

### Payment method → money bucket

When money comes in, the payment method decides the first bucket:

| Method | Money lands in |
| --- | --- |
| Cash | Cash on Hand, or a chosen cash child |
| Zelle | Chosen bank |
| Deposit | Chosen bank |
| Check | Checks to Deposit, unless a bank is chosen |
| Credit card | Card Processor Receivable |
| Debit card / Wire | Chosen bank |

Credit-card receipts wait in Card Processor Receivable until settlement. They do not reduce the invoice balance until that receipt is cleared.

---

## 8. Worked examples you can walk through

### Example 1. Cash invoice, paid in full

$80 cash on an $80 invoice, no discount.

1. Type = register invoice.
2. Payment method = cash, so the money bucket is Cash on Hand.
3. Nothing is left unpaid, so Accounts Receivable can stay at zero.
4. Sales gets $80.

Result: cash up, sales up.

### Example 2. Same invoice, customer still owes $80

1. Type = register invoice, amount paid = 0.
2. No money bucket is needed.
3. Accounts Receivable gets $80.
4. Sales still gets $80.

Result: the company earned the sale today. Cash arrives later, when a payment is posted.

### Example 3. Fuel paid from a bank

1. Type = expense.
2. User picks expense bucket **Fuel**.
3. User picks source **Chase Checking**.
4. Fuel goes up. Chase goes down.

If Fuel does not exist yet, create it first in Chart of Accounts.

### Example 4. Move cash to the bank

1. Type = transfer.
2. From = Cash on Hand.
3. To = Chase Checking.
4. Cash down, bank up.

This is neither income nor expense.

### Example 5. Why folders cannot be picked

If someone tries to post “Prepaid Expenses” as the expense bucket, that row is a folder. The journal is rejected. They must create a real prepaid bucket under that folder, such as “Prepaid insurance,” then use that bucket.

---

## 9. What a user can add

A user with create permission can add **company buckets**. The starter 30 rows stay in place.

### 9.1 Add from the tree

The easy path is **Add child** on a row that allows children.

| You click Add child on… | You create… |
| --- | --- |
| A permitted folder, such as Prepaid Expenses | A new bucket under that folder |
| Cash on Hand, or another cash bucket | Another cash bucket |
| Bank, or another bank bucket | A bank, or a sub-bank |
| A company expense or revenue parent, if the form allows nesting | A same-type child |

Add child is hidden on:

- restricted folders: Accounts Receivable, Accounts Payable, Equity
- the starter receivable buckets
- ordinary locked system rows that are not cash/bank umbrellas

### 9.2 Add from New account

**New account** starts with the bucket type. Each choice opens its own fields. Required fields have a red asterisk. Once the bucket's destination is known, enter its name and the applicable branch, code, and description.

| If you select… | The form shows… |
| --- | --- |
| Cash drawer | Cash on Hand as the default parent, with a parent picker if there are other cash buckets |
| Bank | Bank as the default parent, with a parent picker if there are other banks |
| Loan | Notes Receivable as the parent and a required branch |
| Asset or Liability | A required folder picker limited to permitted folders for that type |
| Expense, Revenue, or Contra-revenue | An optional same-type parent picker when another company bucket of that type exists |

**Add child** fills in the type and parent from the selected tree row. Adding from the Cash & Cash Equivalents or Bank Accounts folder uses its posting umbrella.

### 9.3 What each new bucket needs

| New bucket | Parent | Code |
| --- | --- | --- |
| Extra cash drawer | Cash on Hand, or another cash child | Required, 4 digits in `1000–1099` |
| Bank | Bank umbrella, or another bank | Optional. If blank, the system takes the next free code in `1100–1199` |
| Loan | Notes Receivable folder | Required, 4 digits in `1300–1399`. Also needs a **branch**. |
| Prepaid, PP&E, intangible, credit card, accrued, long-term debt | The matching permitted folder | Required, 4 digits inside that folder’s range |
| Expense / other income / contra-revenue | Optional same-type parent | Optional |

Codes must be unique. A prepaid bucket cannot use `1101`, because `1101` belongs to banks.

### 9.4 Practical starter list for a new company

After the 30 seeded rows, a working company usually adds:

1. One or more **bank** buckets, such as the real checking account
2. **Expense** buckets: Fuel, Rent, Payroll, Supplies
3. At least one **other-income** revenue bucket
4. A **Loan** bucket for each branch that issues employee loans
5. Optional extra **cash** drawers, if cash is split by location or person

Until those exist, expense, other income, and loan screens have nothing valid to pick.

---

## 10. What a user can edit

System rows and company rows follow different rules.

### 10.1 System and master rows

The portal hides Edit on system rows.

Those rows keep their:

- ID
- name
- display name
- type
- parent
- posting role

That protection is why invoice posting can always find Sales, Accounts Receivable, and Cash on Hand.

### 10.2 Company rows

A company bucket can be edited until its first journal transaction. Once a journal uses it, the entire bucket is read-only. Reversing the transaction or bringing the balance to zero leaves the lock in place.

Cash and bank children keep their assigned parent in the edit form.

---

## 11. What a user can delete

Delete is allowed only when all of these are true:

1. The row is a company bucket, not a system or master row
2. It has no children
3. No journal has ever used it

If the bucket is already in history, keep it. Posted journals need that ID to remain readable.

There is no “hide this account” switch in the current go-live design. Unused mistakes can be deleted. Used accounts stay.

---

## 12. What a user cannot change

Keep this list next to the tree while you work:

- The 20 master folders
- The 10 starter buckets’ identity and type
- Restricted folders’ children: Accounts Receivable, Accounts Payable, Equity
- Any detail of a bucket used by a journal
- Posting to a folder
- Using Accounts Receivable, Loan Receivable, Card Processor Receivable, or Checks to Deposit as if they were cash drawers

---

## 13. Permissions, in one pass

Chart of Accounts uses separate grants:

| Grant | Lets the user |
| --- | --- |
| View | Open the chart and see accounts in pickers |
| Create | Add company buckets |
| Update | Edit company buckets |
| Delete | Remove unused company buckets |

A person can be allowed to view accounts during transaction entry without being allowed to redesign the chart.

---

## 14. A logical walk-through

Use this when you sit down to reason about the chart.

### Pass 1. Look at the tree

1. Find the 20 folders.
2. Find the 10 starter buckets and note which ones sit under folders.
3. Find Bank, Sales, Sales Discounts, Card Processing Fees, and Loan principal reductions at the top.
4. Find any company buckets already added.

### Pass 2. Classify one transaction without touching the screen

Pick a real event, for example “customer paid $50 cash on invoice 1042.”

1. What is the transaction type? Invoice payment.
2. Which buckets does the system own? Accounts Receivable.
3. Which bucket does the payment method own? Cash on Hand.
4. Did sales change? No. Sales already happened at registration.
5. Did cash change? Yes.

If you can answer those five questions, you understand the classification.

### Pass 3. Ask whether the company chart is complete

1. Can staff pick an expense bucket for fuel?
2. Can staff pick an other-income bucket?
3. Can Zelle land in a real company bank?
4. Can each loan branch pick a Loan bucket that belongs to that branch?
5. Are extra cash drawers nested under Cash on Hand?

If any answer is no, that is a chart setup task, not a posting bug.

### Pass 4. Decide add vs edit vs leave alone

| Goal | Action |
| --- | --- |
| Need a new spending category | Add an Expense bucket |
| Need a new other-income category | Add a Revenue bucket |
| Need to track a real bank | Add a Bank bucket under Bank |
| Need a second cash drawer | Add a cash child under Cash on Hand, with a `1000–1099` code |
| Need to issue branch loans | Add a Loan bucket under Notes Receivable, with that branch |
| Typo in an unused company account name | Edit the display name |
| Used account is in the wrong type | Leave it. Create a correct new bucket and use that going forward |
| Starter account looks misnamed | Leave it. Those names are part of posting |

### Pass 5. Read a journal

Open any posted journal and read only the account names:

1. Which bucket received value?
2. Which bucket gave value?
3. Was one of them a starter bucket the system chose?
4. Was one of them a company bucket a person chose?

If you can mark each line as “system” or “user,” the chart is doing its job.

---

## 15. Pocket card

```text
Folders organize. Buckets receive money.

30 starter rows:
  20 locked folders + 10 locked buckets.

The system fills invoice, discount, sales, and clearing buckets.
The user fills expense, other income, bank, cash child, and loan buckets.

Add company buckets.
Rename unused or used company buckets.
Do not retype or reparent a bucket after it has been used.
Do not delete a system bucket, a parent, or a used bucket.

Cash lives under Cash on Hand.
Banks live under Bank.
Loans used on the loan screens are type Loan and belong to a branch.
```

That is the whole model: a locked starter tree, a small set of company buckets, and a posting engine that classifies each transaction by type first, then by the buckets that type is allowed to use.
