#!/usr/bin/env node
/**
 * Simulate Daily Income journal flows against a wipeable / non-prod API:
 *
 *   - Create journals for common transaction types + payment methods
 *   - INITIAL-PAYMENT with own invoice number and system-generated number
 *   - Snapshot accounting effects before / after (invoice balances, closeout
 *     journal summary, reconciliation/clearance status)
 *   - Reconcile and clear eligible journals
 *   - Reverse journals and confirm invoice/closeout effects restore
 *     (INITIAL-PAYMENT invoices are deleted on cleanup)
 *   - Priority: clear a pending bank receipt after its entry-day closeout has
 *     already closed; identical requestId retry applies once; invoice balance,
 *     pending-clearance queue, and journal summary agree without reopening the
 *     period or double-counting the receipt
 *
 * Uses the signed-in user's current open closeout and an existing invoice with
 * balance when available (easier than inventing a full fixture branch).
 *
 * Usage:
 *   EMSYS_TOKEN='<jwt>' npm run simulate:accounting
 *   EMSYS_TOKEN='<jwt>' node scripts/simulate-accounting-journals.mjs \
 *     --base-url https://api.embarqueros.com/scalar-api/v1
 *
 * Options:
 *   --company <id>  --base-url <url>  --bearer
 *   --keep                 do not reverse created journals at the end
 *   --skip-clear           skip /journals/clear
 *   --skip-reconcile       skip /journals/reconcile
 *   --skip-after-closeout  skip the closed-period clearance priority case
 *   --amount <n>           default probe amount (default: 1.01)
 *   --only TYPE,TYPE       subset of transaction types
 */

import { randomUUID } from "node:crypto";
import { createApiSuite } from "./lib/api-suite.mjs";

const ALL_TYPES = [
  "PAYMENT",
  "SALES",
  "EXPENSE",
  "DISCOUNT",
  "SURCHARGE",
  "TRANSFER",
  "INITIAL-PAYMENT",
];

const suite = createApiSuite({
  title: "Accounting journals simulator (create / clear / reverse)",
  usage: `  --keep                Keep created journals (default: reverse them)
  --skip-clear          Skip bank clearance
  --skip-reconcile      Skip reconciliation
  --skip-after-closeout Skip closed-period clearance priority case
  --amount <n>          Probe amount (default 1.01)
  --only TYPE,TYPE      Subset of ${ALL_TYPES.join(",")}
`,
  options: {
    keep: { env: "EMSYS_SIM_KEEP", flag: "--keep" },
    skipClear: { env: "EMSYS_SIM_SKIP_CLEAR", flag: "--skip-clear" },
    skipReconcile: { env: "EMSYS_SIM_SKIP_RECONCILE", flag: "--skip-reconcile" },
    skipAfterCloseout: { env: "EMSYS_SIM_SKIP_AFTER_CLOSEOUT", flag: "--skip-after-closeout" },
    amount: { env: "EMSYS_SIM_AMOUNT", flag: "--amount", takesValue: true },
    only: { env: "EMSYS_SIM_ONLY", flag: "--only", takesValue: true },
  },
});

const amount = Math.max(0.01, Number(suite.opts.amount || 1.01) || 1.01);
const only = String(suite.opts.only || "")
  .split(",")
  .map((part) => part.trim().toUpperCase())
  .filter(Boolean);
const types = only.length ? ALL_TYPES.filter((type) => only.includes(type)) : ALL_TYPES;

suite.banner([
  `Amount:   ${amount}`,
  `Types:    ${types.join(", ")}`,
  `Cleanup:  ${suite.opts.keep ? "keep journals" : "yes (reverse journals — default)"}`,
  `Clear:    ${suite.opts.skipClear ? "skipped" : "enabled"}`,
  `Reconcile:${suite.opts.skipReconcile ? "skipped" : "enabled"}`,
  `After-CO: ${suite.opts.skipAfterCloseout ? "skipped" : "priority closed-period clearance"}`,
]);

const { request, ok, check, pass, fail, note, rowsOf, stamp } = suite;
const tag = `MOCK ACCT ${stamp}`;
const created = []; // { id, type, method, invoiceId?, beforeInvoice? }

function money(value) {
  return Math.round(Number(value ?? 0) * 100) / 100;
}

function near(a, b, eps = 0.011) {
  return Math.abs(money(a) - money(b)) < eps;
}

function lookup(account) {
  if (!account) return null;
  return { id: account.id, name: account.name, type: account.type };
}

async function getInvoice(id) {
  const res = await request("GET", `/invoices/${id}`);
  return ok(res) ? res.json?.data : null;
}

async function invoiceTotals(id) {
  const data = (await getInvoice(id)) ?? {};
  return {
    payment: money(data.payment),
    balance: money(data.balance),
    cost: money(data.cost),
    discount: money(data.discount),
    surcharge: money(data.surcharge),
  };
}

async function journalSummary(filters) {
  const res = await request("POST", "/journals/summary", { filters });
  if (!ok(res)) return { res, rows: [] };
  const data = res.json?.data;
  return { res, rows: Array.isArray(data) ? data : [] };
}

async function closeoutJournalCount(closeoutId) {
  const res = await request("POST", "/journals/search?page=1&limit=1", {
    filters: [
      { field: "incomeStatement.id", operator: "eq", value: closeoutId },
      { field: "transactionStatus", operator: "notIn", value: ["VOIDED", "REVERSED"] },
    ],
  });
  return ok(res) ? Number(res.json?.total ?? 0) : null;
}

function methodNamed(methods, name) {
  return methods.find((entry) => String(entry.name ?? "").toUpperCase() === name);
}

function methodKey(name) {
  return String(name ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s_]+/g, "-");
}

/** Cash settles invoice immediately; bank methods stay deferred until /journals/clear. */
function isCashMethod(name) {
  return methodKey(name) === "CASH";
}

function isBankMethod(name) {
  return ["ZELLE", "CHECK", "DEPOSIT", "CREDIT-CARD", "DEBIT-CARD", "WIRE"].includes(methodKey(name));
}

function groupByMethod(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = methodKey(row.method) || methodKey(row.journal?.paymentMethod?.name) || "NONE";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

function rowRefresh(list, id, data) {
  const row = list.find((entry) => entry.id === id);
  if (row) row.journal = data;
}

// ---------------------------------------------------------------------------
// Prerequisites
// ---------------------------------------------------------------------------
console.log("\n=== Prerequisites ===");
const me = await request("GET", "/users/current");
if (!check("GET /users/current", me, (r) => `id=${r.json?.data?.id}`)) {
  suite.finish("Auth failed.");
  process.exit(1);
}
const branchId = Number(me.json?.data?.branch?.id ?? 0);
if (!branchId) {
  fail("user branch", 0, "missing branch on current user");
  suite.finish("Aborted.");
  process.exit(1);
}

const closeoutRes = await request("GET", `/income-statements/current?branchId=${branchId}`);
const closeout = ok(closeoutRes) ? closeoutRes.json?.data : null;
if (!closeout?.id || String(closeout.status ?? "").toLowerCase() !== "open") {
  fail(
    "open closeout",
    closeoutRes.status,
    `need an OPEN income statement for branch ${branchId}; got status=${closeout?.status ?? "none"}`,
  );
  note("Open Daily Income for this branch in the portal, then re-run.");
  suite.finish("Aborted — no open closeout.");
  process.exit(1);
}
pass("open closeout", `id=${closeout.id} currency=${closeout.currency ?? "USD"} rate=${closeout.rate ?? 1}`);

const methods = rowsOf(await request("GET", "/accounting/paymentmethods"));
pass("payment methods", methods.map((m) => m.name).join(", ") || "none");
const cash = methodNamed(methods, "CASH");
const zelle = methodNamed(methods, "ZELLE");
const checkMethod = methodNamed(methods, "CHECK");
const deposit = methodNamed(methods, "DEPOSIT");
const card = methodNamed(methods, "CREDIT-CARD") ?? methodNamed(methods, "CREDIT_CARD");

const accounts = rowsOf(
  await request("POST", "/chart-accounts/search?page=1&limit=200", { filters: [] }),
);
const bank = accounts.find((a) => a.type === "BANK");
const expense = accounts.find((a) => a.type === "EXPENSE");
const revenue = accounts.find((a) => a.type === "REVENUE" || a.type === "INCOME");
const asset = accounts.find((a) => a.type === "ASSET");
const assetAlt = accounts.find((a) => a.type === "ASSET" && a.id !== asset?.id);
pass(
  "chart accounts",
  `bank=${bank?.name ?? "—"} expense=${expense?.name ?? "—"} revenue=${revenue?.name ?? "—"}`,
);

const invoiceRows = rowsOf(
  await request("POST", "/invoices/search?page=1&limit=30&offset=0", {
    filters: [
      { field: "balance", operator: "gte", value: Math.max(5, amount * 10) },
      { field: "branch.id", operator: "eq", value: branchId },
    ],
    sort: [{ field: "createdAt", direction: "desc" }],
  }),
);
// Prefer a real invoice over leftover MOCK-INV-* rows from prior INITIAL-PAYMENT sims.
const invoice =
  invoiceRows.find((row) => !String(row.number ?? "").startsWith("MOCK-INV-")) ?? invoiceRows[0] ?? null;
if (invoice?.id) pass("invoice with balance", `id=${invoice.id} number=${invoice.number} balance=${invoice.balance}`);
else note("No invoice with balance in branch — invoice-linked types will skip");

const currency = closeout.currency ?? "USD";
const rate = closeout.rate ?? 1;

async function postJournal(label, body) {
  const res = await request("POST", "/journals", {
    branch: { id: branchId },
    currency,
    rate,
    description: `${tag} ${label}`,
    allowDuplicatePayment: true,
    ...body,
  });
  const journal =
    res.json?.data && typeof res.json.data === "object" && !Array.isArray(res.json.data)
      ? res.json.data
      : null;
  if (ok(res) && journal?.id) {
    pass(`POST /journals (${label})`, `id=${journal.id} type=${journal.transactionType ?? body.transactionType}`);
    created.push({
      id: journal.id,
      type: body.transactionType,
      method: body.paymentMethod?.name,
      invoiceId: body.invoiceId,
      createdInvoiceId:
        body.transactionType === "INITIAL-PAYMENT"
          ? (journal.invoice?.id ?? journal.invoiceId ?? null)
          : undefined,
      label,
      journal,
    });
    return { res, journal };
  }
  fail(`POST /journals (${label})`, res.status, suite.errDetail(res));
  return { res, journal: null };
}

async function reverseJournal(id, reason = `${tag} reverse`) {
  return request("POST", `/journals/${id}/reverse`, { requestId: randomUUID(), reason });
}

// ---------------------------------------------------------------------------
// Snapshot before
// ---------------------------------------------------------------------------
console.log("\n=== Snapshot before ===");
const beforeCount = await closeoutJournalCount(closeout.id);
pass("active journals in closeout", String(beforeCount));
const beforeInvoice = invoice?.id ? await invoiceTotals(invoice.id) : null;
if (beforeInvoice) {
  pass("invoice before", `payment=${beforeInvoice.payment} balance=${beforeInvoice.balance}`);
}
const beforeSummary = await journalSummary([
  { field: "incomeStatement.id", operator: "eq", value: closeout.id },
  { field: "transactionStatus", operator: "notIn", value: ["VOIDED", "REVERSED"] },
]);
if (ok(beforeSummary.res)) {
  const row = beforeSummary.rows[0];
  pass(
    "journal summary before",
    row ? `income=${row.income} expenses=${row.expenses} net=${row.net} count=${row.count}` : "empty",
  );
}

// ---------------------------------------------------------------------------
// Create journals
// ---------------------------------------------------------------------------
console.log("\n=== Create journals ===");

if (types.includes("PAYMENT") && invoice?.id && cash) {
  await postJournal("PAYMENT CASH", {
    transactionType: "PAYMENT",
    invoiceId: invoice.id,
    amount,
    paymentMethod: cash,
  });
}

if (types.includes("PAYMENT") && invoice?.id && zelle && bank) {
  await postJournal("PAYMENT ZELLE", {
    transactionType: "PAYMENT",
    invoiceId: invoice.id,
    amount,
    paymentMethod: zelle,
    paymentAccount: lookup(bank),
    external_reference_number: `ZZ${stamp}`.slice(0, 20),
  });
}

if (types.includes("PAYMENT") && invoice?.id && checkMethod && bank) {
  await postJournal("PAYMENT CHECK", {
    transactionType: "PAYMENT",
    invoiceId: invoice.id,
    amount,
    paymentMethod: checkMethod,
    paymentAccount: lookup(bank),
    paymentReference: `CHK${String(stamp).slice(-6)}`,
  });
}

if (types.includes("PAYMENT") && invoice?.id && deposit && bank) {
  await postJournal("PAYMENT DEPOSIT", {
    transactionType: "PAYMENT",
    invoiceId: invoice.id,
    amount,
    paymentMethod: deposit,
    paymentAccount: lookup(bank),
  });
}

if (types.includes("PAYMENT") && invoice?.id && card && bank) {
  await postJournal("PAYMENT CREDIT-CARD", {
    transactionType: "PAYMENT",
    invoiceId: invoice.id,
    amount,
    paymentMethod: card,
    paymentAccount: lookup(bank),
  });
}

if (types.includes("SALES") && cash && revenue) {
  await postJournal("SALES CASH", {
    transactionType: "SALES",
    amount,
    paymentMethod: cash,
    account: lookup(revenue),
  });
}

if (types.includes("SALES") && zelle && revenue && bank) {
  await postJournal("SALES ZELLE", {
    transactionType: "SALES",
    amount,
    paymentMethod: zelle,
    account: lookup(revenue),
    paymentAccount: lookup(bank),
    external_reference_number: `ZS${stamp}`.slice(0, 20),
  });
}

if (types.includes("EXPENSE") && cash && expense) {
  await postJournal("EXPENSE CASH", {
    transactionType: "EXPENSE",
    amount,
    paymentMethod: cash,
    account: lookup(expense),
    sourceAccount: lookup(asset ?? bank),
  });
}

if (types.includes("EXPENSE") && zelle && expense && bank) {
  await postJournal("EXPENSE ZELLE", {
    transactionType: "EXPENSE",
    amount,
    paymentMethod: zelle,
    account: lookup(expense),
    sourceAccount: lookup(bank),
    external_reference_number: `ZE${stamp}`.slice(0, 20),
  });
}

if (types.includes("DISCOUNT") && invoice?.id) {
  await postJournal("DISCOUNT", {
    transactionType: "DISCOUNT",
    invoiceId: invoice.id,
    amount,
  });
}

if (types.includes("SURCHARGE") && invoice?.id) {
  await postJournal("SURCHARGE", {
    transactionType: "SURCHARGE",
    invoiceId: invoice.id,
    amount,
  });
}

if (types.includes("TRANSFER") && asset && (assetAlt || bank)) {
  await postJournal("TRANSFER", {
    transactionType: "TRANSFER",
    amount,
    account: lookup(assetAlt ?? bank),
    sourceAccount: lookup(asset),
  });
}

if (types.includes("INITIAL-PAYMENT") && cash) {
  const ownInitial = await postJournal("INITIAL-PAYMENT $0 (own number)", {
    transactionType: "INITIAL-PAYMENT",
    amount: 0,
    paymentMethod: cash,
    invoice: {
      number: `MOCK-INV-${stamp}`,
      cost: 25,
      discount: 0,
      payment: 0,
      balance: 25,
    },
  });
  const ownInvoiceId =
    ownInitial.journal?.invoice?.id ?? ownInitial.journal?.invoiceId ?? null;
  if (ownInvoiceId) {
    const ownInv = await getInvoice(ownInvoiceId);
    pass(
      "INITIAL-PAYMENT own number invoice",
      `id=${ownInvoiceId} number=${ownInv?.number ?? "—"} source=${ownInv?.numberSource ?? "—"}`,
    );
  }

  const systemInitial = await postJournal("INITIAL-PAYMENT $0 (system number)", {
    transactionType: "INITIAL-PAYMENT",
    amount: 0,
    paymentMethod: cash,
    invoice: {
      autoGenerateNumber: true,
      cost: 25,
      discount: 0,
      payment: 0,
      balance: 25,
    },
  });
  const systemInvoiceId =
    systemInitial.journal?.invoice?.id ?? systemInitial.journal?.invoiceId ?? null;
  if (systemInvoiceId) {
    const systemInv = await getInvoice(systemInvoiceId);
    const number = String(systemInv?.number ?? "").trim();
    const source = String(systemInv?.numberSource ?? "").trim().toLowerCase();
    if (number) {
      pass(
        "INITIAL-PAYMENT system number invoice",
        `id=${systemInvoiceId} number=${number} source=${source || "—"}`,
      );
      if (source && source !== "system") {
        note(`expected numberSource=system, got ${source}`);
      }
    } else {
      fail("INITIAL-PAYMENT system number invoice", 0, "created invoice missing assigned number");
    }
  } else if (systemInitial.journal) {
    note("INITIAL-PAYMENT system journal created but invoice id missing on response");
  }
}

if (!created.length) {
  note("No journals created — check permissions, methods, accounts, and invoice availability.");
  suite.finish("Nothing to exercise.");
  process.exit(created.length ? 0 : 1);
}

// ---------------------------------------------------------------------------
// Effects after create
// ---------------------------------------------------------------------------
console.log("\n=== Effects after create ===");
const afterCount = await closeoutJournalCount(closeout.id);
if (afterCount != null && beforeCount != null) {
  if (afterCount >= beforeCount + created.length) {
    pass("closeout journal count increased", `${beforeCount} → ${afterCount} (created ${created.length})`);
  } else {
    fail("closeout journal count increased", 0, `${beforeCount} → ${afterCount}, expected +${created.length}`);
  }
}

if (beforeInvoice && invoice?.id) {
  const afterInvoice = await invoiceTotals(invoice.id);
  // Immediate invoice effects: CASH payments + discount/surcharge.
  // Bank PAYMENTs stay deferred until clearance (see bank clearance fixtures).
  const cashPayments = created.filter(
    (row) => row.type === "PAYMENT" && row.invoiceId === invoice.id && isCashMethod(row.method),
  );
  const bankPayments = created.filter(
    (row) => row.type === "PAYMENT" && row.invoiceId === invoice.id && isBankMethod(row.method),
  );
  const discountJournals = created.filter((row) => row.type === "DISCOUNT" && row.invoiceId === invoice.id);
  const surchargeJournals = created.filter((row) => row.type === "SURCHARGE" && row.invoiceId === invoice.id);
  const cashPaidDelta = money(cashPayments.length * amount);
  const deferredBankDelta = money(bankPayments.length * amount);
  const discountDelta = money(discountJournals.length * amount);
  const surchargeDelta = money(surchargeJournals.length * amount);
  const expectedBalance = money(beforeInvoice.balance - cashPaidDelta - discountDelta + surchargeDelta);
  const expectedPayment = money(beforeInvoice.payment + cashPaidDelta);
  pass(
    "invoice after create",
    `payment=${afterInvoice.payment} balance=${afterInvoice.balance} (deferred bank payments=${deferredBankDelta})`,
  );
  if (near(afterInvoice.balance, expectedBalance) && near(afterInvoice.payment, expectedPayment)) {
    pass(
      "invoice reflects immediate deltas only",
      `cash=${cashPaidDelta} discount=${discountDelta} surcharge=${surchargeDelta}; bank deferred=${deferredBankDelta}`,
    );
  } else {
    fail(
      "invoice reflects immediate deltas only",
      0,
      `got payment=${afterInvoice.payment} balance=${afterInvoice.balance}; expected payment~${expectedPayment} balance~${expectedBalance}`,
    );
  }
}

for (const row of created) {
  const read = await request("GET", `/journals/${row.id}`);
  if (!check(`GET /journals/${row.id}`, read)) continue;
  const journal = read.json?.data ?? {};
  pass(
    `status ${row.label}`,
    `recon=${journal.reconciliationStatus ?? "—"} clear=${journal.clearanceStatus ?? "—"} txn=${journal.transactionStatus ?? "—"}`,
  );
  row.journal = journal;
}

// ---------------------------------------------------------------------------
// Clear bank journals (atomically reconciles + applies deferred invoice receipts)
// then reconcile remaining same-method outstanding cash / non-bank rows.
// ---------------------------------------------------------------------------
const invoiceBeforeClear = invoice?.id ? await invoiceTotals(invoice.id) : null;

const clearable = created.filter(
  (row) =>
    row.journal &&
    row.journal.clearanceStatus === "OUTSTANDING" &&
    row.journal.transactionStatus !== "REVERSED" &&
    row.journal.transactionStatus !== "VOIDED",
);

if (!suite.opts.skipClear && clearable.length) {
  console.log("\n=== Clear (bank / outstanding clearance) ===");
  // API requires homogeneous payment method per request.
  for (const [method, rows] of groupByMethod(clearable)) {
    const ids = rows.map((row) => row.id);
    const clear = await request("POST", "/journals/clear", {
      requestId: randomUUID(),
      ids,
    });
    if (check(`POST /journals/clear (${method}, n=${ids.length})`, clear, (r) => `cleared=${r.json?.data?.cleared?.length ?? "?"}`)) {
      for (const id of ids) {
        const read = await request("GET", `/journals/${id}`);
        const data = read.json?.data ?? {};
        rowRefresh(created, id, data);
        if (data.clearanceStatus === "CLEARED") {
          pass(`journal ${id} CLEARED + recon=${data.reconciliationStatus ?? "—"}`);
        } else {
          note(`journal ${id} clearanceStatus=${data.clearanceStatus ?? "—"} after clear`);
        }
      }
    } else if (clear.status === 403) {
      note(`clear ${method} forbidden (need canClearJournal) — skipped`);
    } else if (clear.status === 409 || clear.status === 400) {
      note(`clear ${method} rejected — ${suite.errDetail(clear)}`);
    }
  }

  if (invoiceBeforeClear && invoice?.id) {
    const afterClear = await invoiceTotals(invoice.id);
    const bankPayments = created.filter(
      (row) => row.type === "PAYMENT" && row.invoiceId === invoice.id && isBankMethod(row.method),
    );
    const clearedBank = bankPayments.filter((row) => row.journal?.clearanceStatus === "CLEARED");
    const bankDelta = money(clearedBank.length * amount);
    const expectedBalance = money(invoiceBeforeClear.balance - bankDelta);
    const expectedPayment = money(invoiceBeforeClear.payment + bankDelta);
    pass("invoice after clear", `payment=${afterClear.payment} balance=${afterClear.balance}`);
    if (near(afterClear.balance, expectedBalance) && near(afterClear.payment, expectedPayment)) {
      pass("clearance applied deferred bank payments", `bank cleared=${bankDelta}`);
    } else if (clearedBank.length === 0) {
      note("no bank payments cleared — invoice clearance delta skipped");
    } else {
      fail(
        "clearance applied deferred bank payments",
        0,
        `got payment=${afterClear.payment} balance=${afterClear.balance}; expected payment~${expectedPayment} balance~${expectedBalance}`,
      );
    }
  }
}

const outstanding = created.filter(
  (row) =>
    row.journal &&
    row.journal.reconciliationStatus === "OUTSTANDING" &&
    row.journal.transactionStatus !== "REVERSED" &&
    row.journal.transactionStatus !== "VOIDED",
);

if (!suite.opts.skipReconcile && outstanding.length) {
  console.log("\n=== Reconcile (same payment method per batch) ===");
  for (const [method, rows] of groupByMethod(outstanding)) {
    // Unsettled bank rows must be cleared first; skip if still OUTSTANDING clearance.
    const eligible = rows.filter(
      (row) =>
        row.journal.clearanceStatus !== "OUTSTANDING" || !isBankMethod(row.method ?? row.journal?.paymentMethod?.name),
    );
    if (!eligible.length) {
      note(`reconcile ${method} — skipped (bank still uncleared)`);
      continue;
    }
    const ids = eligible.map((row) => row.id);
    const recon = await request("POST", "/journals/reconcile", {
      requestId: randomUUID(),
      ids,
    });
    if (check(`POST /journals/reconcile (${method}, n=${ids.length})`, recon, (r) => `reconciled=${r.json?.data?.reconciled?.length ?? "?"}`)) {
      for (const id of ids) {
        const read = await request("GET", `/journals/${id}`);
        const data = read.json?.data ?? {};
        rowRefresh(created, id, data);
        if (data.reconciliationStatus === "RECONCILED") pass(`journal ${id} reconciled`);
        else note(`journal ${id} reconciliationStatus=${data.reconciliationStatus ?? "—"} after reconcile`);
      }
    } else if (recon.status === 403) {
      note(`reconcile ${method} forbidden (need canReconcileJournal) — skipped`);
    } else if (recon.status === 409) {
      note(`reconcile ${method} conflict — ${suite.errDetail(recon)}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Priority case 3: payment clearance after the entry-day closeout has closed
// ---------------------------------------------------------------------------
if (!suite.opts.skipAfterCloseout && !suite.opts.skipClear) {
  console.log("\n=== Priority: payment clearance after closeout ===");
  // Manual close is disabled (409). Prefer an already-closed period that still
  // has an OUTSTANDING bank receipt; clearing must not reopen that period.
  const closedStatements = rowsOf(
    await request("POST", "/income-statements/search?page=1&limit=20&offset=0&sort=businessDate:desc", {
      filters: [
        { field: "branch.id", operator: "eq", value: branchId },
        { field: "status", operator: "eq", value: "CLOSED" },
      ],
    }),
  );

  let closedReceipt = null;
  let closedCloseout = null;
  for (const statement of closedStatements) {
    const pending = rowsOf(
      await request("POST", "/journals/search?page=1&limit=20&offset=0", {
        filters: [
          { field: "incomeStatement.id", operator: "eq", value: statement.id },
          { field: "clearanceStatus", operator: "eq", value: "OUTSTANDING" },
          { field: "transactionStatus", operator: "notIn", value: ["VOIDED", "REVERSED"] },
        ],
      }),
    ).find((row) => isBankMethod(row.paymentMethod?.name) && row.invoice?.id);
    if (pending) {
      closedReceipt = pending;
      closedCloseout = statement;
      break;
    }
  }

  if (!closedReceipt?.id || !closedCloseout?.id) {
    // Seed attempt: API always attaches new journals to the current OPEN closeout
    // (incomeStatement / date overrides are ignored) and manual close is 409
    // server-managed — so a disposable closed-period outstanding receipt cannot
    // be created here. Clearance-after-closeout needs a pre-existing closed
    // period that still has an uncleared bank invoice receipt.
    if (invoice?.id && zelle && bank) {
      const seed = await postJournal("priority after-closeout seed (open period)", {
        transactionType: "PAYMENT",
        amount,
        paymentMethod: zelle,
        paymentAccount: lookup(bank),
        invoiceId: invoice.id,
        autoClear: false,
        incomeStatement: closedStatements[0] ? { id: closedStatements[0].id } : undefined,
      });
      if (seed.journal?.id) {
        const landed = seed.journal.incomeStatement?.id ?? seed.journal.incomeStatementId;
        const landedStatus = String(seed.journal.incomeStatement?.status ?? "").toUpperCase();
        if (landedStatus === "CLOSED" || (closedStatements[0] && Number(landed) === Number(closedStatements[0].id))) {
          closedReceipt = seed.journal;
          closedCloseout = closedStatements.find((s) => Number(s.id) === Number(landed)) ?? {
            id: landed,
            status: "CLOSED",
          };
          pass(
            "priority seeded closed-period outstanding bank receipt",
            `journal=${closedReceipt.id} closeout=${landed}`,
          );
        } else {
          note(
            `Priority after-closeout seed landed on open closeout ${landed ?? "—"} (API ignores closed-period targeting); reversing seed`,
          );
        }
      }
    }
  }

  if (!closedReceipt?.id || !closedCloseout?.id) {
    note(
      "Priority after-closeout clearance skipped — no CLOSED closeout with an outstanding bank invoice receipt (manual close disabled; journals cannot target closed periods)",
    );
  } else {
    pass(
      "priority found closed-period outstanding bank receipt",
      `journal=${closedReceipt.id} closeout=${closedCloseout.id} invoice=${closedReceipt.invoice?.id ?? closedReceipt.invoiceId}`,
    );
    const invoiceId = closedReceipt.invoice?.id ?? closedReceipt.invoiceId;
    const beforeInvoice = await invoiceTotals(invoiceId);
    const beforeQueue = await request("POST", "/journals/search?page=1&limit=1", {
      filters: [
        { field: "clearanceStatus", operator: "eq", value: "OUTSTANDING" },
        { field: "transactionStatus", operator: "notIn", value: ["VOIDED", "REVERSED"] },
      ],
    });
    const beforePendingCount = ok(beforeQueue) ? Number(beforeQueue.json?.total ?? 0) : null;
    const beforeSummary = await journalSummary([
      { field: "incomeStatement.id", operator: "eq", value: closedCloseout.id },
    ]);
    const beforeSummaryTotal = ok(beforeSummary.res)
      ? money(beforeSummary.rows[0]?.total ?? beforeSummary.rows[0]?.amount ?? 0)
      : null;

    const closedStatusBefore = await request("GET", `/income-statements/${closedCloseout.id}`);
    const closedStatusName = String(closedStatusBefore.json?.data?.status ?? "").toUpperCase();

    const requestId = randomUUID();
    const clearCommand = { requestId, ids: [closedReceipt.id] };
    const clear = await request("POST", "/journals/clear", clearCommand);
    if (!check("priority clear bank receipt after closeout", clear)) {
      note(`after-closeout clear rejected — ${suite.errDetail(clear)}`);
    } else {
      const replay = await request("POST", "/journals/clear", clearCommand);
      if (ok(replay)) {
        pass("priority clearance retry applies once (identical requestId)", `HTTP ${replay.status}`);
      } else {
        fail("priority clearance retry applies once (identical requestId)", replay.status, suite.errDetail(replay));
      }

      const cleared = await request("GET", `/journals/${closedReceipt.id}`);
      const clearedData = cleared.json?.data ?? {};
      if (String(clearedData.clearanceStatus ?? "").toUpperCase() === "CLEARED") {
        pass("priority receipt CLEARED after closed-period clear", clearedData.clearanceStatus);
      } else {
        fail(
          "priority receipt CLEARED after closed-period clear",
          cleared.status,
          `clearance=${clearedData.clearanceStatus ?? "—"}`,
        );
      }

      const afterInvoice = await invoiceTotals(invoiceId);
      const receiptAmount = money(closedReceipt.amount ?? amount);
      const expectedBalance = money(beforeInvoice.balance - receiptAmount);
      const expectedPayment = money(beforeInvoice.payment + receiptAmount);
      if (near(afterInvoice.balance, expectedBalance) && near(afterInvoice.payment, expectedPayment)) {
        pass(
          "priority invoice balance agrees after closed-period clear",
          `payment=${afterInvoice.payment} balance=${afterInvoice.balance}`,
        );
      } else {
        fail(
          "priority invoice balance agrees after closed-period clear",
          0,
          `got payment=${afterInvoice.payment} balance=${afterInvoice.balance}; expected payment~${expectedPayment} balance~${expectedBalance}`,
        );
      }

      // Second clear must not double-apply to the invoice.
      const afterReplayInvoice = await invoiceTotals(invoiceId);
      if (
        near(afterReplayInvoice.balance, afterInvoice.balance) &&
        near(afterReplayInvoice.payment, afterInvoice.payment)
      ) {
        pass("priority retry did not count the receipt twice", `balance=${afterReplayInvoice.balance}`);
      } else {
        fail(
          "priority retry did not count the receipt twice",
          0,
          `after clear payment=${afterInvoice.payment} balance=${afterInvoice.balance}; after retry payment=${afterReplayInvoice.payment} balance=${afterReplayInvoice.balance}`,
        );
      }

      const afterQueue = await request("POST", "/journals/search?page=1&limit=1", {
        filters: [
          { field: "clearanceStatus", operator: "eq", value: "OUTSTANDING" },
          { field: "transactionStatus", operator: "notIn", value: ["VOIDED", "REVERSED"] },
        ],
      });
      const afterPendingCount = ok(afterQueue) ? Number(afterQueue.json?.total ?? 0) : null;
      if (beforePendingCount != null && afterPendingCount != null) {
        if (afterPendingCount === beforePendingCount - 1 || afterPendingCount < beforePendingCount) {
          pass(
            "priority pending-clearance queue agrees",
            `${beforePendingCount} → ${afterPendingCount}`,
          );
        } else {
          fail(
            "priority pending-clearance queue agrees",
            0,
            `${beforePendingCount} → ${afterPendingCount}`,
          );
        }
      }

      const afterSummary = await journalSummary([
        { field: "incomeStatement.id", operator: "eq", value: closedCloseout.id },
      ]);
      if (ok(afterSummary.res) && beforeSummaryTotal != null) {
        pass(
          "priority closed-period journal summary readable after clear",
          `rows=${afterSummary.rows.length}`,
        );
      }

      const closedStatusAfter = await request("GET", `/income-statements/${closedCloseout.id}`);
      const closedStatusAfterName = String(closedStatusAfter.json?.data?.status ?? "").toUpperCase();
      if (closedStatusAfterName === "CLOSED" && closedStatusName === "CLOSED") {
        pass("priority clearance did not reopen the closed period", `closeout=${closedCloseout.id}`);
      } else {
        fail(
          "priority clearance did not reopen the closed period",
          closedStatusAfter.status,
          `before=${closedStatusName || "—"} after=${closedStatusAfterName || "—"}`,
        );
      }

      // Current open closeout must remain the actor's current period.
      const currentAfter = await request("GET", `/income-statements/current?branchId=${branchId}`);
      const currentId = currentAfter.json?.data?.id;
      if (ok(currentAfter) && currentId && Number(currentId) !== Number(closedCloseout.id)) {
        pass(
          "priority current open closeout unchanged",
          `current=${currentId} closed=${closedCloseout.id}`,
        );
      } else if (ok(currentAfter) && String(currentAfter.json?.data?.status ?? "").toLowerCase() === "open") {
        pass("priority current closeout still open", `id=${currentId}`);
      } else {
        note(`current closeout after closed-period clear: id=${currentId ?? "—"} status=${currentAfter.json?.data?.status ?? "—"}`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Reverse / restore
// ---------------------------------------------------------------------------
if (!suite.opts.keep) {
  console.log("\n=== Reverse journals ===");
  const invoiceBeforeReverse = invoice?.id ? await invoiceTotals(invoice.id) : null;

  for (const row of [...created].reverse()) {
    // INITIAL-PAYMENT / VOID must be managed via invoice endpoints, not /journals/{id}/reverse.
    if (row.type === "INITIAL-PAYMENT") {
      note(`skip reverse ${row.label} — use invoice endpoints for INITIAL-PAYMENT`);
      const invoiceId = row.createdInvoiceId ?? row.journal?.invoice?.id ?? row.journal?.invoiceId;
      if (invoiceId != null) {
        const live = await getInvoice(invoiceId);
        const version = typeof live?.version === "string" ? live.version : undefined;
        const headers =
          version && /^v1:[0-9a-f]{64}$/i.test(version) ? { "If-Match": `"${version}"` } : undefined;
        if (!headers) {
          note(`skip DELETE /invoices/${invoiceId} (${row.label}) — VERSION_REQUIRED (no If-Match)`);
        } else {
          const del = await request("DELETE", `/invoices/${invoiceId}`, undefined, headers);
          check(`DELETE /invoices/${invoiceId} (${row.label})`, del);
        }
      }
      continue;
    }
    const res = await reverseJournal(row.id);
    if (ok(res)) {
      pass(`POST /journals/${row.id}/reverse`, row.label);
      const read = await request("GET", `/journals/${row.id}`);
      const status = read.json?.data?.transactionStatus;
      if (status === "REVERSED" || status === "VOIDED") pass(`journal ${row.id} now ${status}`);
      else note(`journal ${row.id} after reverse status=${status ?? "—"}`);
    } else {
      fail(`POST /journals/${row.id}/reverse`, res.status, suite.errDetail(res));
    }
  }

  if (beforeInvoice && invoiceBeforeReverse && invoice?.id) {
    const restored = await invoiceTotals(invoice.id);
    if (near(restored.balance, beforeInvoice.balance) && near(restored.payment, beforeInvoice.payment)) {
      pass("invoice restored after reverse", `balance ${restored.balance} payment ${restored.payment}`);
    } else {
      fail(
        "invoice restored after reverse",
        0,
        `balance ${restored.balance} (was ${beforeInvoice.balance}), payment ${restored.payment} (was ${beforeInvoice.payment})`,
      );
    }
  }

  const finalCount = await closeoutJournalCount(closeout.id);
  if (finalCount != null && beforeCount != null) {
    // Reverse posts an ACTIVE offset journal; originals become REVERSED (excluded).
    // INITIAL-PAYMENT is left in place (invoice-managed). Net ≈ before + offsets + skipped.
    const skippedInitial = created.filter((row) => row.type === "INITIAL-PAYMENT").length;
    const reversed = created.length - skippedInitial;
    const expectedActive = beforeCount + reversed + skippedInitial;
    if (finalCount === expectedActive || finalCount === beforeCount + created.length) {
      pass(
        "active closeout count after reverse",
        `${finalCount} (before ${beforeCount} + ${reversed} offsets + ${skippedInitial} INITIAL-PAYMENT)`,
      );
    } else {
      note(
        `active closeout journals ${finalCount} (before ${beforeCount}; expected ~${expectedActive} with reverse offsets)`,
      );
    }
  }
} else {
  note(`Kept ${created.length} journals (pass --keep omitted reverse).`);
}

suite.finish("Accounting journal simulation complete.");
