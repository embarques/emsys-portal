import assert from "node:assert/strict";
import test from "node:test";
import { createPortalLoader } from "../../scripts/lib/portal-modules.mjs";

const load = createPortalLoader({ apiClient: {} });
const journals = load("src/lib/invoices/invoice-journals.ts");

const t = (key) => key;

function journal(overrides = {}) {
  return {
    id: "68f0000000000000000000a1",
    amount: 25,
    description: "",
    transactionType: "PAYMENT",
    clearanceStatus: "OUTSTANDING",
    paymentMethod: { name: "CHECK" },
    paymentReference: "1234",
    checkNumber: "1234",
    createdAt: "2026-11-26T16:11:00.000Z",
    employee: { name: "Clerk" },
    date: "2026-11-26",
    ...overrides,
  };
}

test("maps payment journals with clearance and payment fallback description", () => {
  const payment = journals.mapJournalToInvoicePayment(journal(), "inv-1", t);
  assert.equal(payment.transactionType, "PAYMENT");
  assert.equal(payment.clearanceStatus, "OUTSTANDING");
  assert.equal(payment.description, "invoices.view.payments.fallbackDescription.payment");
  assert.equal(payment.referenceNumber, "1234");
});

test("maps discount and surcharge journals with typed fallback descriptions", () => {
  const discount = journals.mapJournalToInvoicePayment(
    journal({ transactionType: "DISCOUNT", clearanceStatus: "NOT_REQUIRED", paymentMethod: { name: "CASH" } }),
    "inv-1",
    t,
  );
  const surcharge = journals.mapJournalToInvoicePayment(
    journal({ transactionType: "SURCHARGE", description: "Custom surcharge note" }),
    "inv-1",
    t,
  );

  assert.equal(discount.transactionType, "DISCOUNT");
  assert.equal(discount.description, "invoices.view.payments.fallbackDescription.discount");
  assert.equal(discount.clearanceStatus, "NOT_REQUIRED");
  assert.equal(surcharge.transactionType, "SURCHARGE");
  assert.equal(surcharge.description, "Custom surcharge note");
});

test("invoice journal list keeps discounts and surcharges with payments", () => {
  const rows = journals.mapInvoiceJournalsToPayments(
    [
      journal({ id: "1", transactionType: "PAYMENT" }),
      journal({ id: "2", transactionType: "DISCOUNT" }),
      journal({ id: "3", transactionType: "SURCHARGE" }),
      journal({ id: "4", transactionType: "EXPENSE" }),
      journal({ id: "5", amount: 0, transactionType: "INITIAL-PAYMENT" }),
    ],
    "inv-1",
    t,
  );

  assert.deepEqual(
    rows.map((row) => row.transactionType),
    ["PAYMENT", "DISCOUNT", "SURCHARGE"],
  );
});

test("print receipt is limited to payment and initial registration journals", () => {
  assert.equal(
    journals.canPrintInvoicePaymentReceipt({ id: "68f0000000000000000000a1", transactionType: "PAYMENT" }),
    true,
  );
  assert.equal(
    journals.canPrintInvoicePaymentReceipt({ id: "68f0000000000000000000a1", transactionType: "DISCOUNT" }),
    false,
  );
});
