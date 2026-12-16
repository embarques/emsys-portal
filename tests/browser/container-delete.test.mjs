import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { before, after, test } from "node:test";
import { chromium } from "@playwright/test";
import webpackPackage from "next/dist/compiled/webpack/webpack.js";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

let browser;
let directory;
let script;
let css;

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "emsys-container-delete-"));
  const hooks = path.resolve("tests/browser/fixtures/container-delete-hooks.ts");
  const compiler = webpackPackage.webpack({
    mode: "development",
    devtool: false,
    plugins: [
      new webpackPackage.webpack.DefinePlugin({
        "process.env": JSON.stringify({ NODE_ENV: "development" }),
      }),
    ],
    entry: path.resolve("tests/browser/fixtures/container-delete.tsx"),
    output: { path: directory, filename: "fixture.js" },
    resolve: {
      extensions: [".tsx", ".ts", ".js"],
      alias: {
        "@/lib/labels/hooks/use-label-display$": hooks,
        "@/lib/labels/hooks/use-barcodes$": hooks,
        "@/lib/containers/hooks/use-containers$": hooks,
        "@/lib/barcodes/api/barcodes-catalog-api$": hooks,
        "@/lib/layout/workspace-tab-scope$": hooks,
        "@/lib/i18n$": path.resolve("tests/browser/fixtures/container-delete-i18n.ts"),
        "@": path.resolve("src"),
      },
    },
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          exclude: /node_modules/,
          use: path.resolve("tests/browser/fixtures/typescript-loader.cjs"),
        },
      ],
    },
  });
  await new Promise((resolve, reject) =>
    compiler.run((error, stats) => {
      compiler.close(() => {
        if (error || stats.hasErrors()) reject(error ?? new Error(stats.toString()));
        else resolve();
      });
    }),
  );
  script = await readFile(path.join(directory, "fixture.js"), "utf8");
  const cssPath = path.resolve("src/app/globals.css");
  css = (
    await postcss([tailwind()]).process(await readFile(cssPath, "utf8"), {
      from: cssPath,
    })
  ).css;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function fixture(flags = {}) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => console.error("Fixture error:", error.message));
  await page.context().route("http://localhost/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  );
  await page.goto("http://localhost/fixture");
  await page.evaluate((values) => Object.assign(window, values), {
    barcodeUpdateCalls: [],
    deleteConfirmed: 0,
    ...flags,
  });
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: script });
  await page.getByRole("heading", { name: "Delete container?", exact: true }).waitFor();
  return page;
}

async function chooseContainer(page, name) {
  await page.getByRole("combobox").nth(0).click();
  await page.getByRole("option", { name, exact: true }).click();
}

async function chooseStatus(page, name) {
  await page.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name, exact: true }).click();
}

test("previews assigned barcodes and requires a destination container", async () => {
  const page = await fixture({
    containerBarcodes: [
      {
        id: 1,
        barcodeId: "aaaaaaaaaaaaaaaaaaaaaaaa",
        number: "INV-1-1",
        invoiceNumber: "INV-1",
        status: { id: 3, name: "EN TRANSITO" },
        container: { id: 10, name: "C-10" },
        route: null,
      },
    ],
  });
  try {
    await page.getByText("1 barcode(s) are assigned", { exact: false }).waitFor();
    await page.getByText("INV-1-1", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Delete", exact: true }).isDisabled(), true);
    await chooseContainer(page, "C-20 · MSCU20");
    assert.equal(await page.getByRole("button", { name: "Delete", exact: true }).isDisabled(), false);
  } finally {
    await page.close();
  }
});

test("container-only move deletes even when a delivered label would block status change", async () => {
  const page = await fixture({
    containerBarcodes: [
      {
        id: 1,
        barcodeId: "aaaaaaaaaaaaaaaaaaaaaaaa",
        number: "INV-1-1",
        status: { id: 3, name: "EN TRANSITO" },
        container: { id: 10, name: "C-10" },
        route: null,
      },
      {
        id: 2,
        barcodeId: "bbbbbbbbbbbbbbbbbbbbbbbb",
        number: "INV-1-2",
        status: { id: 7, name: "ENTREGADO" },
        container: { id: 10, name: "C-10" },
        route: { id: "route-1", name: "Trip" },
      },
    ],
  });
  try {
    await chooseContainer(page, "C-20 · MSCU20");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.waitForFunction(() => window.deleteConfirmed === 1);
    const calls = await page.evaluate(() => window.barcodeUpdateCalls);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].length, 2);
    assert.equal(calls[0].every((update) => update.payload.container?.id === 20), true);
    assert.equal(calls[0].every((update) => update.payload.status == null), true);
  } finally {
    await page.close();
  }
});

test("a locked label blocks deletion when a status change is also requested", async () => {
  const page = await fixture({
    containerBarcodes: [
      {
        id: 1,
        barcodeId: "aaaaaaaaaaaaaaaaaaaaaaaa",
        number: "INV-1-1",
        status: { id: 3, name: "EN TRANSITO" },
        container: { id: 10, name: "C-10" },
        route: null,
      },
      // Later page / later row: delivered pieces stay locked.
      {
        id: 2,
        barcodeId: "bbbbbbbbbbbbbbbbbbbbbbbb",
        number: "INV-1-2",
        status: { id: 7, name: "ENTREGADO" },
        container: { id: 10, name: "C-10" },
        route: { id: "route-1", name: "Trip" },
      },
    ],
  });
  try {
    await page.getByText("2 barcode(s) are assigned", { exact: false }).waitFor();
    await chooseContainer(page, "C-20 · MSCU20");
    await chooseStatus(page, "ALM-RD");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByText(/Cannot delete yet\. 1 barcode\(s\) cannot change status:/).waitFor();
    assert.equal(await page.evaluate(() => window.barcodeUpdateCalls.length), 0);
    assert.equal(await page.evaluate(() => window.deleteConfirmed), 0);
    assert.equal(await page.getByRole("heading", { name: "Delete container?", exact: true }).count(), 1);
  } finally {
    await page.close();
  }
});

test("a catalog load error leaves deletion unavailable", async () => {
  const message = "The full container barcode list could not be loaded. Try again.";
  const page = await fixture({ containerCatalogError: message });
  try {
    await page.getByText(message, { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Delete", exact: true }).isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => window.barcodeUpdateCalls), []);
    assert.equal(await page.evaluate(() => window.deleteConfirmed), 0);
  } finally { await page.close(); }
});

test("a partial barcode move blocks deletion", async () => {
  const page = await fixture({
    failBarcodeUpdatesAfter: 1,
    containerBarcodes: [
      {
        id: 1,
        barcodeId: "aaaaaaaaaaaaaaaaaaaaaaaa",
        number: "INV-1-1",
        status: { id: 3, name: "EN TRANSITO" },
        container: { id: 10, name: "C-10" },
        route: null,
      },
      {
        id: 2,
        barcodeId: "bbbbbbbbbbbbbbbbbbbbbbbb",
        number: "INV-1-2",
        status: { id: 3, name: "EN TRANSITO" },
        container: { id: 10, name: "C-10" },
        route: null,
      },
    ],
  });
  try {
    await chooseContainer(page, "C-20 · MSCU20");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByText(/1 of 2 failed\./).waitFor();
    assert.equal(await page.evaluate(() => window.barcodeUpdateCalls.length), 1);
    assert.equal(await page.evaluate(() => window.deleteConfirmed), 0);
    assert.equal(await page.getByRole("heading", { name: "Delete container?", exact: true }).count(), 1);
  } finally {
    await page.close();
  }
});

test("a retry skips labels already on the destination, then deletes", async () => {
  const page = await fixture({
    containerBarcodes: [
      {
        id: 1,
        barcodeId: "aaaaaaaaaaaaaaaaaaaaaaaa",
        number: "INV-1-1",
        // Already moved on the previous attempt.
        status: { id: 3, name: "EN TRANSITO" },
        container: { id: 20, name: "C-20" },
        route: null,
      },
      {
        id: 2,
        barcodeId: "bbbbbbbbbbbbbbbbbbbbbbbb",
        number: "INV-1-2",
        status: { id: 3, name: "EN TRANSITO" },
        container: { id: 10, name: "C-10" },
        route: null,
      },
    ],
  });
  try {
    await chooseContainer(page, "C-20 · MSCU20");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.waitForFunction(() => window.deleteConfirmed === 1);
    const calls = await page.evaluate(() => window.barcodeUpdateCalls);
    assert.equal(calls.length, 1);
    assert.deepEqual(
      calls[0].map((update) => update.payload.number),
      ["INV-1-2"],
    );
    assert.equal(calls[0][0].payload.container?.id, 20);
  } finally {
    await page.close();
  }
});
