import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "@playwright/test";
import webpackPackage from "next/dist/compiled/webpack/webpack.js";

let browser;
let directory;
let script;

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "emsys-barcode-unassign-"));
  const entry = path.resolve("tests/browser/fixtures/barcode-route-unassign.tsx");
  const compiler = webpackPackage.webpack({
    mode: "development",
    devtool: false,
    plugins: [new webpackPackage.webpack.DefinePlugin({
      "process.env": JSON.stringify({ NODE_ENV: "development" }),
    })],
    entry,
    output: { path: directory, filename: "fixture.js" },
    resolve: {
      extensions: [".tsx", ".ts", ".js"],
      alias: {
        "@/lib/auth/hooks/use-auth$": entry,
        "@/lib/i18n$": path.resolve("tests/browser/fixtures/users-i18n.ts"),
        "@": path.resolve("src"),
      },
    },
    module: { rules: [{
      test: /\.tsx?$/,
      exclude: /node_modules/,
      use: path.resolve("tests/browser/fixtures/typescript-loader.cjs"),
    }] },
  });
  await new Promise((resolve, reject) => compiler.run((error, stats) => {
    compiler.close(() => error || stats.hasErrors()
      ? reject(error ?? new Error(stats.toString({ all: false, errors: true })))
      : resolve());
  }));
  script = await readFile(path.join(directory, "fixture.js"), "utf8");
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

const labels = "canUpdateLabels:labels";
const directEdit = "canEditDirectly:change_request";
const invoiceView = "canViewInvoice:invoice";
const invoiceUpdate = "canUpdateInvoice:invoice";

for (const { name, grants, target, allowed } of [
  { name: "catalog with both grants", grants: [labels, directEdit], allowed: true },
  { name: "catalog without labels update", grants: [directEdit], allowed: false },
  { name: "catalog without direct edit", grants: [labels], allowed: false },
  { name: "embedded with invoice grants", grants: [invoiceView, invoiceUpdate, directEdit], target: "invoice", allowed: true },
  { name: "embedded without invoice view", grants: [invoiceUpdate, directEdit], target: "invoice", allowed: false },
]) {
  test(`Barcode Manager Unassign visibility for ${name}`, async () => {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await page.setContent('<div id="root"></div>');
      await page.evaluate(({ grants, target }) => {
        document.documentElement.dataset.grants = grants.join(",");
        if (target) document.documentElement.dataset.target = target;
      }, { grants, target });
      await page.addScriptTag({ content: script });
      const sheet = page.getByRole("dialog");
      await sheet.getByText("TEST-ROUTED-BARCODE", { exact: true }).waitFor();
      await sheet.getByRole("button", { name: "common.actions.actions" }).click();
      await page.getByRole("menuitem", { name: "barcodes.bulk.changeStatus" }).waitFor();
      const unassign = page.getByRole("menuitem", { name: "barcodes.bulk.unassignRoute" });
      assert.equal(await unassign.count(), allowed ? 1 : 0);
      if (allowed) assert.equal(await unassign.isEnabled(), true);
    } finally {
      await page.close();
      assert.deepEqual(errors, [], "The barcode sheet must render without browser errors");
    }
  });
}
