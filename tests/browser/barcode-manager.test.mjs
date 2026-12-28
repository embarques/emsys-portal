import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { chromium } from "@playwright/test";
import webpackPackage from "next/dist/compiled/webpack/webpack.js";

test("Barcode Manager starts empty, stages exact invoice labels, and writes only the selected piece", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "emsys-barcode-manager-"));
  let browser;
  try {
    const fixtures = path.resolve("tests/browser/fixtures");
    const boundary = path.join(fixtures, "barcode-manager-boundary.ts");
    const mocked = ["@/providers/auth-provider", "@/lib/auth/hooks/use-auth", "@/lib/layout/hooks/use-workspace-tabs", "@/lib/api/client", "@/lib/i18n", "next/navigation"];
    const compiler = webpackPackage.webpack({
      mode: "development",
      devtool: false,
      plugins: [new webpackPackage.webpack.DefinePlugin({ "process.env": JSON.stringify({ NODE_ENV: "development" }) })],
      entry: path.join(fixtures, "barcode-manager.tsx"),
      output: { path: directory, filename: "fixture.js" },
      resolve: {
        extensions: [".tsx", ".ts", ".js"],
        alias: { ...Object.fromEntries(mocked.map((name) => [`${name}$`, boundary])), "@": path.resolve("src") },
      },
      module: { rules: [{ test: /\.tsx?$/, exclude: /node_modules/, use: path.join(fixtures, "typescript-loader.cjs") }] },
    });
    await new Promise((resolve, reject) => compiler.run((error, stats) => compiler.close(() =>
      error || stats?.hasErrors() ? reject(error ?? new Error(stats.toString({ all: false, errors: true }))) : resolve(),
    )));
    const script = await readFile(path.join(directory, "fixture.js"), "utf8");
    browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(8000);
    await page.route("http://emsys.test/**", (route) => route.fulfill({
      contentType: "text/html", body: '<div id="root"></div><style>[hidden]{display:none!important}</style>',
    }));
    await page.goto("http://emsys.test/barcodes");
    await page.addScriptTag({ content: script });
    const key = (name) => `barcodes.manager.${name}`;
    const action = (name) => page.getByRole("button", { name, exact: true });
    const calls = () => page.evaluate(() => window.barcodeManagerCalls);
    await page.getByText(key("emptySearch"), { exact: true }).waitFor().catch(async (error) => {
      assert.fail(`${error.message}\n${errors.join("\n")}\n${await page.locator("body").innerText()}`);
    });
    assert.equal((await calls()).filter(({ url }) => url.startsWith("/invoices")).length, 0);

    await page.getByLabel(key("numbers")).fill(" 480101, 480102, 480101 ");
    await action(key("search")).click();
    await page.getByText("480102", { exact: true }).waitFor();
    const search = (await calls()).find(({ url }) => url.startsWith("/invoices/search"));
    assert.deepEqual(search.body.filters[0].filters, [{ field: "number", operator: "in", value: ["480101", "480102"] }]);

    await page.getByRole("checkbox", { name: key("selectPage"), exact: true }).check();
    await action(key("addToList")).click();
    const firstRow = page.getByRole("row").filter({ hasText: "NY-101" });
    const secondRow = page.getByRole("row").filter({ hasText: "NY-102" });
    await secondRow.waitFor().catch(async (error) => {
      assert.fail(`${error.message}\n${errors.join("\n")}\n${await page.locator("body").innerText()}\n${JSON.stringify(await calls())}`);
    });
    const requestsAfterAdd = (await calls()).filter(({ url }) => url.startsWith("/invoices/search"));
    assert.equal(requestsAfterAdd.length, 2);
    assert.deepEqual(requestsAfterAdd[1].body.filters[0].filters, [{
      field: "id", operator: "in", value: ["aaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbbbb"],
    }]);
    await firstRow.getByRole("checkbox").check();
    await action(key("listActions")).click();
    await page.getByRole("menuitem", { name: key("invert"), exact: true }).click();
    await action(key("prepare")).click();
    assert.equal(await firstRow.count(), 0);
    await secondRow.waitFor();
    await secondRow.getByRole("checkbox").check();
    await action("common.actions.actions").click();
    await page.getByRole("menuitem", { name: "barcodes.bulk.changeStatus", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox").click();
    await page.getByRole("option").filter({ hasText: "ALM-NY" }).click();
    await dialog.getByRole("button", { name: "barcodes.bulk.apply", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    const writes = (await calls()).filter(({ method }) => method === "PUT");
    assert.equal(writes.length, 1);
    assert.equal(writes[0].url, "/barcodes/embedded/bbbbbbbbbbbbbbbbbbbbbbbb");
    assert.equal(writes[0].body.barcodeId, "dddddddddddddddddddddddd");
    assert.equal(writes[0].body.status.name, "ALM-NY");
    await page.getByLabel(key("filterStatus")).locator("option").filter({ hasText: "ALM-NY" }).waitFor({ state: "attached" });
    await action(key("listActions")).click();
    await page.getByRole("menuitem", { name: key("removeAll"), exact: true }).click();
    assert.equal(await page.getByRole("tab", { name: /barcodes.manager.steps.processing/ }).isDisabled(), true);
    assert.equal((await calls()).filter(({ method }) => method === "PUT").length, 1);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
