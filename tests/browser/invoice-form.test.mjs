import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { before, after, test } from "node:test";
import { chromium, webkit } from "@playwright/test";
import webpackPackage from "next/dist/compiled/webpack/webpack.js";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

let browser;
let directory;
let script;
let css;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "emsys-invoice-form-test-"));
  const hooks = path.resolve("tests/browser/fixtures/invoice-form-hooks.ts");
  const appointmentHooks = path.resolve("tests/browser/fixtures/appointment-hooks.ts");
  const compiler = webpackPackage.webpack({
    mode: "development", devtool: false,
    plugins: [new webpackPackage.webpack.DefinePlugin({ "process.env": JSON.stringify({ NODE_ENV: "development" }) })],
    entry: path.resolve("tests/browser/fixtures/invoice-form.tsx"),
    output: { path: directory, filename: "fixture.js" },
    resolve: { extensions: [".tsx", ".ts", ".js"], alias: {
      "@/lib/company/hooks/use-current-company$": appointmentHooks,
      "@/lib/layout/hooks/use-workspace-tabs$": appointmentHooks,
      "@/lib/customers/hooks/use-apply-customer-on-tab-return$": appointmentHooks,
      "@/lib/accounting/daily-income/use-responsibility-access$": hooks,
      "@/lib/orders/hooks/use-orders$": hooks,
      "@/lib/employees/hooks/use-employees$": hooks,
      "@/lib/containers/hooks/use-containers$": hooks,
      "@/lib/items/hooks/use-items$": hooks,
      "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes$": hooks,
      "@/lib/inventory/hooks/use-inventory$": path.resolve("tests/browser/fixtures/inventory-hooks.ts"),
      "@/lib/store/hooks$": path.resolve("tests/browser/fixtures/documents-auth.ts"),
      "@/lib/auth/hooks/use-auth$": path.resolve("tests/browser/fixtures/documents-auth.ts"),
      "@/lib/users/hooks/use-users$": path.resolve("tests/browser/fixtures/closeout-hooks.ts"),
      "@/lib/i18n$": path.resolve("tests/browser/fixtures/i18n.ts"),
      "@/lib/branches/hooks/use-branches$": hooks,
      "@/components/app-shell/feedback-provider$": path.resolve("tests/browser/fixtures/feedback.tsx"),
      "@/lib/customers/hooks/use-customers$": path.resolve("tests/browser/fixtures/invoice-form-customers.ts"),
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
  script = await readFile(path.join(directory, "fixture.js"), "utf8");
  const cssPath = path.resolve("src/app/globals.css");
  css = (await postcss([tailwind()]).process(await readFile(cssPath, "utf8"), { from: cssPath })).css;
  browser = await (process.env.PLAYWRIGHT_BROWSER === "webkit" ? webkit : chromium).launch();
});
after(async () => {
  await browser?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function fixture({ manualNumber = true, step = 1, assigned = false, fullWizard = false, mobilePage = false, width = 1280 } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.on("pageerror", (error) => console.error(error));
  page.setDefaultTimeout(5000);
  await page.setContent('<div id="root"></div>');
  await page.evaluate(({ step, assigned, fullWizard, mobilePage }) => {
    Object.assign(document.documentElement.dataset, {
      step: String(step),
      assigned: String(assigned),
      fullWizard: String(fullWizard),
      mobilePage: String(mobilePage),
    });
  }, { step, assigned, fullWizard, mobilePage });
  if (!manualNumber) await page.evaluate(() => { window.readOnly = true; });
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: script });
  await page.locator(step === 3 ? '[id$="-description"]' : step === 2 ? (assigned ? "#receiverId, #pickupReceiverId" : "#pickupId") : "#invoiceNumber-mode").first().waitFor();
  return page;
}

test("phone wizard keeps one cancel action and preserves the invoice number when going back", async () => {
  const page = await fixture({ fullWizard: true, width: 320 });
  try {
    const progress = page.getByRole("progressbar", { name: "invoices.wizard.navAriaLabel" });
    await progress.waitFor();
    assert.equal(await progress.getAttribute("aria-valuenow"), "1");
    assert.equal(await page.getByRole("button", { name: "common.actions.cancel" }).count(), 1);
    const next = page.getByRole("button", { name: "common.actions.next" });
    const nextBox = await next.boundingBox();
    const cancelBox = await page.getByRole("button", { name: "common.actions.cancel" }).boundingBox();
    assert.ok(nextBox.width > cancelBox.width);
    assert.ok(nextBox.height >= 48 && nextBox.x + nextBox.width <= 320);
    await page.getByRole("radio", { name: "invoices.form.autoNumber.modeCustom" }).click();
    await next.click();
    await page.getByText("invoices.wizard.validation.invoiceNumberRequired", { exact: true }).waitFor();
    await page.locator("#invoiceNumber").fill("INV-MOBILE-42");
    await next.click();
    await page.getByRole("heading", { name: "invoices.wizard.steps.parties" }).waitFor();
    assert.equal(await progress.getAttribute("aria-valuenow"), "2");
    await page.getByRole("button", { name: "invoices.wizard.actions.back" }).click();
    assert.equal(await page.locator("#invoiceNumber").inputValue(), "INV-MOBILE-42");
  } finally {
    await page.close();
  }
});

test("summary is a sidebar on wide layouts and a single disclosure on phones", async () => {
  const page = await fixture({ fullWizard: true, step: 3 });
  try {
    const summary = page.getByRole("button", { name: /invoices\.wizard\.summary\.title/ });
    assert.equal(await page.getByRole("complementary").getByRole("button", { name: /invoices\.wizard\.summary\.title/ }).count(), 1);
    assert.equal(await summary.getAttribute("aria-expanded"), "true");
    await page.locator("#root").evaluate((root) => { root.style.maxWidth = "720px"; });
    assert.equal(await page.getByRole("complementary").count(), 0);
    assert.equal(await summary.getAttribute("aria-expanded"), "false");
    await page.setViewportSize({ width: 375, height: 667 });
    await page.getByRole("progressbar").waitFor();
    assert.equal(await summary.getAttribute("aria-expanded"), "false");
    await summary.click();
    assert.equal(await summary.getAttribute("aria-expanded"), "true");
    await page.getByText("invoices.wizard.summary.subtotal", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "common.actions.next" }).isVisible(), true);
    await summary.press("Enter");
    assert.equal(await summary.getAttribute("aria-expanded"), "false");
    assert.equal(await summary.evaluate((button) => button === document.activeElement), true);
  } finally {
    await page.close();
  }
});

async function choosePickup(page, label) {
  await page.locator("#pickupId").click();
  await page.getByRole("option", { name: new RegExp(label) }).click();
}

test("a pickup with one receiver fills that receiver without asking", async () => {
  const page = await fixture({ step: 2 });
  try {
    await choosePickup(page, "#101");
    await page.waitForFunction(() => document.getElementById("selected-receiver")?.textContent === "receiver-maria");
    assert.equal(await page.locator("#pickupReceiverId").count(), 0);
    assert.equal(await page.locator('[role="combobox"][id="receiverId"]').count(), 1);
  } finally { await page.close(); }
});

test("a pickup with several receivers suggests them in the single receiver picker", async () => {
  const page = await fixture({ step: 2 });
  try {
    await choosePickup(page, "#102");
    await focusedId(page, "receiverId");
    assert.equal(await page.locator("#selected-receiver").textContent(), "");
    assert.equal(await page.locator("#pickupReceiverId").count(), 0);
    await page.getByText("invoices.form.placeholders.pickupReceiverSuggestions").waitFor();
    const suggestions = await page.getByRole("option").allTextContents();
    assert.equal(suggestions.length, 2);
    assert.match(suggestions[0], /Maria Receiver/);
    assert.match(suggestions[1], /Jose Receiver/);
    await page.getByRole("option", { name: /Jose Receiver/ }).getByText("Jose Receiver", { exact: true }).click();
    await page.waitForFunction(() => document.getElementById("selected-receiver")?.textContent === "receiver-jose");
    assert.equal(await page.locator("#receiverId").inputValue(), "Jose Receiver");

    await choosePickup(page, "#101");
    await page.waitForFunction(() => document.getElementById("selected-receiver")?.textContent === "receiver-maria");
  } finally { await page.close(); }
});

test("the receiver picker offers pickup receivers, a search of all receivers and adding a new one", async () => {
  const page = await fixture({ step: 2 });
  try {
    await choosePickup(page, "#102");
    await focusedId(page, "receiverId");
    await page.getByText("customers.addresses.searchAllHint").waitFor();

    await page.keyboard.type("Rec");
    await page.getByText("invoices.form.placeholders.pickupReceiverSuggestions").waitFor({ state: "detached" });

    await page.getByRole("button", { name: "invoices.form.partyActions.addReceiver" }).last().click();
    const opened = await page.evaluate(() => window.openedFormTabs ?? []);
    assert.equal(opened.length, 1);
    assert.equal(opened[0].mode, "add");
    assert.equal(opened[0].feature, "customers");
  } finally { await page.close(); }
});

test("assigned invoice receiver selection supports saved receivers and directory search", async () => {
  const page = await fixture({ step: 2, assigned: true });
  try {
    await page.locator("#receiverId").click();
    await page.getByRole("option", { name: /Jose Receiver/ }).getByText("Jose Receiver", { exact: true }).click();
    assert.equal(await page.locator("#receiverId").inputValue(), "Jose Receiver");
    await page.locator("#receiverId").fill("Elena");
    await page.getByRole("option", { name: /Elena Receiver/ }).getByText("Elena Receiver", { exact: true }).click();
    await page.waitForFunction(() => document.getElementById("selected-receiver")?.textContent === "receiver-elena");
    assert.match(await page.locator("#pickupId").inputValue(), /^#102\b/);
    assert.equal(await page.locator("#senderId").isEnabled(), true);
  } finally { await page.close(); }
});

test("assigned invoice receiver choices stay on the appointment without directory access", async () => {
  const page = await fixture({ step: 2, assigned: true, manualNumber: false });
  try {
    await page.locator("#pickupReceiverId").click();
    await page.getByRole("option", { name: /Jose Receiver/ }).click();
    await page.waitForFunction(() => document.getElementById("selected-receiver")?.textContent === "receiver-jose");
    assert.equal(await page.locator("#receiverId").count(), 0);
    assert.equal(await page.getByRole("button", { name: "invoices.form.partyActions.addReceiver" }).count(), 0);
  } finally { await page.close(); }
});

const focusedId = (page, id) => page.waitForFunction((id) => document.activeElement?.id === id, id);

test("selecting a daily route supplies its pickup supervisor", async () => {
  const page = await fixture();
  try {
    await page.getByRole("radio", { name: "invoices.form.fields.pickupSourceRoute" }).click();
    await focusedId(page, "routeId");
    await page.getByRole("option", { name: /North route/ }).click();
    await page.locator("#pickupEmployeeId").waitFor({ state: "detached" });
    assert.match(await page.locator("body").innerText(), /Ana Warehouse/);
    await page.locator("#routeId").locator("..").getByRole("button", { name: /clearSelection/ }).click();
    await page.getByText("invoices.form.fields.responsibleSupervisor", { exact: true }).waitFor({ state: "detached" });
    await page.getByRole("radio", { name: "invoices.form.fields.pickupSourceSupervisor" }).click();
    await focusedId(page, "pickupEmployeeId");
  } finally { await page.close(); }
});

test("without manual number permission the locked invoice number mode still receives focus", async () => {
  const page = await fixture({ manualNumber: false });
  try {
    assert.equal(await page.locator("#invoiceNumber-mode-system").isDisabled(), false);
    assert.equal(await page.locator("#invoiceNumber-mode-custom").isDisabled(), true);
    assert.equal(await page.locator("#invoiceNumber-mode-system").getAttribute("aria-checked"), "true");
    assert.equal(await page.locator("#invoiceNumber").count(), 0);

    await page.locator("#invoiceNumber-mode-system").focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.locator("#invoiceNumber-mode-system").getAttribute("aria-checked"), "true");
    assert.equal(await page.locator("#invoiceNumber").count(), 0);
  } finally { await page.close(); }
});

test("choosing Enter your own invoice number shows the number input below the segments", async () => {
  const page = await fixture();
  try {
    assert.equal(await page.locator("#invoiceNumber-mode-system").getAttribute("aria-checked"), "true");
    await page.locator("#invoiceNumber-mode-custom").click();
    assert.equal(await page.locator("#invoiceNumber-mode-custom").getAttribute("aria-checked"), "true");
    assert.equal(await page.locator("#invoiceNumber").count(), 1);
    const segments = await page.locator("#invoiceNumber-mode").boundingBox();
    const input = await page.locator("#invoiceNumber").boundingBox();
    assert.ok(input.y >= segments.y + segments.height, "input sits below the segments");

    await page.locator("#invoiceNumber-mode-system").click();
    await page.locator("#invoiceNumber").waitFor({ state: "detached" });
    assert.equal(await page.locator("#invoiceNumber-mode-system").getAttribute("aria-checked"), "true");

    await page.locator("#invoiceNumber-mode-system").press("ArrowRight");
    await focusedId(page, "invoiceNumber");
  } finally { await page.close(); }
});

test("appointment routes open newest route date first even when an older route was created later", async () => {
  const page = await fixture();
  try {
    await page.getByRole("radio", { name: "invoices.form.fields.pickupSourceRoute" }).click();
    await focusedId(page, "routeId");
    await page.getByRole("option", { name: /North route/ }).waitFor();
    const labels = (await page.getByRole("option").allTextContents()).filter((label) => /route/i.test(label));
    assert.match(labels[0], /North route/);
    assert.match(labels[1], /South route/);

    await page.getByRole("option", { name: /North route/ }).click();
    await focusedId(page, "wizard-next");
    assert.match(await page.locator("#routeId").inputValue(), /North route/);
  } finally { await page.close(); }
});

test("line item suggestions open newest-created first and Enter picks the first item", async () => {
  const page = await fixture({ step: 3 });
  try {
    const description = page.locator('[id$="-description"]').first();
    await description.focus();
    await page.getByRole("option").first().waitFor();
    const labels = await page.getByRole("option").allTextContents();
    assert.match(labels[0], /Flat screen TV/);
    assert.match(labels[1], /Small box/);

    await page.keyboard.press("Enter");
    assert.equal(await description.inputValue(), "Flat screen TV");
    await page.waitForFunction(() => document.activeElement?.id.endsWith("-quantity"));
  } finally { await page.close(); }
});

test("typed line item text is kept on Enter instead of picking a suggestion", async () => {
  const page = await fixture({ step: 3 });
  try {
    const description = page.locator('[id$="-description"]').first();
    await description.focus();
    await page.keyboard.type("Box");
    await page.keyboard.press("Enter");
    assert.equal(await description.inputValue(), "Box");
  } finally { await page.close(); }
});

test("Enter on a line item total adds the item and starts a new line instead of moving to Next", async () => {
  const page = await fixture({ step: 3 });
  try {
    const firstDescription = page.locator('[id$="-description"]').first();
    const firstId = (await firstDescription.getAttribute("id")).replace(/-description$/, "");
    await firstDescription.fill("Box");
    await page.locator(`[id="${firstId}-quantity"]`).fill("2");
    await page.locator(`[id="${firstId}-unitPrice"]`).fill("5");
    await page.locator(`[id="${firstId}-total"]`).press("Enter");

    await page.locator("table tbody tr", { hasText: "Box" }).waitFor({ state: "attached" });
    await page.waitForFunction((firstId) => {
      const id = document.activeElement?.id ?? "";
      return id.endsWith("-description") && id !== `${firstId}-description`;
    }, firstId);
    assert.equal(await page.locator('[id$="-description"]').first().inputValue(), "");
  } finally { await page.close(); }
});

test("clicking an added line item opens it for editing in a highlighted panel", async () => {
  const page = await fixture({ step: 3 });
  try {
    const firstDescription = page.locator('[id$="-description"]').first();
    const firstId = (await firstDescription.getAttribute("id")).replace(/-description$/, "");
    await firstDescription.fill("Box");
    await page.locator(`[id="${firstId}-quantity"]`).fill("2");
    await page.locator(`[id="${firstId}-total"]`).press("Enter");
    assert.equal(await page.locator("section[data-editing]").count(), 0);

    await page.getByRole("row").getByText("Box", { exact: true }).click();
    await page.locator("section[data-editing]").waitFor();
    assert.equal(await page.locator(`[id="${firstId}-description"]`).inputValue(), "Box");
    assert.equal(await page.locator(`[id="${firstId}-quantity"]`).inputValue(), "2");
  } finally { await page.close(); }
});

test("typing an employee name and pressing Enter selects it and focuses Next", async () => {
  const page = await fixture();
  try {
    await page.getByRole("radio", { name: "invoices.form.fields.pickupSourceSupervisor" }).click();
    await focusedId(page, "pickupEmployeeId");
    await page.keyboard.type("Ana");
    await page.keyboard.press("Enter");
    await focusedId(page, "wizard-next");
    assert.equal(await page.locator("#pickupEmployeeId").inputValue(), "Ana Warehouse");
  } finally { await page.close(); }
});

for (const width of [390, 700, 767]) {
  test(`mobile invoice page fills the screen and follows the keyboard at ${width}px`, async () => {
    const page = await fixture({ width, fullWizard: true, mobilePage: true });
    try {
      const surface = page.getByTestId("mobile-invoice-page");
      const initial = await surface.boundingBox();
      assert.equal(initial.x, 0);
      assert.equal(initial.y, 0);
      assert.equal(initial.width, width);
      assert.equal(initial.height, 800);
      assert.equal(await page.getByRole("dialog").count(), 0);
      await page.screenshot({ path: path.join(tmpdir(), `emsys-mobile-invoice-page-${width}.png`) });
      const cancel = page.getByRole("button", { name: "common.actions.cancel", exact: true });
      const next = page.getByRole("button", { name: "common.actions.next", exact: true });
      assert.ok((await cancel.boundingBox()).y < 100, "Cancel belongs to the page header");
      await page.evaluate(() => {
        Object.defineProperty(window.visualViewport, "height", { configurable: true, value: 420 });
        window.visualViewport.dispatchEvent(new Event("resize"));
      });
      await page.waitForFunction(() => document.querySelector('[data-testid="mobile-invoice-page"]').getBoundingClientRect().height === 420);
      const footer = await next.boundingBox();
      assert.ok(footer.y + footer.height <= 420, "Next must stay above the keyboard");
      await page.evaluate(() => {
        Object.defineProperty(window.visualViewport, "offsetTop", { configurable: true, value: 50 });
        window.visualViewport.dispatchEvent(new Event("scroll"));
      });
      await page.waitForFunction(() => document.querySelector('[data-testid="mobile-invoice-page"]').getBoundingClientRect().top === 50);
    } finally { await page.close(); }
  });
}

test("mobile invoice page retains typed values on rotation and returns to the directory on Cancel", async () => {
  const page = await fixture({ width: 700, fullWizard: true, mobilePage: true });
  try {
    await page.getByRole("radio", { name: "invoices.form.autoNumber.modeCustom" }).click();
    await page.locator("#invoiceNumber").fill("PHONE-DRAFT-42");
    await page.setViewportSize({ width: 900, height: 500 });
    assert.equal(await page.locator("#invoiceNumber").inputValue(), "PHONE-DRAFT-42");
    assert.equal(await page.getByTestId("mobile-invoice-page").count(), 1);
    await page.setViewportSize({ width: 390, height: 800 });
    assert.equal(await page.locator("#invoiceNumber").inputValue(), "PHONE-DRAFT-42");
    await page.getByRole("button", { name: "common.actions.cancel", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Invoice directory" }).waitFor();
    assert.equal(await page.getByTestId("mobile-invoice-page").count(), 0);
  } finally { await page.close(); }
});

test("choosing Me focuses Next, and Enter from Me also moves to Next", async () => {
  const page = await fixture();
  try {
    await page.getByRole("radio", { name: "invoices.form.fields.pickupSourceSupervisor" }).click();
    await focusedId(page, "pickupEmployeeId");
    await page.getByRole("radio", { name: "invoices.form.fields.pickupSourceCreator" }).click();
    await focusedId(page, "wizard-next");

    await page.getByRole("radio", { name: "invoices.form.fields.pickupSourceCreator" }).focus();
    await page.keyboard.press("Enter");
    await focusedId(page, "wizard-next");
  } finally { await page.close(); }
});
