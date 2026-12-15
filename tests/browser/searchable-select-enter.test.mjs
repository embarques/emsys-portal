import assert from "node:assert/strict";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { before, after, test } from "node:test";
import { chromium } from "@playwright/test";
import webpackPackage from "next/dist/compiled/webpack/webpack.js";

let browser;
let directory;
let script;
let paymentAccountsScript;
let compactCss;

async function compileFixture(paymentAccountsEnabled) {
  const filename = paymentAccountsEnabled ? "payment-accounts.js" : "fixture.js";
  const compiler = webpackPackage.webpack({
    mode: "development", devtool: false,
    plugins: [
      new webpackPackage.webpack.DefinePlugin({
        "process.env": JSON.stringify({
          NODE_ENV: "development",
          NEXT_PUBLIC_INVENTORY_ENABLED: "true",
          NEXT_PUBLIC_PAYMENT_ACCOUNTS_ENABLED: String(paymentAccountsEnabled),
        }),
      }),
      // The fixture is injected as one inline script, so lazy chunks cannot be fetched.
      new webpackPackage.webpack.optimize.LimitChunkCountPlugin({ maxChunks: 1 }),
    ],
    entry: path.resolve("tests/browser/fixtures/searchable-select.tsx"),
    output: { path: directory, filename, publicPath: "" },
    resolve: { extensions: [".tsx", ".ts", ".js"], alias: {
      "@/lib/accounting/loans/use-loan-entry$": path.resolve("tests/browser/fixtures/wizard-entry-hooks.ts"),
      "@/lib/accounting/daily-income/use-inventory-payment-entry$": path.resolve("tests/browser/fixtures/wizard-entry-hooks.ts"),
      "@/components/accounting/loan-entry-dialog$": path.resolve("tests/browser/fixtures/wizard-entry-components.tsx"),
      "@/components/accounting/pending-inventory-dispatches-panel$": path.resolve("tests/browser/fixtures/wizard-entry-components.tsx"),
      "@/lib/inventory/hooks/use-inventory$": path.resolve("tests/browser/fixtures/inventory-hooks.ts"),
      "@/lib/employees/hooks/use-employees$": path.resolve("tests/browser/fixtures/inventory-hooks.ts"),
      "@/lib/auth/hooks/use-auth$": path.resolve("tests/browser/fixtures/documents-auth.ts"),
      "@/providers/auth-provider$": path.resolve("tests/browser/fixtures/documents-auth.ts"),
      "@/lib/i18n$": path.resolve("tests/browser/fixtures/i18n.ts"),
      "@/lib/branches/hooks/use-branches$": path.resolve("tests/browser/fixtures/branches.ts"),
      "@/lib/customers/hooks/use-customers$": path.resolve("tests/browser/fixtures/customers.ts"),
      "@/hooks/use-address-autocomplete$": path.resolve("tests/browser/fixtures/address-autocomplete.ts"),
      "@": path.resolve("src"),
    } },
    module: { rules: [{ test: /\.tsx?$/, exclude: /node_modules/,
      use: path.resolve("tests/browser/fixtures/typescript-loader.cjs") }] },
  });
  await new Promise((resolve, reject) => compiler.run((error, stats) => {
    compiler.close(() => {
      if (error || stats.hasErrors()) reject(error ?? new Error(stats.toString()));
      else resolve();
    });
  }));
  return readFile(path.join(directory, filename), "utf8");
}

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "emsys-select-test-"));
  script = await compileFixture(false);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function chooseWizardEmployee(page, id = "journal-employee") {
  await page.locator(`#${id}-source-employee`).click();
  const inline = page.getByRole("radio", { name: /Maria/ });
  const picker = page.getByRole("combobox").and(page.locator(`#${id}`));
  await inline.or(picker).waitFor();
  if (await inline.isVisible()) {
    await inline.click();
  } else {
    await picker.click();
    await page.getByRole("option", { name: /Maria/ }).click();
  }
}

async function chooseBankMethod(page, name) {
  const bank = page.locator("#journal-payment-channel-bank");
  if (await bank.getAttribute("aria-checked") !== "true") await bank.click();
  const radio = page.locator('#journal-payment, [id^="journal-payment-option-"]').and(
    page.getByRole("radio").filter({ hasText: name }),
  );
  const picker = page.getByRole("combobox").and(page.locator("#journal-payment"));
  await radio.or(picker).waitFor();
  if (await radio.isVisible()) {
    await radio.click();
  } else {
    if (await picker.getAttribute("aria-expanded") !== "true") await picker.click();
    await page.getByRole("option", { name, exact: true }).click();
  }
}

async function chooseAccount(page, id, name) {
  const radio = page.locator(`#${id}, [id^="${id}-option-"]`).and(
    page.getByRole("radio").filter({ hasText: name }),
  );
  const picker = page.getByRole("combobox").and(page.locator(`#${id}`));
  await radio.or(picker).waitFor();
  if (await radio.isVisible()) {
    await radio.click();
  } else {
    await picker.click();
    await page.getByRole("option", { name }).click();
  }
}

const continueWizard = (page) => page.getByRole("button", { name: "accounting.dailyIncome.wizard.continueToStep", exact: true }).click();
const previousWizard = (page) => page.getByRole("button", { name: "common.actions.previous", exact: true }).click();
const previousCategory = (page) => page.getByRole("button", { name: "accounting.dailyIncome.wizard.typeSelector.back", exact: true }).click();

async function expectWizardEmployee(page, id = "journal-employee") {
  const picker = page.locator(`#${id}`);
  await picker.waitFor();
  const selection = await picker.evaluate((element) => element instanceof HTMLInputElement
    ? element.value
    : element.getAttribute("aria-checked") === "true" ? element.textContent : null);
  assert.match(selection ?? "", /Maria/);
}

async function chooseFixtureInvoice(page, name = /80430/) {
  await page.locator("#journal-invoice").waitFor();
  const inline = page.getByRole("radio", { name });
  if (await inline.isVisible()) {
    await inline.click();
  } else {
    await page.locator("#journal-invoice").click();
    await page.getByRole("option", { name }).click();
  }
}

async function chooseInvoiceTransactionType(page, type) {
  const prefix = "accounting.dailyIncome.wizard.typeSelector";
  if (type === "PAYMENT" || type === "INITIAL-PAYMENT") {
    await page.getByRole("button", { name: `${prefix}.groups.income`, exact: true }).click();
    await page.getByRole("button", { name: `${prefix}.groups.invoicePayment`, exact: true }).click();
  } else if (type === "SURCHARGE") {
    await page.getByRole("button", { name: `${prefix}.groups.invoiceSurcharge`, exact: true }).click();
  } else if (type === "DISCOUNT") {
    await page.getByRole("button", { name: `${prefix}.groups.invoiceDiscount`, exact: true }).click();
  } else {
    await page.getByRole("button", { name: `${prefix}.options.${type}`, exact: true }).click();
  }
  await chooseWizardEmployee(page);
  if (type === "INITIAL-PAYMENT") {
    await chooseFixtureInvoice(page, "accounting.dailyIncome.form.placeholders.createNewInvoice");
  }
}

async function fixture(width = 1280, kind = "select", settings = {}, paymentAccountsEnabled = false) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.on("pageerror", (error) => console.error(error));
  page.setDefaultTimeout(5000);
  await page.setContent('<div id="root"></div>');
  await page.evaluate((kind) => { document.documentElement.dataset.fixture = kind; }, kind);
  await page.evaluate((settings) => Object.assign(document.documentElement.dataset, settings), settings);
  if (settings.styled || kind === "wizard") {
    const cssPath = path.resolve("src/app/globals.css");
    compactCss ??= (await postcss([tailwind()]).process(await readFile(cssPath, "utf8"), { from: cssPath })).css;
    await page.addStyleTag({ content: compactCss });
  } else {
    await page.addStyleTag({ content: '.hidden {display:none} @media(min-width:768px) { .md\\:hidden {display:none} .md\\:block {display:block} }' });
  }
  if (paymentAccountsEnabled) paymentAccountsScript ??= compileFixture(true);
  await page.addScriptTag({ content: paymentAccountsEnabled ? await paymentAccountsScript : script });
  if (kind === "stepper") { await page.getByRole("navigation", { name: "Appointment steps" }).waitFor(); return page; }
  if (kind === "wizard") { await page.getByTestId("transaction-wizard").waitFor(); return page; }
  await page.locator("form").waitFor();
  const first = { "number-mode": "#test-number-mode", comments: "#comment-purpose-0", statement: "#statement-branch", transaction: "#transaction", customer: "#sender", address: "#address" }[kind] ?? "#branch";
  if (kind === "comments" && settings.quickEntry === "true") await page.getByRole("group", { name: "orders.comments.columns.purpose" }).first().waitFor();
  else await page.locator(first).waitFor();
  return page;
}

test("Enter traverses populated searchable and plain selects without changing their values", async () => {
  const page = await fixture();
  try {
    await page.locator("#first").press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "branch");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "plain");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "last");
    assert.equal(await page.locator("#value").textContent(), "NY");
    assert.equal(await page.locator("#changes").textContent(), "0");
  } finally { await page.close(); }
});

test("address suggestions either accept the highlighted result or advance without changing text", async () => {
  for (const selectSuggestion of [false, true]) {
    const page = await fixture(1280, "address");
    try {
      await page.locator("#address").fill("123 Main");
      if (selectSuggestion) await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement.id === "apartment");
      assert.equal(await page.locator("#address").inputValue(), selectSuggestion ? "123 Main St" : "123 Main");
    } finally { await page.close(); }
  }
});

test("customer selection advances and optional receiver can be skipped", async () => {
  const page = await fixture(1280, "customer");
  try {
    await page.locator("#sender").press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "receiver");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "after-party");
    await page.locator("#sender").press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "receiver");
  } finally { await page.close(); }
});

test("customer search with no results does not trap Enter", async () => {
  const page = await fixture(1280, "customer");
  try {
    await page.locator("#sender").fill("missing");
    await page.waitForTimeout(350);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "receiver");
  } finally { await page.close(); }
});

test("daily income statement skips server-owned date and US currency settings", async () => {
  const page = await fixture(1280, "statement");
  try {
    await page.locator("#statement-branch").press("Enter");
    assert.equal(await page.locator("#statement-date").isDisabled(), true);
    assert.equal(await page.locator("#statement-currency").count(), 0);
    assert.equal(await page.locator("#statement-rate").count(), 0);
    await page.waitForFunction(() => document.activeElement.type === "submit");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("submitted").textContent === "1");
  } finally { await page.close(); }
});

test("daily income RD exposes exchange rate and focuses it after choosing DOP", async () => {
  const page = await fixture(1280, "statement");
  try {
    await page.locator("#statement-branch").click();
    await page.getByRole("option", { name: "RD — Dominican Republic", exact: true }).click();
    assert.equal(await page.locator("#statement-rate").isVisible(), true);
    await page.locator("#statement-currency").press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "statement-rate");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("submitted").textContent === "1");
  } finally { await page.close(); }
});

test("daily income validation focuses a missing custom branch selector", async () => {
  const page = await fixture(1280, "statement");
  try {
    await page.getByRole("button", { name: "common.ui.clearSelection" }).dispatchEvent("pointerdown");
    await page.locator('button[type="submit"]').click();
    await page.waitForFunction(() => document.activeElement.id === "statement-branch");
    assert.equal(await page.locator("#statement-branch").getAttribute("aria-invalid"), "true");
    assert.equal(await page.locator("#submitted").textContent(), "0");
  } finally { await page.close(); }
});

test("daily income expense advances across accounts, amount and description into review", async () => {
  const page = await fixture(1280, "transaction", { step: "amounts" });
  try {
    assert.equal(await page.locator("#journal-payment").count(), 0);
    await page.locator("#journal-source").press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "journal-account");
    await page.locator("#journal-account").press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "journal-amount");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "journal-description");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("step").textContent === "review");
  } finally { await page.close(); }
});

test("daily income check payment focuses the newly mounted bank and check fields", async () => {
  const page = await fixture(1280, "transaction", { step: "payment", transactionType: "SALES" });
  try {
    await chooseBankMethod(page, "CHECK");
    await page.locator("#journal-bank-account").waitFor();
    await page.locator("#journal-check-number").waitFor();
    await page.locator("#save").click();
    await page.waitForFunction(() => document.activeElement.id === "journal-check-number");
    assert.equal(await page.locator("#step").textContent(), "payment");
  } finally { await page.close(); }
});

test("pickup starts with one draft without stealing focus and Enter completes an item comment", async () => {
  const page = await fixture(1280, "comments");
  try {
    assert.equal(await page.evaluate(() => document.activeElement.id), "before-comments");
    assert.equal(await page.locator("#comments-value").textContent(), "[]");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "comment-purpose-0");
    await page.locator("#comment-purpose-0").fill("PICKUP");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "comment-item-0");
    await page.locator("#comment-item-0").fill("box");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "comment-quantity-0");
    await page.locator("#comment-quantity-0").fill("2");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "comment-purpose-1");
    const comments = JSON.parse(await page.locator("#comments-value").textContent());
    assert.equal(comments.length, 1);
    assert.equal(comments[0].quantity, "2");
    await page.locator("#new-record").click();
    await page.locator("#comment-purpose-0").waitFor();
    assert.equal(await page.locator("#comments-value").textContent(), "[]");
  } finally { await page.close(); }
});

test("pickup comment purpose advances to text and Enter retains the completed note", async () => {
  const page = await fixture(1280, "comments");
  try {
    await page.keyboard.press("Enter");
    await page.locator("#comment-purpose-0").fill("OTHER");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "comment-note-0");
    await page.locator("#comment-note-0").fill("Call before arriving");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "comment-purpose-1");
    const comments = JSON.parse(await page.locator("#comments-value").textContent());
    assert.equal(comments.length, 1);
    assert.equal(comments[0].description, "Call before arriving");
  } finally { await page.close(); }
});

test("closed cmdk input advances instead of swallowing Enter", async () => {
  const page = await fixture();
  try {
    await page.locator("#branch").focus();
    await page.keyboard.press("Escape");
    await page.locator('[aria-label="common.ui.clearSelection"]').dispatchEvent("pointerdown");
    await page.waitForFunction(() => document.activeElement.id === "branch");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "plain");
  } finally { await page.close(); }
});

test("a closed preselected dropdown keeps its value and advances on one Enter", async () => {
  const page = await fixture();
  try {
    await page.locator("#branch").focus();
    await page.getByRole("button", { name: "common.ui.closeOptions" }).click();
    assert.equal(await page.locator("#branch").getAttribute("aria-expanded"), "false");
    await page.locator("#branch").press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "plain");
    assert.equal(await page.locator("#value").textContent(), "NY");
    assert.equal(await page.locator("#changes").textContent(), "0");
  } finally { await page.close(); }
});

test("typing or arrows selects a different option and advances", async () => {
  for (const mode of ["typing", "arrows"]) {
    const page = await fixture();
    try {
      await page.locator("#branch").focus();
      if (mode === "typing") await page.locator("#branch").fill("RD");
      else await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement.id === "plain");
      assert.equal(await page.locator("#value").textContent(), "RD");
      assert.equal(await page.locator("#changes").textContent(), "1");
    } finally { await page.close(); }
  }
});

test("no matches does not trap focus or erase the existing selection", async () => {
  const page = await fixture();
  try {
    await page.locator("#branch").focus();
    await page.locator("#branch").fill("no matching branch");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "plain");
    assert.equal(await page.locator("#value").textContent(), "NY");
  } finally { await page.close(); }
});

test("plain dropdown closing does not steal focus back from the next field", async () => {
  const page = await fixture();
  try {
    await page.locator("#plain").click();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "last");
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => document.activeElement.id), "last");
  } finally { await page.close(); }
});

test("mobile selection does not advance to another field", async () => {
  const page = await fixture(390);
  try {
    await page.locator("#branch").focus();
    await page.locator("#branch").fill("RD");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("#value").textContent(), "RD");
    assert.notEqual(await page.evaluate(() => document.activeElement.id), "plain");
    assert.notEqual(await page.evaluate(() => document.activeElement.id), "last");
  } finally { await page.close(); }
});

test("desktop search keeps accepting characters after the first keystroke", async () => {
  const page = await fixture();
  try {
    const input = page.locator("#branch");
    await input.click();
    await input.press("ControlOrMeta+A");
    await page.keyboard.type("RD", { delay: 120 });
    assert.equal(await input.inputValue(), "RD");
    assert.equal(await input.evaluate(el => el === document.activeElement), true);
  } finally { await page.close(); }
});

test("quick invoice entry advances from cost to amount before saving", async () => {
  const page = await fixture(1280, "transaction", { step: "amounts", transactionType: "INITIAL-PAYMENT", quickEntry: "true" });
  try {
    assert.equal(await page.locator("#journal-payment-channel-cash").isVisible(), true);
    await page.locator("#journal-invoice-number-mode-custom").click();
    await page.locator("#journal-invoice-number").fill("80424");
    await page.locator("#journal-invoice-cost").fill("200");
    await page.locator("#journal-invoice-cost").press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "journal-invoice-discount");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement.id === "journal-amount");
    assert.equal(await page.locator("#submitted").textContent(), "0");
    await page.locator("#journal-amount").fill("150");
    await page.locator("#journal-amount").press("Enter");
    await page.waitForFunction(() => document.getElementById("submitted").textContent === "1");
    assert.equal(await page.locator("#step").textContent(), "amounts");
  } finally { await page.close(); }
});

test("existing stepped invoice form keeps payment selection in its own step", async () => {
  const page = await fixture(1280, "transaction", { step: "amounts", transactionType: "INITIAL-PAYMENT" });
  try {
    assert.equal(await page.locator("#journal-payment-channel-cash").isVisible(), false);
    await page.locator("#journal-invoice-cost").fill("200");
    await page.locator("#save").click();
    await page.waitForFunction(() => document.getElementById("step").textContent === "payment");
    assert.equal(await page.locator("#journal-payment-channel-cash").isVisible(), true);
    assert.equal(await page.locator("#submitted").textContent(), "0");
  } finally { await page.close(); }
});


for (const width of [1280, 390]) {
  test(`separate invoice categories preserve payment entry at ${width}px`, async () => {
    const page = await fixture(width, "wizard", {styled: true});
    try {
      await typeCategory(page, "income").click();
      await typeCategory(page, "invoicePayment").click();
      await chooseWizardEmployee(page);
      await chooseFixtureInvoice(page);
      assert.equal(await page.locator("#journal-invoice-sender").textContent(), "Ana Sender");
      assert.equal(await page.locator("#journal-invoice-receiver").textContent(), "Luis Receiver");
      await page.locator("#journal-amount").fill("20");
      await continueWizard(page);
      await chooseBankMethod(page, "CHECK");
      await chooseAccount(page, "journal-bank-account", "Settlement");
      await page.locator("#journal-check-number").fill("000123");
      await continueWizard(page);
      await page.getByRole("button", {name: "accounting.dailyIncome.wizard.saveTransaction", exact: true}).click();
      await page.waitForFunction(() => document.getElementById("submitted").textContent === "1");
      const values = JSON.parse(await page.locator("#submitted-values").textContent());
      assert.equal(values.paymentMethodName, "CHECK");
      assert.equal(values.employeeName, "Maria");
      assert.equal(values.checkNumber, "000123");
      assert.equal(await page.locator("#journal-invoice-cost").count(), 0);
    } finally { await page.close(); }
  });
}

test("assigned to switches between employee and daily route segments", async () => {
  const page = await fixture(1280, "wizard", { styled: true });
  try {
    await typeCategory(page, "income").click();
    await typeCategory(page, "invoicePayment").click();
    const employeeSegment = page.locator("#journal-employee-source-employee");
    const routeSegment = page.locator("#journal-employee-source-route");
    assert.equal(await page.locator("#journal-employee-source-creator").getAttribute("aria-checked"), "true");
    await employeeSegment.click();
    assert.equal(await employeeSegment.getAttribute("aria-checked"), "true");
    assert.equal(await page.locator("#journal-employee").isVisible(), true);
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "journal-employee");
    await routeSegment.click();
    assert.equal(await routeSegment.getAttribute("aria-checked"), "true");
    assert.equal(await page.locator("#journal-route").isVisible(), true);
    assert.equal(await page.locator("#journal-employee").count(), 0);
    await page.waitForFunction(() => document.activeElement?.id === "journal-route");
    await page.keyboard.press("Escape");
    await employeeSegment.click();
    assert.equal(await page.locator("#journal-employee").isVisible(), true);
    assert.equal(await page.locator("#journal-route").count(), 0);
    await page.waitForFunction(() => document.activeElement?.id === "journal-employee");
  } finally { await page.close(); }
});

test("invalid transaction focuses the missing invoice without submitting", async () => {
  const page = await fixture(1280, "wizard", {styled: true});
  try {
    await typeCategory(page, "income").click();
    await typeCategory(page, "invoicePayment").click();
    await chooseWizardEmployee(page);
    await continueWizard(page);
    await page.locator('#journal-invoice[aria-invalid="true"]').waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "journal-invoice");
    assert.equal(await page.locator("#submitted").textContent(), "0");
  } finally { await page.close(); }
});

test("changing transaction categories preserves the selected employee and payment method", async () => {
  const page = await fixture(1280, "wizard");
  try {
    await chooseInvoiceTransactionType(page, "PAYMENT");
    await chooseFixtureInvoice(page);
    await page.locator("#journal-amount").fill("20");
    await continueWizard(page);
    await chooseBankMethod(page, "CHECK");
    await previousWizard(page);
    await previousWizard(page);
    await previousWizard(page);
    await typeCategory(page, "otherIncome").click();
    await expectWizardEmployee(page);
    await continueWizard(page);
    await chooseAccount(page, "journal-account", "Sales");
    await page.locator("#journal-amount").fill("20");
    await continueWizard(page);
    assert.equal(await page.locator("#journal-payment-channel-bank").getAttribute("aria-checked"), "true");
    const method = await page.locator("#journal-payment").evaluate((element) => element instanceof HTMLInputElement
      ? element.value
      : element.getAttribute("aria-checked") === "true" ? element.textContent : null);
    assert.match(method ?? "", /CHECK/);
    assert.equal(await page.locator("#submitted").textContent(), "0");
  } finally { await page.close(); }
});

for (const transactionType of ["INITIAL-PAYMENT", "PAYMENT", "EXPENSE", "SALES", "DISCOUNT", "SURCHARGE", "TRANSFER", "LOAN", "INVENTORY"]) {
  test(`Enter saves ${transactionType} from review`, async () => {
    const page = await fixture(1280, "transaction", { step: "review", transactionType, ready: "true" });
    try {
      await page.waitForFunction(() => document.activeElement?.id === "save");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.getElementById("submitted").textContent === "1");
    } finally { await page.close(); }
  });
}


for (const transactionType of ["INITIAL-PAYMENT", "PAYMENT", "EXPENSE", "SALES", "DISCOUNT", "SURCHARGE", "TRANSFER", "INVENTORY"]) {
  const hasPaymentStep = !["INVENTORY", "DISCOUNT", "SURCHARGE", "EXPENSE"].includes(transactionType);
  for (const step of hasPaymentStep ? ["assignment", "amounts", "payment"] : ["assignment", "amounts"]) {
    test(`Enter completes ${transactionType} ${step} and moves to the next step`, async () => {
      const page = await fixture(1280, "transaction", { step, transactionType, ready: "true" });
      try {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const last = await page.locator("#transaction").evaluate(form => {
          const fields = [...form.querySelectorAll("input:not([type=hidden]),select,textarea,[role=combobox]")].filter(el => !el.disabled && (!el.readOnly || el.getAttribute("role") === "combobox") && !el.closest('[aria-hidden="true"], [inert]') && el.tabIndex >= 0 && el.getClientRects().length > 0);
          return fields.at(-1)?.id;
        });
        const finalField = last ? page.locator(`#${last}`) : page.locator("#save");
        await finalField.focus();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
        await finalField.press("Enter");
        if (await page.locator("#step").textContent() === step) {
          await page.waitForFunction(() => document.activeElement?.id === "save");
          await page.keyboard.press("Enter");
        }
        const next = step === "assignment" ? "amounts" : step === "amounts" && hasPaymentStep ? "payment"
          : step === "payment" && transactionType === "INITIAL-PAYMENT" ? "parties" : "review";
        await page.waitForFunction(next => document.getElementById("step").textContent === next, next);
        assert.equal(await page.locator("#submitted").textContent(), "0");
      } finally { await page.close(); }
    });
  }
}

test("choosing Enter your own invoice number with the arrow key focuses the custom invoice number input", async () => {
  const page = await fixture(1280, "transaction", { step: "amounts", transactionType: "INITIAL-PAYMENT", ready: "true" });
  try {
    await page.locator("#journal-invoice-number-mode-system").focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.activeElement?.id === "journal-invoice-number");
    assert.equal(await page.locator("#journal-invoice-number-mode-custom").getAttribute("aria-checked"), "true");
  } finally { await page.close(); }
});


test("appointment quick comments use clicks, preserve notes, and prevent duplicate items on desktop and mobile", async () => {
  for (const width of [1280, 390]) {
    const page = await fixture(width, "comments", { quickEntry: "true" });
    try {
      await page.getByRole("button", { name: "orders.comments.purposes.PAYMENT", exact: true }).click();
      await page.locator("#quick-comment-note-0").fill("Ring the bell");
      await page.getByRole("button", { name: "orders.comments.purposes.PAYMENT", exact: true }).click();
      assert.equal(await page.locator("#quick-comment-note-0").inputValue(), "Ring the bell");
      await page.locator("#quick-comment-note-0").press("Enter");
      await page.getByRole("button", { name: "orders.comments.purposes.PICKUP", exact: true }).click();
      await page.getByRole("button", { name: "orders.comments.items.box", exact: true }).click();
      assert.equal(await page.locator("#quick-comment-note-1").count(), 0);
      await page.locator("#quick-comment-quantity-1").fill("3");
      await page.locator("#quick-comment-quantity-1").press("Enter");
      await page.getByRole("button", { name: "orders.comments.purposes.PICKUP", exact: true }).click();
      assert.equal(await page.getByRole("button", { name: "orders.comments.items.box", exact: true }).isDisabled(), true);
      await page.getByRole("button", { name: "orders.comments.items.barrel", exact: true }).click();
      const comments = JSON.parse(await page.locator("#comments-value").textContent());
      assert.equal(comments.length, 3);
      assert.equal(comments[0].description, "Ring the bell");
      assert.equal(comments[1].quantity, "3");
      assert.equal(comments[2].itemType, "barrel");
    } finally { await page.close(); }
  }
});


test("shared workflow stepper shows three appointment steps and preserves invoice navigation", async () => {
  const page = await fixture(1280, "stepper");
  try {
    const appointment = page.getByRole("navigation", { name: "Appointment steps" });
    assert.equal(await appointment.locator("li").count(), 3);
    assert.match(await appointment.locator('[aria-current="step"]').textContent(), /3Date and purpose/);
    assert.equal(await appointment.locator("li svg").count(), 2);
    await appointment.getByRole("button", { name: "Go to Receivers" }).click();
    assert.match(await appointment.locator('[aria-current="step"]').textContent(), /2Receivers/);
    assert.equal(await appointment.getByRole("button").count(), 1);
    const invoice = page.getByRole("navigation", { name: "invoices.wizard.navAriaLabel" });
    assert.equal(await invoice.locator("li").count(), 4);
    assert.match(await invoice.locator('[aria-current="step"]').textContent(), /^3/);
    await invoice.getByRole("button").first().click();
    assert.match(await invoice.locator('[aria-current="step"]').textContent(), /^1/);
  } finally { await page.close(); }
});


test("appointment step buttons allow valid forward jumps and disable invalid destinations", async () => {
  const page = await fixture(1280, "stepper", { traverse: "true" });
  try {
    const nav = page.getByRole("navigation", { name: "Appointment steps" });
    const purpose = nav.getByRole("button", { name: "Go to Date and purpose" });
    assert.equal(await purpose.isDisabled(), true);
    await nav.getByRole("button", { name: "Go to Receivers" }).click();
    await page.getByRole("button", { name: "Toggle prerequisites" }).click();
    await purpose.click();
    assert.match(await nav.locator('[aria-current="step"]').textContent(), /3Date and purpose/);
    await nav.getByRole("button", { name: "Go to Sender" }).click();
    assert.equal(await purpose.isEnabled(), true);
    await page.getByRole("button", { name: "Toggle prerequisites" }).click();
    assert.equal(await purpose.isDisabled(), true);
  } finally { await page.close(); }
});


test("autofocused pickup reference skips Enter until typing or arrow navigation", async () => {
  for (const interaction of ["none", "ArrowDown", "ArrowUp", "typing", "click"]) {
    const page = await fixture(1280, "pickup-reference");
    try {
      await page.waitForFunction(() => document.activeElement?.id === "branch");
      await page.getByRole("option", { name: "Pickup one", exact: true }).waitFor();
      if (interaction === "typing") await page.locator("#branch").fill("Pickup two");
      else if (interaction === "click") await page.getByRole("option", { name: "Pickup one", exact: true }).click();
      else if (interaction !== "none") await page.keyboard.press(interaction);
      if (interaction !== "click") await page.keyboard.press("Enter");
      if (interaction === "none") {
        await page.waitForFunction(() => document.activeElement?.id === "sender");
        assert.equal(await page.locator("#value").textContent(), "");
        assert.equal(await page.locator("#changes").textContent(), "0");
      } else {
        assert.equal(await page.locator("#changes").textContent(), "1");
        assert.match(await page.locator("#value").textContent(), /^pickup-/);
        if (interaction === "typing") assert.equal(await page.locator("#value").textContent(), "pickup-2");
      }
    } finally { await page.close(); }
  }
});

const typeCategory = (page, key) => page.getByRole("button", { name: `accounting.dailyIncome.wizard.typeSelector.groups.${key}`, exact: true });

test("transaction categories drill into leaves and open workflows", async () => {
  const page = await fixture(1280, "wizard", { styled: true });
  try {
    assert.equal(await page.getByRole("button", { name: /^accounting\.dailyIncome\.wizard\.typeSelector\.groups\.(income|expenses|transactions|loans|invoiceSurcharge|invoiceDiscount)$/ }).count(), 6, "root tiles");
    assert.equal(await page.getByRole("button", { name: /^accounting\.dailyIncome\.wizard\.typeSelector\.groups\.(invoiceSurcharge|invoiceDiscount)$/ }).count(), 2, "flat invoice adjustment tiles");
    await typeCategory(page, "income").click();
    assert.equal(await page.getByRole("button", { name: /^accounting\.dailyIncome\.wizard\.typeSelector\.groups\.(invoicePayment|otherIncome)$/ }).count(), 2, "income leaves");
    await typeCategory(page, "invoicePayment").click();
    await continueWizard(page);
    await page.locator("#journal-invoice").waitFor();
    await previousWizard(page);
    await previousWizard(page);
    await previousCategory(page);
    await typeCategory(page, "loans").click();
    await typeCategory(page, "loanIssue").click();
    assert.equal(await page.locator("#loan-entry").textContent(), "issue");
    await previousWizard(page);
    await typeCategory(page, "loanPayment").click();
    assert.equal(await page.locator("#loan-entry").textContent(), "payment");
    await previousWizard(page);
    await previousCategory(page);
    await typeCategory(page, "transactions").click();
    await typeCategory(page, "inventoryPayment").click();
    assert.equal(await page.locator("#inventory-panel").textContent(), "inline");
    await page.getByRole("button", { name: "Start inventory save", exact: true }).click();
    await previousWizard(page);
    assert.equal(await page.locator("#inventory-panel").textContent(), "inline");
    assert.equal(await page.locator("#submitted").textContent(), "0");
  } finally { await page.close(); }
  const denied = await fixture(1280, "wizard", { inventoryAccess: "false", loanAccess: "false" });
  try {
    await typeCategory(denied, "transactions").click();
    assert.equal(await typeCategory(denied, "inventoryPayment").isDisabled(), true);
    await previousCategory(denied);
    assert.equal(await typeCategory(denied, "loans").isDisabled(), true);
  } finally { await denied.close(); }
});

for (const width of [1280, 390]) {
  test(`select triggers identify their rendered listboxes at ${width}px`, async () => {
    const page = await fixture(width);
    try {
      for (const id of ["branch", "plain"]) {
        await page.locator(`#${id}`).click();
        await page.getByRole("listbox").waitFor();
        assert.equal(await page.locator(`#${id}`).evaluate((trigger) => {
          const list = document.getElementById(trigger.getAttribute("aria-controls"));
          return list?.getAttribute("role");
        }), "listbox");
        await page.keyboard.press("Escape");
      }
    } finally { await page.close(); }
  });
}

test("payment-method refetch preserves the open transaction and typed draft", async () => {
  const page = await fixture(1280, "wizard");
  try {
    await chooseInvoiceTransactionType(page, "INITIAL-PAYMENT");
    await previousWizard(page);
    await chooseWizardEmployee(page, "invoice-responsibility");
    await continueWizard(page);
    await page.locator("#journal-invoice-cost").fill("123.45");
    await page.getByRole("button", {name: "Refresh payment methods", exact: true}).click();
    assert.match(await page.locator("#journal-invoice-cost").inputValue(), /123\.45/);
    await previousWizard(page);
    await expectWizardEmployee(page, "invoice-responsibility");
    assert.equal(await page.locator("#submitted").textContent(), "0");
  } finally { await page.close(); }
});


test("number mode switch focuses manual input, preserves typed input, and clears it on system mode", async () => {
  const page = await fixture(1280, "number-mode");
  try {
    const mode = page.locator("#test-number-mode");
    assert.equal(await mode.getAttribute("aria-checked"), "true");
    await mode.press("Space");
    await page.waitForFunction(() => document.activeElement.id === "test-number");
    await page.locator("#test-number").fill("MANUAL-123");
    assert.equal(await page.locator("#number-value").textContent(), "MANUAL-123");
    await mode.click();
    assert.equal(await mode.getAttribute("aria-checked"), "true");
    assert.equal(await page.locator("#test-number").count(), 0);
    assert.equal(await page.locator("#number-value").textContent(), "");
    await mode.focus();
    await mode.press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement.id), "after-number");
    assert.equal(await mode.getAttribute("aria-checked"), "true");
  } finally { await page.close(); }
});

test("locked number mode stays focusable and cannot be changed by mouse or keyboard", async () => {
  for (const settings of [{ manualAllowed: "false" }, { generatedNumber: "INV-123" }]) {
    const page = await fixture(1280, "number-mode", settings);
    try {
      const mode = page.locator("#test-number-mode");
      assert.equal(await mode.getAttribute("aria-readonly"), "true");
      await mode.click();
      await mode.press("Space");
      assert.equal(await mode.getAttribute("aria-checked"), "true");
      assert.equal(await page.locator("#test-number").count(), 0);
      await mode.press("Enter");
      assert.equal(await page.evaluate(() => document.activeElement.id), "after-number");
    } finally { await page.close(); }
  }
});

for (const kind of ["DISCOUNT", "SURCHARGE"]) {
  for (const width of [1280, 390]) {
    test(`invoice adjustment cards preserve ${kind} controls at ${width}px`, async () => {
      const page = await fixture(width, "wizard", { styled: true });
      try {
        await chooseInvoiceTransactionType(page, kind);
        await chooseFixtureInvoice(page);
        const section = page.locator("[data-form-section]").filter({ has: page.locator("#journal-invoice") });
        assert.equal(await section.locator("#journal-invoice-sender").textContent(), "Ana Sender");
        assert.equal(await section.locator("#journal-invoice-receiver").textContent(), "Luis Receiver");
        assert.match(await section.locator("#journal-invoice-total").textContent(), /200\.00/);
        assert.match(await section.locator("#journal-invoice-balance").textContent(), /130\.00/);
        assert.equal(await page.locator("#journal-description").isEditable(), true);
        const senderBox = await page.locator("#journal-invoice-sender").locator("..").boundingBox();
        const receiverBox = await page.locator("#journal-invoice-receiver").locator("..").boundingBox();
        const balanceBox = await page.locator("#journal-invoice-balance").boundingBox();
        const amountBox = await page.locator("#journal-amount").boundingBox();
        assert.ok(Math.abs(senderBox.y - receiverBox.y) < 1);
        assert.ok(receiverBox.x > senderBox.x);
        assert.ok(amountBox.y > Math.max(senderBox.y + senderBox.height, receiverBox.y + receiverBox.height));
        assert.ok(balanceBox.y >= amountBox.y + amountBox.height);
        const presets = section.getByRole("group", { name: `accounting.dailyIncome.form.adjustmentPresets.label.${kind}`, exact: true });
        const customPercent = presets.getByRole("button", { name: "accounting.dailyIncome.form.adjustmentPresets.customPercent", exact: true });
        await customPercent.click();
        const percentId = await customPercent.getAttribute("aria-controls");
        const percentInput = page.locator(`[id="${percentId}"]`);
        const percentLabel = page.locator(`label[for="${percentId}"]`);
        await percentInput.fill("10");
        assert.equal(await page.locator("#journal-amount").inputValue(), "20");
        const percentInputBox = await percentInput.boundingBox();
        const percentLabelBox = await percentLabel.boundingBox();
        assert.ok(percentInputBox.y >= percentLabelBox.y + percentLabelBox.height);
        await presets.getByRole("button").first().click();
        assert.equal(await page.locator("#journal-amount").inputValue(), kind === "DISCOUNT" ? "10" : "6");
        if (kind === "DISCOUNT") assert.equal(await presets.getByRole("button").nth(5).isDisabled(), true);
        await presets.getByRole("button", { name: "accounting.dailyIncome.form.adjustmentPresets.customAmount", exact: true }).click();
        assert.equal(await page.evaluate(() => document.activeElement.id), "journal-amount");
        await page.locator("#journal-amount").fill("140");
        assert.equal(await page.locator("#journal-amount").getAttribute("aria-invalid"), String(kind === "DISCOUNT"));
        if (kind === "DISCOUNT") {
          assert.match(await page.locator("#journal-adjustment-amount-feedback").textContent(), /discountExceedsBalance/);
        } else {
          assert.equal(await page.locator("#journal-adjustment-amount-feedback").count(), 0);
        }
        await page.locator("#journal-amount").fill("20");
        assert.equal(await page.locator("#journal-amount").getAttribute("aria-invalid"), "false");
        assert.match(await page.locator("#journal-invoice-new-balance").textContent(), kind === "DISCOUNT" ? /110\.00/ : /150\.00/);
        const newBalanceBox = await page.locator("#journal-invoice-new-balance").boundingBox();
        const updatedBalanceBox = await page.locator("#journal-invoice-balance").boundingBox();
        assert.ok(newBalanceBox.x >= updatedBalanceBox.x + updatedBalanceBox.width);
        assert.ok(Math.abs((newBalanceBox.y + newBalanceBox.height / 2) - (updatedBalanceBox.y + updatedBalanceBox.height / 2)) < 1);
        await page.locator("#journal-amount").press("Tab");
        assert.equal(await page.evaluate(() => document.activeElement.id), "journal-description");
        assert.equal(await page.locator("#journal-amount").count(), 1);
        assert.equal(await page.locator("#journal-description").count(), 1);
      } finally { await page.close(); }
    });
  }
}

for (const width of [1280, 390]) {
  test(`new invoice shares compact amount layout at ${width}px`, async () => {
    const page = await fixture(width, "wizard", { styled: true });
    try {
      await chooseInvoiceTransactionType(page, "INITIAL-PAYMENT");
      const section = page.locator("[data-form-section]").filter({ has: page.locator("#journal-invoice-cost") });
      assert.equal(await section.locator("#journal-invoice-number-mode").count(), 1);
      await page.locator("#journal-invoice-cost").fill("200");
      if (width >= 768) {
        await page.locator("#journal-invoice-cost").press("Enter");
        assert.equal(await page.evaluate(() => document.activeElement.id), "journal-invoice-discount");
      }
      await page.locator("#journal-invoice-discount").fill("20");
      if (width >= 768) {
        await page.locator("#journal-invoice-discount").press("Enter");
        assert.equal(await page.evaluate(() => document.activeElement.id), "journal-amount");
      }
      await page.locator("#journal-amount").fill("150");
      assert.match(await page.locator("#journal-invoice-balance").inputValue(), /30\.00/);
      const boxes = await Promise.all(["journal-invoice-cost", "journal-invoice-discount", "journal-invoice-balance", "journal-amount"].map(id => page.locator(`#${id}`).boundingBox()));
      assert.ok(Math.abs(boxes[0].y - boxes[1].y) < 1);
      assert.ok(Math.abs(boxes[0].y - boxes[3].y) < 1);
      assert.ok(boxes[0].x < boxes[1].x && boxes[1].x < boxes[3].x);
      assert.ok(boxes[2].y > boxes[3].y + boxes[3].height);
      assert.equal(await page.locator("#journal-invoice-balance").getAttribute("readonly"), "");
      await page.locator("#journal-amount").fill("181");
      await page.waitForFunction(() => document.getElementById("journal-amount").getAttribute("aria-invalid") === "true");
      await page.locator("#journal-amount").fill("0");
      await page.waitForFunction(() => document.getElementById("journal-amount").getAttribute("aria-invalid") === "false");
      assert.match(await page.locator("#journal-invoice-balance").inputValue(), /180\.00/);
      await page.locator("#journal-amount").fill("20");
      await continueWizard(page);
      await chooseBankMethod(page, "ZELLE");
      assert.equal(await page.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "false");
      assert.equal(await page.getByText("accounting.dailyIncome.form.fields.bankPaymentAutoClearHint", { exact: true }).isVisible(), true);
      await page.locator("#journal-auto-clear-yes").click();
      assert.equal(await page.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "true");
      await chooseBankMethod(page, "CHECK");
      assert.equal(await page.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "false");
      await chooseAccount(page, "journal-bank-account", "Settlement");
      await page.locator("#journal-check-number").fill("000123");
      await continueWizard(page);
      const partiesSection = page.locator("[data-form-section]").filter({ has: page.locator("#journal-sender-mode") });
      for (const side of ["sender", "receiver"]) {
        assert.equal(await partiesSection.locator(`#journal-${side}-mode`).count(), 1);
        assert.equal(await page.locator(`#journal-${side}-mode-skip`).getAttribute("aria-checked"), "true");
        assert.equal(await page.locator(`#journal-${side}`).count(), 0);
      }
      const senderModeBox = await page.locator("#journal-sender-mode").boundingBox();
      const receiverModeBox = await page.locator("#journal-receiver-mode").boundingBox();
      assert.ok(receiverModeBox.y >= senderModeBox.y + senderModeBox.height);
      assert.ok(Math.abs(senderModeBox.x - receiverModeBox.x) < 1);
      await page.locator("#journal-sender-mode-include").click();
      const sender = page.getByRole("radio", { name: /Test sender/ });
      if (await sender.isVisible()) {
        await sender.click();
      } else {
        await page.locator("#journal-sender").click();
        await page.getByRole("option", { name: /Test sender/ }).click();
      }
      await page.locator("#journal-sender-mode-skip").click();
      assert.equal(await page.locator("#journal-sender").count(), 0);
      await page.locator("#journal-sender-mode-include").click();
      assert.doesNotMatch(await page.locator("#journal-sender").evaluate(el => el instanceof HTMLInputElement ? el.value : el.textContent), /Test sender/);
      await page.locator("#journal-sender-mode-skip").click();
      await page.locator("#journal-receiver-mode-include").click();
      assert.equal(await partiesSection.locator("#journal-receiver").isVisible(), true);
      await page.locator("#journal-receiver-mode-skip").click();
      assert.equal(await page.locator("#journal-receiver").count(), 0);
      assert.equal(await page.locator("#submitted").textContent(), "0");
    } finally { await page.close(); }
  });
}

for (const width of [1280, 390]) {
  test(`invoice payment previews previous and new balances at ${width}px`, async () => {
    const page = await fixture(width, "wizard", { styled: true });
    try {
      await chooseInvoiceTransactionType(page, "PAYMENT");
      await chooseFixtureInvoice(page);
      await page.locator("#journal-amount").fill("20");
      assert.match(await page.locator("#journal-invoice-balance").textContent(), /130\.00/);
      assert.match(await page.locator("#journal-invoice-new-balance").textContent(), /110\.00/);
      const beforeBox = await page.locator("#journal-invoice-balance").boundingBox();
      const amountBox = await page.locator("#journal-amount").boundingBox();
      const afterBox = await page.locator("#journal-invoice-new-balance").boundingBox();
      assert.ok(beforeBox.y >= amountBox.y + amountBox.height);
      assert.ok(beforeBox.x + beforeBox.width <= afterBox.x);
      assert.ok(Math.abs((beforeBox.y + beforeBox.height / 2) - (afterBox.y + afterBox.height / 2)) < 1);
      const fullBalance = page.getByRole("button", { name: "accounting.dailyIncome.wizard.quickFlow.fullBalance", exact: true });
      assert.equal(await fullBalance.getAttribute("aria-pressed"), "false");
      await fullBalance.click();
      assert.equal(await page.locator("#journal-amount").inputValue(), "130");
      assert.equal(await fullBalance.getAttribute("aria-pressed"), "true");
      await page.locator("#journal-amount").fill("20");
      await continueWizard(page);
      await chooseBankMethod(page, "ZELLE");
      await previousWizard(page);
      assert.equal(await page.getByText("accounting.dailyIncome.form.hints.balanceAfterClearance", { exact: true }).isVisible(), true);
      await continueWizard(page);
      assert.equal(await page.getByText("accounting.dailyIncome.form.fields.bankPaymentAutoClearHint", { exact: true }).isVisible(), true);
      const autoClear = page.locator("#journal-auto-clear");
      assert.equal(await autoClear.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "false");
      await autoClear.locator("#journal-auto-clear-yes").click();
      assert.equal(await autoClear.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "true");
      await chooseAccount(page, "journal-bank-account", "Settlement");
      assert.equal(await autoClear.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "false");
      await chooseAccount(page, "journal-bank-account", "Reserve");
      await autoClear.locator("#journal-auto-clear-yes").click();
      assert.equal(await autoClear.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "true");
      await chooseBankMethod(page, "CHECK");
      assert.equal(await autoClear.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "false");
      await previousWizard(page);
      assert.match(await page.locator("#journal-invoice-new-balance").textContent(), /110\.00/);
      await page.locator("#journal-amount").fill("0");
      assert.match(await page.locator("#journal-invoice-new-balance").textContent(), /130\.00/);
      await page.locator("#journal-amount").fill("20");
      await continueWizard(page);
      await page.evaluate(() => { window.denyClearance = true; });
      await chooseBankMethod(page, "ZELLE");
      assert.equal(await autoClear.count(), 0);
      assert.equal(await page.getByText("accounting.dailyIncome.form.fields.bankPaymentClearanceHint", { exact: true }).isVisible(), true);
      assert.equal(await page.locator("#submitted").textContent(), "0");
    } finally { await page.close(); }
  });
}

for (const transactionType of ["SALES", "EXPENSE"]) {
  for (const width of [1280, 390]) {
    test(`bank ${transactionType} offers clearance rather than reconciliation at ${width}px`, async () => {
      const page = await fixture(width, "wizard", { styled: true }, transactionType === "EXPENSE");
      try {
        if (transactionType === "SALES") {
          await page.getByRole("button", { name: "accounting.dailyIncome.wizard.typeSelector.groups.income", exact: true }).click();
          await page.getByRole("button", { name: "accounting.dailyIncome.wizard.typeSelector.groups.otherIncome", exact: true }).click();
        } else {
          await page.getByRole("button", { name: "accounting.dailyIncome.wizard.typeSelector.groups.expenses", exact: true }).click();
        }
        await page.locator("#journal-employee-source-creator").click();
        await continueWizard(page);
        await chooseAccount(page, "journal-account", transactionType === "EXPENSE" ? "Expenses" : "Sales");
        await page.locator("#journal-amount").fill("20");
        await continueWizard(page);
        await chooseBankMethod(page, "ZELLE");
        const autoClear = page.locator("#journal-auto-clear");
        assert.equal(await autoClear.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "false");
        assert.equal(await page.getByText("accounting.dailyIncome.form.fields.autoClearTransaction", { exact: true }).isVisible(), true);
        assert.equal(await page.getByText("accounting.dailyIncome.form.fields.bankTransactionAutoClearHint", { exact: true }).isVisible(), true);
        const accountId = transactionType === "EXPENSE" ? "journal-source" : "journal-bank-account";
        await chooseAccount(page, accountId, "Settlement");
        await autoClear.locator("#journal-auto-clear-yes").click();
        assert.equal(await autoClear.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "true");
        await chooseAccount(page, accountId, "Reserve");
        assert.equal(await autoClear.locator("#journal-auto-clear-yes").getAttribute("aria-checked"), "false");
        await page.evaluate(() => { window.denyClearance = true; });
        await chooseBankMethod(page, "CHECK");
        assert.equal(await autoClear.count(), 0);
        assert.equal(await page.getByText("accounting.dailyIncome.form.fields.bankTransactionClearanceHint", { exact: true }).isVisible(), true);
        await page.locator("#journal-payment-channel-cash").click();
        assert.equal(await autoClear.isVisible(), true);
        assert.equal(await page.getByText("accounting.dailyIncome.form.fields.autoClear", { exact: true }).isVisible(), true);
        assert.equal(await page.locator("#submitted").textContent(), "0");
      } finally { await page.close(); }
    });
  }
}
