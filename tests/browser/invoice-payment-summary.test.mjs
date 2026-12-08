import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { before, after, test } from "node:test";
import { chromium } from "@playwright/test";
import webpackPackage from "next/dist/compiled/webpack/webpack.js";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

let browser, directory, script, css;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "emsys-payment-summary-"));
  const stubs = path.resolve("tests/browser/fixtures/invoice-payment-summary-stubs.tsx");
  const i18n = path.resolve("tests/browser/fixtures/invoice-payment-summary-i18n.ts");
  const compiler = webpackPackage.webpack({
    mode: "development", devtool: false,
    plugins: [new webpackPackage.webpack.DefinePlugin({ "process.env": JSON.stringify({ NODE_ENV: "development" }) })],
    entry: path.resolve("tests/browser/fixtures/invoice-payment-summary.tsx"),
    output: { path: directory, filename: "fixture.js" },
    resolve: { extensions: [".tsx", ".ts", ".js"], alias: {
      "@/lib/auth/hooks/use-auth$": stubs,
      "@/components/invoices/invoice-line-items-section$": stubs,
      "@/components/invoices/invoice-documents-section$": stubs,
      "@/components/invoices/invoice-activity-section$": stubs,
      "@/components/invoices/invoice-barcode-status-section$": stubs,
      "@/components/app-shell/feedback-provider$": stubs,
      "@/lib/invoices/hooks/use-invoices$": stubs,
      "@/lib/orders/hooks/use-orders$": stubs,
      "@/components/invoices/invoice-package-tracker-section$": stubs,
      "@/components/invoices/invoice-payments-section$": stubs,
      "@/components/addresses/address-action-row$": stubs,
      "@/components/phones/phone-action-row$": stubs,
      "@/components/app-shell/table-selection-actions-menu$": stubs,
      "@/lib/i18n$": i18n,
      "@/lib/i18n/translate-current$": i18n,
      "@": path.resolve("src"),
    } },
    module: { rules: [{ test: /\.tsx?$/, exclude: /node_modules/, use: path.resolve("tests/browser/fixtures/typescript-loader.cjs") }] },
  });
  await new Promise((resolve, reject) => compiler.run((error, stats) => compiler.close(() => error || stats.hasErrors() ? reject(error ?? new Error(stats.toString())) : resolve())));
  script = await readFile(path.join(directory, "fixture.js"), "utf8");
  const cssPath = path.resolve("src/app/globals.css");
  css = (await postcss([tailwind()]).process(await readFile(cssPath, "utf8"), { from: cssPath })).css;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); if (directory) await rm(directory, { recursive: true, force: true }); });

// $1,000 invoice: $300 cleared, two checks totalling $250 still waiting.
const PARTIALLY_CLEARED = {
  invoiceTotal: 1000, discount: 0, totalPaid: 300, outstandingBalance: 700,
  pendingClearance: 250, pendingClearanceCount: 2, balanceAfterClearance: 450,
  customerStatus: "PARTIALLY_PAID", clearanceStatus: "PARTIALLY_CLEARED",
};

async function fixture(options = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>');
  await page.evaluate(options => {
    window.invoicePaymentSummaryFixture = { locale: "en", payment: 300, balance: 700, paidStatus: "OPEN", ...options };
    window.process = { env: { NODE_ENV: "development" } };
  }, options);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: script });
  await page.getByText("INV-7001").first().waitFor();
  return page;
}

const rowValue = (page, label) => page.getByText(label, { exact: true }).locator("..").locator(":scope > span").last();

test("an open invoice shows posted balance and the receipts awaiting clearance in order", async () => {
  const page = await fixture({ paymentSummary: PARTIALLY_CLEARED });
  try {
    assert.equal(await rowValue(page, "Cost").innerText(), "$1,000.00");
    assert.equal(await rowValue(page, "Total Paid").innerText(), "−$300.00");
    assert.equal(await page.getByText("Discount", { exact: true }).count(), 0);
    assert.equal(await page.getByText("Surcharge", { exact: true }).count(), 0);
    assert.equal(await rowValue(page, "Payment Status").innerText(), "Open");
    assert.equal(await rowValue(page, "Outstanding Balance").innerText(), "$700.00");
    assert.equal(await rowValue(page, "Payments pending clearance").innerText(), "$250.00");
    const status = await page.getByText("Payment Status", { exact: true }).boundingBox();
    const cost = await page.getByText("Cost", { exact: true }).boundingBox();
    const paid = await page.getByText("Total Paid", { exact: true }).boundingBox();
    const outstanding = await page.getByText("Outstanding Balance", { exact: true }).boundingBox();
    const pending = await page.getByText("Payments pending clearance", { exact: true }).boundingBox();
    assert.ok(status.y < cost.y && cost.y < paid.y && paid.y < outstanding.y && outstanding.y < pending.y);
    assert.equal(await page.getByText("Payment Clearance", { exact: true }).count(), 0);
  } finally { await page.close(); }
});

test("invoice footer groups payment, surcharge, and discount actions", async () => {
  const page = await fixture({ paymentSummary: PARTIALLY_CLEARED });
  try {
    const menu = page.getByLabel("Actions menu");
    const payment = menu.getByRole("button", { name: "Register invoice payment", exact: true });
    const surcharge = menu.getByRole("button", { name: "Register invoice surcharge", exact: true });
    const discount = menu.getByRole("button", { name: "Register invoice discount", exact: true });
    assert.equal(await payment.count(), 1);
    assert.equal(await surcharge.count(), 1);
    assert.equal(await discount.count(), 1);
    // Order and grouping matter; absolute sibling indexes drift when edit/comment
    // actions or separators are added ahead of this financial block.
    const positions = await Promise.all([payment, surcharge, discount].map((item) => item.evaluate((node) => [...node.parentElement.children].indexOf(node))));
    assert.ok(positions[0] < positions[1] && positions[1] < positions[2], `expected payment → surcharge → discount, got ${positions}`);
    assert.equal(positions[1] - positions[0], 1, "payment and surcharge must be contiguous");
    assert.equal(positions[2] - positions[1], 1, "surcharge and discount must be contiguous");
    await surcharge.click();
    assert.equal(await page.getByLabel("Selected financial action").innerText(), "SURCHARGE");
  } finally { await page.close(); }
});

test("a fully pending receipt keeps the invoice open until it posts", async () => {
  const page = await fixture({ payment: 0, balance: 1000, paymentSummary: {
    ...PARTIALLY_CLEARED, totalPaid: 0, outstandingBalance: 1000, pendingClearance: 1000,
    balanceAfterClearance: 0, customerStatus: "PAID", clearanceStatus: "OUTSTANDING",
  } });
  try {
    assert.equal(await rowValue(page, "Payment Status").innerText(), "Open");
    assert.equal(await rowValue(page, "Outstanding Balance").innerText(), "$1,000.00");
    assert.equal(await rowValue(page, "Payments pending clearance").innerText(), "$1,000.00");
  } finally { await page.close(); }
});

// Legacy APIs omit paymentSummary. amountPaid must agree with cost − balance so
// getInvoiceBalanceAmount keeps the stored outstanding (it prefers charge-derived
// totals when they disagree — see invoice-total unit coverage).
for (const [status, balance, payment] of [["OPEN", 300, 700], ["CLOSED", 0, 1000]]) {
  test(`legacy ${status} invoice uses stored balance and omits pending row`, async () => {
    const page = await fixture({ paidStatus: status, balance, payment, paymentSummary: undefined });
    try {
      assert.equal(await rowValue(page, "Outstanding Balance").innerText(), `$${balance}.00`);
      assert.equal(await page.getByText("Payments pending clearance", { exact: true }).count(), 0);
    } finally { await page.close(); }
  });
}

test("Spanish distinguishes the posted and pending amounts", async () => {
  const page = await fixture({ locale: "es", paymentSummary: PARTIALLY_CLEARED });
  try {
    assert.equal(await rowValue(page, "Saldo pendiente").innerText(), "$700.00");
    assert.equal(await rowValue(page, "Pagos pendientes de compensación").innerText(), "$250.00");
  } finally { await page.close(); }
});

test("an invoice with accounting entries shows the void message only after Delete is pressed", async () => {
  const page = await fixture({ paymentSummary: PARTIALLY_CLEARED, hasAccountingEntries: true });
  const remove = page.getByRole("button", { name: "Delete", exact: true });
  assert.equal(await remove.isEnabled(), true);
  assert.equal(await page.getByText("Void the invoice instead.", { exact: false }).count(), 0);
  await remove.click();
  assert.equal(await page.getByText("Void the invoice instead.", { exact: false }).count(), 1);
  await page.close();
});

test("an invoice without accounting entries can still be deleted", async () => {
  const page = await fixture({ paymentSummary: undefined, payment: 0, balance: 1000, hasAccountingEntries: false });
  assert.equal(await page.getByRole("button", { name: "Delete", exact: true }).isEnabled(), true);
  assert.equal(await page.getByText("Void the invoice instead.", { exact: false }).count(), 0);
  await page.close();
});

test("users without delete permission are not told about a delete they cannot make", async () => {
  const page = await fixture({ paymentSummary: PARTIALLY_CLEARED, hasAccountingEntries: true, canDelete: false });
  assert.equal(await page.getByRole("button", { name: "Delete", exact: true }).count(), 0);
  assert.equal(await page.getByText("Void the invoice instead.", { exact: false }).count(), 0);
  await page.close();
});

test("the void-instead explanation is translated", async () => {
  const page = await fixture({ locale: "es", paymentSummary: PARTIALLY_CLEARED, hasAccountingEntries: true });
  await page.getByRole("button", { name: "Eliminar", exact: true }).click();
  assert.equal(await page.getByText("Anule la factura en su lugar.", { exact: false }).count(), 1);
  await page.close();
});

test("posting an invoice comment validates its length and keeps a stale draft", async () => {
  const page = await fixture({ staleComment: true });
  try {
    const input = page.getByRole("textbox", { name: "Add comment" });
    const post = page.getByRole("button", { name: "Post comment", exact: true });
    await page.getByRole("button", { name: "Add invoice comment", exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA");

    await input.fill("🌴".repeat(2001));
    await post.click();
    await page.getByText("Enter no more than 2,000 characters.").waitFor();
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    assert.equal(await page.evaluate(() => window.invoicePaymentSummaryFixture.commentSubmissions), undefined);

    await input.fill("  Call before delivery.  ");
    await post.click();
    await page.getByText("The invoice changed.", { exact: false }).waitFor();
    assert.equal(await input.inputValue(), "  Call before delivery.  ");
    assert.deepEqual(await page.evaluate(() => window.invoicePaymentSummaryFixture.commentSubmissions), [
      { invoiceId: "68f0000000000000000000a1", description: "Call before delivery.", version: "v1:" + "a".repeat(64) },
    ]);
    await page.evaluate(() => { window.invoicePaymentSummaryFixture.staleComment = false; });
    await post.click();
    await page.waitForFunction(() => document.querySelector("textarea")?.value === "");
  } finally { await page.close(); }
});

test("invoice readers without direct edit access cannot post comments", async () => {
  const page = await fixture({ canComment: false, comments: [{
    id: "saved-comment", description: "Call after 3 PM.\nRing twice.", createdBy: "Warehouse Clerk",
    createdAt: "2026-11-20T15:00:00Z",
  }] });
  try {
    assert.equal(await page.getByRole("button", { name: "Add invoice comment", exact: true }).count(), 0);
    assert.equal(await page.getByRole("textbox", { name: "Add comment" }).count(), 0);
    const comment = page.getByRole("row").filter({ hasText: "Warehouse Clerk" });
    assert.equal(await comment.count(), 1);
    assert.equal(await comment.getByRole("cell").last().textContent(), "Call after 3 PM.\nRing twice.");
    assert.match(await comment.getByRole("cell").first().textContent(), /11\/20\/2026|Nov 20, 2026/);
  } finally { await page.close(); }
});
