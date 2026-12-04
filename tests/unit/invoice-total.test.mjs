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

test("getInvoiceSurcharge reads posted Daily Income surcharge from api table values", () => {
  assert.equal(types.getInvoiceSurcharge({ apiTableValues: { surcharge: 25.5 } }), 25.5);
  assert.equal(types.getInvoiceSurcharge({ apiTableValues: { surcharge: 0 } }), 0);
  assert.equal(types.getInvoiceSurcharge({ apiTableValues: {} }), 0);
  assert.equal(types.getInvoiceSurcharge(null), 0);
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

test("stale balance after merchandise cost edit is healed from posted cost", () => {
  // Merchandise lowered to $170; $100 surcharge remains → cost $270.
  // Cleared paid $150 and discount $120 should leave $0, but balance still $30.
  const invoice = {
    cost: 270,
    discount: 120,
    amountPaid: 150,
    balance: 30,
    paidStatus: "OPEN",
    paymentSummary: {
      invoiceTotal: 270,
      discount: 120,
      totalPaid: 150,
      outstandingBalance: 30,
      pendingClearance: 0,
      pendingClearanceCount: 0,
      balanceAfterClearance: 30,
      customerStatus: "PARTIALLY_PAID",
      clearanceStatus: "CLEARED",
    },
  };

  assert.equal(types.getInvoiceBalanceAmount(invoice), 0);
  const summary = types.resolveInvoicePaymentSummary(invoice);
  assert.equal(summary.invoiceTotal, 270);
  assert.equal(summary.outstandingBalance, 0);
  assert.equal(summary.balanceAfterClearance, 0);
  assert.equal(summary.customerStatus, "PAID");
});

test("payment summary invoiceTotal is healed when posted cost moved", () => {
  const summary = types.resolveInvoicePaymentSummary({
    cost: 270,
    discount: 120,
    amountPaid: 150,
    balance: 0,
    paidStatus: "PAID",
    paymentSummary: {
      invoiceTotal: 300,
      discount: 120,
      totalPaid: 150,
      outstandingBalance: 30,
      pendingClearance: 0,
      pendingClearanceCount: 0,
      balanceAfterClearance: 30,
      customerStatus: "PARTIALLY_PAID",
      clearanceStatus: "CLEARED",
    },
  });

  assert.equal(summary.invoiceTotal, 270);
  assert.equal(summary.outstandingBalance, 0);
});

test("reconcileInvoicePostedTotalsAfterWrite updates lagging cost for view/table", () => {
  const invoice = {
    invoiceId: "inv-1",
    invoiceNumber: "100",
    date: "2026-12-03",
    containerId: "1",
    paymentLocation: "usa",
    pickupSource: "office",
    sender: { id: "s", name: "Sender", phones: [], addresses: [], orderAddressId: "" },
    receiver: null,
    comments: [],
    activity: [],
    payments: [],
    createdAt: "",
    createdBy: "",
    updatedAt: "",
    cost: 250,
    discount: 0,
    amountPaid: 5,
    balance: 245,
    lineItems: [
      { id: "a", itemName: "One", quantity: 1, labelCount: 1, unitPrice: 200, lineTotal: 200 },
      { id: "b", itemName: "Two", quantity: 1, labelCount: 1, unitPrice: 50, lineTotal: 50 },
    ],
    paymentSummary: {
      invoiceTotal: 250,
      discount: 0,
      totalPaid: 5,
      outstandingBalance: 245,
      pendingClearance: 0,
      pendingClearanceCount: 0,
      balanceAfterClearance: 245,
      customerStatus: "PARTIALLY_PAID",
      clearanceStatus: "CLEARED",
    },
  };

  const reconciled = types.reconcileInvoicePostedTotalsAfterWrite(invoice, {
    merchandiseTotal: 270,
    surcharge: 0,
    discount: 0,
    amountPaid: 5,
    lineItems: [
      { id: "a", itemName: "One", quantity: 1, labelCount: 1, unitPrice: 200, lineTotal: 200 },
      { id: "b", itemName: "Two", quantity: 1, labelCount: 1, unitPrice: 70, lineTotal: 70 },
    ],
  });

  assert.equal(reconciled.cost, 270);
  assert.equal(reconciled.balance, 265);
  assert.equal(reconciled.lineItems[1].lineTotal, 70);
  assert.equal(reconciled.paymentSummary.invoiceTotal, 270);
  assert.equal(reconciled.paymentSummary.outstandingBalance, 265);
});
