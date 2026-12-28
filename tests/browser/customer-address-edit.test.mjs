import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { before, after, test } from "node:test";
import { chromium, webkit } from "@playwright/test";
import webpackPackage from "next/dist/compiled/webpack/webpack.js";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

let browser, directory, script, css;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "emsys-address-edit-"));
  const state = path.resolve("tests/browser/fixtures/customer-address-edit-state.ts");
  const i18n = path.resolve("tests/browser/fixtures/customer-address-edit-i18n.ts");
  const autocomplete = path.resolve("tests/browser/fixtures/address-autocomplete.ts");
  const compiler = webpackPackage.webpack({
    mode: "development", devtool: false,
    plugins: [new webpackPackage.webpack.DefinePlugin({ "process.env": JSON.stringify({ NODE_ENV: "development" }) })],
    entry: path.resolve("tests/browser/fixtures/customer-address-edit.tsx"),
    output: { path: directory, filename: "fixture.js" },
    resolve: { extensions: [".tsx", ".ts", ".js"], alias: {
      "@/lib/auth/hooks/use-auth$": state,
      "@/lib/customers/hooks/use-customers$": state,
      "@/lib/company/hooks/use-current-company$": state,
      "@/hooks/use-address-autocomplete$": autocomplete,
      "@/components/app-shell/feedback-provider$": state,
      "@/lib/layout/hooks/use-workspace-tabs$": path.resolve("tests/browser/fixtures/journal-workspace-tabs.ts"),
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
  browser = await (process.env.PLAYWRIGHT_BROWSER === "webkit" ? webkit : chromium).launch();
});
after(async () => { await browser?.close(); if (directory) await rm(directory, { recursive: true, force: true }); });

async function fixture(options = {}) {
  const page = await browser.newPage({ viewport: { width: options.width ?? 1280, height: options.height ?? 800 }, hasTouch: Boolean(options.touch) });
  await page.setContent('<html><body><div id="root"></div></body></html>');
  await page.evaluate(options => {
    window.customerAddressFixture = { denied: false, verified: false, receiver: false, empty: false, locale: "en", rowClicks: 0, rowDoubleClicks: 0, ...options };
    window.process = { env: { NODE_ENV: "development" } };
  }, options);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: script });
  if (options.hiddenDialog) { await page.getByRole("button", { name: "Open customer editor", exact: true }).click(); }
  if (options.fullForm) await page.locator("button[type=submit]").waitFor();
  else await page.locator("td").waitFor();
  return page;
}
const trigger = page => page.getByRole("button", { name: "Edit unverified address: Primary for Fixture Client", exact: true });
const editDialog = page => page.getByRole("dialog", { name: /Update address|Actualizar dirección/ });

test("primary shortcut opens the address dialog for the primary street and stops row clicks and double clicks", async () => {
  const page = await fixture();
  try {
    await trigger(page).dblclick();
    const dialog = editDialog(page);
    await dialog.waitFor();
    assert.equal(await dialog.locator("#edit-customer-address-address1").inputValue(), "2 Primary Street");
    const state = await page.evaluate(() => window.customerAddressFixture);
    assert.equal(state.rowClicks, 0);
    assert.equal(state.rowDoubleClicks, 0);
    await page.screenshot({ path: path.join(tmpdir(), "emsys-customer-address-edit-desktop.png"), fullPage: true });
  } finally { await page.close(); }
});

test("editing the autofocused street field does not close the dialog or fire the row click", async () => {
  const page = await fixture();
  try {
    await trigger(page).click();
    const dialog = editDialog(page);
    await dialog.waitFor();
    const street = dialog.locator("#edit-customer-address-address1");
    await street.waitFor();
    await street.press("ControlOrMeta+A");
    await street.press("Backspace");
    assert.equal(await street.inputValue(), "");
    assert.equal(await dialog.isVisible(), true);
    const state = await page.evaluate(() => window.customerAddressFixture);
    assert.equal(state.rowClicks, 0);
  } finally { await page.close(); }
});

test("clicking and typing in the update-address dialog does not open the row view", async () => {
  const page = await fixture();
  try {
    await trigger(page).click();
    const dialog = editDialog(page);
    await dialog.waitFor();
    const street = dialog.locator("#edit-customer-address-address1");
    await street.click();
    await street.fill("100 Test Avenue");
    await dialog.getByLabel(/Apartment|Apartamento/i).click();
    assert.equal(await dialog.isVisible(), true);
    const state = await page.evaluate(() => window.customerAddressFixture);
    assert.equal(state.rowClicks, 0);
    assert.equal(state.rowDoubleClicks, 0);
  } finally { await page.close(); }
});

test("secondary address shortcut in the sheet opens that address for editing", async () => {
  const page = await fixture();
  try {
    await page.getByRole("button", { name: "View 1 more addresses", exact: true }).click();
    const sheet = page.getByRole("dialog").filter({ hasText: "Customer addresses" });
    assert.equal(await sheet.getByText("Phone", { exact: true }).count(), 0);
    assert.equal(await sheet.getByText("(321) 323-2131").count(), 0);
    await sheet.getByRole("button", { name: "Edit unverified address: Other for Fixture Client", exact: true }).click();
    const dialog = editDialog(page);
    await dialog.waitFor();
    assert.equal(await dialog.locator("#edit-customer-address-address1").inputValue(), "1 Other Street");
  } finally { await page.close(); }
});

test("read-only customers show status without offering edit", async () => {
  const page = await fixture({ denied: true });
  try {
    assert.equal(await trigger(page).count(), 0);
    await page.getByRole("img", { name: "Unverified", exact: true }).waitFor();
    await page.getByRole("button", { name: "View 1 more addresses", exact: true }).click();
    const dialog = page.getByRole("dialog");
    assert.equal(await dialog.getByRole("img", { name: "Unverified", exact: true }).count(), 2);
    assert.equal(await dialog.getByRole("button", { name: /Edit unverified/ }).count(), 0);
  } finally { await page.close(); }
});

test("customer details address list opens the exact selected address and keeps the view open", async () => {
  for (const [label, street] of [["Primary", "2 Primary Street"], ["Other", "1 Other Street"]]) {
    const page = await fixture();
    try {
      await page.getByRole("button", { name: "View customer", exact: true }).click();
      const sheet = page.getByRole("dialog").filter({ hasText: "Fixture Client" });
      const action = sheet.getByRole("button", { name: `Edit unverified address: ${label} for Fixture Client`, exact: true });
      await action.focus();
      await page.keyboard.press("Enter");
      const dialog = editDialog(page);
      await dialog.waitFor();
      assert.equal(await dialog.locator("#edit-customer-address-address1").inputValue(), street);
      await sheet.waitFor({ state: "visible" });
    } finally { await page.close(); }
  }
});

test("customer details address list respects edit permission and verification status", async () => {
  for (const options of [{ denied: true }, { receiver: true }, { verified: true }]) {
    const page = await fixture(options);
    try {
      await page.getByRole("button", { name: "View customer", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      assert.equal(await dialog.getByRole("button", { name: /Edit unverified address: Primary/ }).count(), 0);
      assert.equal(await dialog.getByRole("button", { name: /Edit unverified/ }).count(), options.verified ? 1 : 0);
      assert.equal(await dialog.getByRole("img", { name: "Unverified", exact: true }).count(), options.denied ? 2 : 0);
    } finally { await page.close(); }
  }
});

test("verified primary, receivers, and empty addresses do not show an unverified primary shortcut", async () => {
  for (const options of [{ verified: true }, { receiver: true }, { empty: true }]) {
    const page = await fixture(options);
    try {
      assert.equal(await trigger(page).count(), 0);
      assert.equal(await page.getByRole("img", { name: "Unverified", exact: true }).count(), 0);
    } finally { await page.close(); }
  }
});

test("Spanish shortcut opens the address dialog on mobile", async () => {
  const page = await fixture({ locale: "es", width: 390 });
  try {
    const action = page.getByRole("button", { name: "Editar dirección no verificada: Principal de Fixture Client", exact: true });
    await action.focus();
    await page.keyboard.press("Enter");
    const dialog = editDialog(page);
    await dialog.waitFor();
    assert.equal(await dialog.locator("#edit-customer-address-address1").inputValue(), "2 Primary Street");
    assert.equal(await page.locator("main").evaluate(node => node.scrollWidth > node.clientWidth), false);
  } finally { await page.close(); }
});

for (const width of [390, 900]) {
  test(`customer editor stays scrollable and cancellable after blocked Save at ${width}px`, async () => {
    const page = await fixture({ fullForm: true, touch: true, width, height: 900 });
    try {
      const body = page.locator("[data-form-body]");
      const save = page.getByRole("button", { name: "Save changes", exact: true });
      await save.tap();
      assert.equal(await page.evaluate(() => window.customerAddressFixture.submissions ?? 0), 0);
      await page.locator("#address-0-address1").waitFor();
      const before = await body.evaluate(node => node.scrollTop);
      await body.hover({ position: { x: 12, y: 100 } });
      await page.mouse.wheel(0, before > 0 ? -200 : 200);
      await page.waitForFunction(previous => document.querySelector('[data-form-body]').scrollTop !== previous, before);
      await page.getByRole("button", { name: "Cancel", exact: true }).tap();
      assert.equal(await page.evaluate(() => window.customerAddressFixture.cancelled), true);
      assert.notEqual(await page.locator("body").evaluate(node => getComputedStyle(node).pointerEvents), "none");
    } finally { await page.close(); }
  });
}

test("hidden origin dialog releases input and scrolling locks when customer editor opens", async () => {
  const page = await fixture({ fullForm: true, hiddenDialog: true, touch: true, width: 900, height: 900 });
  try {
    await page.getByRole("button", { name: "Save changes", exact: true }).tap({ timeout: 2000 });
    assert.equal(await page.evaluate(() => window.customerAddressFixture.submissions ?? 0), 0);
    const body = page.locator("[data-form-body]");
    const previous = await body.evaluate(node => node.scrollTop);
    await body.hover({ position: { x: 12, y: 100 } });
    await page.mouse.wheel(0, previous > 0 ? -200 : 200);
    await page.waitForFunction(before => document.querySelector('[data-form-body]').scrollTop !== before, previous);
    await page.getByRole("button", { name: "Cancel", exact: true }).tap({ timeout: 2000 });
    assert.equal(await page.evaluate(() => window.customerAddressFixture.cancelled), true);
    assert.notEqual(await page.locator("body").evaluate(node => getComputedStyle(node).pointerEvents), "none");
    await page.getByRole("button", { name: "Return to origin", exact: true }).tap();
    await page.getByRole("dialog", { name: "Origin dialog", exact: true }).waitFor();
    await page.getByRole("button", { name: "Open customer editor", exact: true }).tap();
    await page.getByRole("button", { name: "Cancel", exact: true }).tap();
  } finally { await page.close(); }
});
