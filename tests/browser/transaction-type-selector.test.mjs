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
  directory = await mkdtemp(path.join(tmpdir(), "emsys-transaction-picker-"));
  const compiler = webpackPackage.webpack({
    mode: "development", devtool: false,
    plugins: [new webpackPackage.webpack.DefinePlugin({ "process.env": JSON.stringify({ NODE_ENV: "development" }) })],
    entry: path.resolve("tests/browser/fixtures/transaction-type-selector.tsx"),
    output: { path: directory, filename: "fixture.js" },
    resolve: { extensions: [".tsx", ".ts", ".js"], alias: {
      "@/lib/i18n$": path.resolve("tests/browser/fixtures/transaction-type-selector-i18n.ts"),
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

/** Prefer the visible tile/list control (grid + list both exist in the DOM). */
function option(page, label) {
  return page.locator("button[data-type-option]:visible").filter({
    has: page.locator("[id$='-label']", { hasText: new RegExp(`^${label}$`) }),
  }).first();
}

async function fixture(hash = "", width = 1200) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(8000);
  await page.goto(`about:blank#${hash}`);
  await page.setContent(`<style>${css}</style><div id="root"></div>`);
  await page.addScriptTag({ content: script });
  await page.locator("button[data-type-option]:visible").first().waitFor();
  return page;
}

async function remount(page, hash = "") {
  await page.goto(`about:blank#${hash}`);
  await page.setContent(`<style>${css}</style><div id="root"></div>`);
  await page.addScriptTag({ content: script });
  await page.locator("button[data-type-option]:visible").first().waitFor();
}

test("desktop root groups every action and drills into income/loan leaves unchanged", async () => {
  const page = await fixture();
  try {
    for (const label of ["Income", "Expenses", "Transfer", "Loans", "Invoice surcharge", "Invoice discount"]) {
      assert.equal(await option(page, label).count(), 1, label);
    }
    assert.equal(await option(page, "Income").locator("[id$='-hint']").textContent(), "Invoice payment or other income");
    await option(page, "Income").click();
    await option(page, "Invoice Payment").click();
    assert.equal(await page.locator("#selection").textContent(), "PAYMENT");

    const direct = {
      Expenses: "EXPENSE",
      Transfer: "TRANSFER",
      "Invoice surcharge": "SURCHARGE",
      "Invoice discount": "DISCOUNT",
    };
    for (const [label, value] of Object.entries(direct)) {
      await remount(page);
      await option(page, label).click();
      assert.equal(await page.locator("#selection").textContent(), value, label);
    }

    await remount(page);
    for (const [label, value] of Object.entries({
      "New Loan": "LOAN-ISSUE",
      "Loan Payment": "LOAN-PAYMENT",
      "Principal Decrease": "LOAN-DECREASE",
      "Principal Increase": "LOAN-INCREASE",
    })) {
      await option(page, "Loans").click();
      await option(page, label).click();
      assert.equal(await page.locator("#selection").textContent(), value, label);
      await page.getByRole("button", { name: /Back to all transaction types/i }).click();
      await option(page, "Income").waitFor();
    }
    await page.screenshot({ path: path.join(tmpdir(), "emsys-transaction-picker-desktop.png") });
  } finally { await page.close(); }
});

test("restricted inventory and loan actions remain disabled", async () => {
  const page = await fixture("restricted");
  try {
    // Inventory stays feature-flagged off in this fixture; Transfer is the single-leaf root action.
    assert.equal(await option(page, "Transfer").isEnabled(), true);
    assert.equal(await option(page, "Loans").isDisabled(), true);
    await option(page, "Transfer").click();
    assert.equal(await page.locator("#selection").textContent(), "TRANSFER");
  } finally { await page.close(); }
});

test("mobile and phone layouts show grouped actions with readable Spanish descriptions and no horizontal overflow", async () => {
  for (const hash of ["es", "es-phone"]) {
    const page = await fixture(hash, 390);
    try {
      for (const label of ["Ingreso", "Gastos", "Transferencia", "Préstamos", "Recargo de factura", "Descuento de factura"]) {
        assert.equal(await option(page, label).count(), 1, label);
      }
      // Root list rows omit hints; drill-down rows keep readable Spanish descriptions.
      await option(page, "Ingreso").click();
      const payment = option(page, "Pago de factura");
      assert.equal(await payment.locator("[id$='-hint']").textContent(), "Factura existente o nueva");
      assert.ok(await payment.locator("[id$='-hint']").evaluate((element) => parseFloat(getComputedStyle(element).fontSize)) >= 12);
      await page.getByRole("button", { name: /Volver a todos/i }).click();
      await option(page, "Préstamos").click();
      await option(page, "Pago de préstamo").click();
      assert.equal(await page.locator("#selection").textContent(), "LOAN-PAYMENT");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.screenshot({ path: path.join(tmpdir(), `emsys-transaction-picker-${hash}.png`), fullPage: true });
    } finally { await page.close(); }
  }
});

test("returning from a transaction keeps its group marked selected", async () => {
  const page = await fixture("expense");
  try {
    assert.equal(await option(page, "Expenses").getAttribute("data-selected"), "true");
    await page.waitForFunction((label) => {
      const active = document.activeElement;
      return active instanceof HTMLButtonElement && active.querySelector("[id$='-label']")?.textContent === label;
    }, "Expenses");
  } finally { await page.close(); }
});

test("picker focuses the current choice and arrow navigation moves across root tiles", async () => {
  const page = await fixture("restricted-expense");
  try {
    const expense = option(page, "Expenses");
    assert.equal(await expense.getAttribute("data-selected"), "true");
    await page.waitForFunction((label) => {
      const active = document.activeElement;
      return active instanceof HTMLButtonElement && active.querySelector("[id$='-label']")?.textContent === label;
    }, "Expenses");
    await page.keyboard.press("ArrowRight");
    assert.equal(await option(page, "Transfer").evaluate((element) => document.activeElement === element), true);
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("#selection").textContent(), "TRANSFER");
  } finally { await page.close(); }
});

test("selected form replaces the picker and section links scroll only its body", async () => {
  for (const width of [1200, 390]) {
    const page = await fixture("inline", width);
    try {
      await option(page, "Income").click();
      await option(page, "Invoice Payment").click();
      const panel = page.getByRole("region", { name: "Transaction type", exact: true });
      const nav = panel.getByRole("navigation", { name: "New invoice" });
      await nav.getByRole("button", { name: "Payment & references", exact: true }).waitFor();
      assert.equal(await page.getByText("Select your transaction type", { exact: true }).count(), 0);
      const body = panel.locator("[data-form-body]");
      const navTop = (await nav.boundingBox()).y;
      await nav.getByRole("button", { name: "Payment & references", exact: true }).focus();
      await page.keyboard.press("Enter");
      assert.ok(await body.evaluate((element) => element.scrollTop) > 300);
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-form-section")), true);
      assert.equal((await nav.boundingBox()).y, navTop);
      assert.equal(await page.locator("#selection").textContent(), "");
      await nav.getByRole("button", { name: "New invoice", exact: true }).click();
      assert.equal(await body.evaluate((element) => element.scrollTop), 0);
      await page.getByRole("button", { name: "Toggle customers" }).click();
      await nav.getByRole("button", { name: "Customers", exact: true }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.screenshot({ path: path.join(tmpdir(), `emsys-transaction-inline-${width}.png`) });
      await page.getByRole("button", { name: "Change transaction", exact: true }).click();
      assert.equal(await option(page, "Invoice Payment").isVisible(), true);
      await page.getByRole("button", { name: /Back to all transaction types/i }).click();
      assert.equal(await option(page, "Expenses").isVisible(), true);
    } finally { await page.close(); }
  }
});

test("keyboard navigation into a new section scrolls that section to the top of the form body, clicks do not", async () => {
  const page = await fixture("inline");
  try {
    await option(page, "Income").click();
    await option(page, "Invoice Payment").click();
    const body = page.locator("[data-form-body]");
    const offsetFromTop = (name) => page.evaluate((title) => {
      const section = Array.from(document.querySelectorAll("[data-form-section]")).find((element) => element.querySelector("h3")?.textContent === title);
      return Math.round(section.getBoundingClientRect().top - document.querySelector("[data-form-body]").getBoundingClientRect().top);
    }, name);
    await page.getByLabel("Assignment field").click();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.closest("label")?.textContent), "Invoice details field");
    assert.equal(await offsetFromTop("Invoice details"), 16);
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.closest("label")?.textContent), "Invoice notes field");
    assert.equal(await offsetFromTop("Invoice details"), 16);
    await page.keyboard.press("Tab");
    assert.equal(await offsetFromTop("Invoice amount"), 16);
    const scrollTop = await body.evaluate((element) => element.scrollTop);
    await page.getByLabel("Invoice amount field").click();
    assert.equal(await body.evaluate((element) => element.scrollTop), scrollTop);
  } finally { await page.close(); }
});
