import assert from "node:assert/strict";
import test from "node:test";
import { createPortalLoader } from "../../scripts/lib/portal-modules.mjs";

const load = createPortalLoader({ apiClient: {} });
const types = load("src/lib/invoices/types.ts");
const display = load("src/lib/invoices/display.ts");

test("invoice total prefers posted cost over line-item merchandise sum", () => {
  const invoice = {
    cost: 150,
    discount: 10,
    amountPaid: 0,
    balance: 140,
    lineItems: [
      { lineTotal: 100 },
      { lineTotal: 20 },
    ],
  };

  assert.equal(types.getInvoiceTotal(invoice), 150, "surcharge-adjusted cost must win over line items");
  assert.equal(display.getInvoiceSubtotal(invoice), 150);
});

test("invoice total falls back to line items when cost is missing", () => {
  const invoice = {
    discount: 0,
    amountPaid: 0,
    lineItems: [{ lineTotal: 40 }, { lineTotal: 12.5 }],
  };

  assert.equal(types.getInvoiceTotal(invoice), 52.5);
});

test("payment summary fallback uses posted cost so discounts stay separate from total", () => {
  const summary = types.resolveInvoicePaymentSummary({
    cost: 150,
    discount: 25,
    amountPaid: 50,
    balance: 75,
    paidStatus: "OPEN",
    lineItems: [{ lineTotal: 100 }],
  });

  assert.equal(summary.invoiceTotal, 150);
  assert.equal(summary.discount, 25);
  assert.equal(summary.totalPaid, 50);
  assert.equal(summary.outstandingBalance, 75);
});
