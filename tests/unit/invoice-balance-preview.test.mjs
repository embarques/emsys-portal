import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

function loadFeature(relative) {
  const cache = new Map();
  function load(filename) {
    if (filename.endsWith(".json")) return JSON.parse(fs.readFileSync(filename, "utf8"));
    if (cache.has(filename)) return cache.get(filename).exports;
    const loadedModule = { exports: {} };
    cache.set(filename, loadedModule);
    const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    function localRequire(specifier) {
      if (specifier.startsWith("@/") || specifier.startsWith(".")) {
        const target = specifier.startsWith("@/") ? path.join(root, "src", specifier.slice(2)) : path.resolve(path.dirname(filename), specifier);
        if (target.endsWith(".json")) return load(target);
        return load(fs.existsSync(`${target}.ts`) ? `${target}.ts` : path.join(target, "index.ts"));
      }
      return require(specifier);
    }
    new Function("require", "module", "exports", source)(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }
  return load(path.join(root, relative));
}

const {
  getInvoiceBalanceAmountLabelKey,
  getInvoicePaymentBalancePreview: preview,
  getInvoiceTransactionBalancePreview: txnPreview,
  isInvoiceBalanceTransactionType,
} = loadFeature("src/lib/accounting/daily-income/invoice-balance-preview.ts");

test("payment preview subtracts cents without changing the authoritative balance", () => {
  assert.deepEqual(preview(100, 20), { previousBalance: 100, newBalance: 80 });
  assert.deepEqual(preview(0.3, 0.1), { previousBalance: 0.3, newBalance: 0.2 });
  assert.deepEqual(preview(100, 0), { previousBalance: 100, newBalance: 100 });
  assert.deepEqual(preview(100, 100), { previousBalance: 100, newBalance: 0 });
  assert.deepEqual(preview(100, 101), { previousBalance: 100, newBalance: -1 });
});

test("editing an applied payment restores its saved amount only for the same invoice", () => {
  const original = { invoiceId: "one", amount: 20 };
  assert.deepEqual(preview(80, 20, "one", original), { previousBalance: 100, newBalance: 80 });
  assert.deepEqual(preview(80, 30, "one", original), { previousBalance: 100, newBalance: 70 });
  assert.deepEqual(preview(80, 20, "two", original), { previousBalance: 80, newBalance: 60 });
});

test("an unknown balance stays unknown and an invalid amount is not displayed as money", () => {
  assert.deepEqual(preview(undefined, 20), { previousBalance: null, newBalance: null });
  assert.deepEqual(preview(NaN, 20), { previousBalance: null, newBalance: null });
  assert.deepEqual(preview(100, undefined), { previousBalance: 100, newBalance: 100 });
  assert.deepEqual(preview(100, Infinity), { previousBalance: 100, newBalance: null });
});

test("discount and surcharge review previews restore the original amount when editing", () => {
  const adjustment = { invoiceId: "one", amount: 10 };
  const payment = { invoiceId: "one", amount: 20 };
  assert.deepEqual(txnPreview("DISCOUNT", 90, 10, "one", adjustment), { previousBalance: 100, newBalance: 90 });
  assert.deepEqual(txnPreview("DISCOUNT", 90, 25, "one", adjustment), { previousBalance: 100, newBalance: 75 });
  assert.deepEqual(txnPreview("SURCHARGE", 110, 10, "one", adjustment), { previousBalance: 100, newBalance: 110 });
  assert.deepEqual(txnPreview("SURCHARGE", 110, 15, "one", adjustment), { previousBalance: 100, newBalance: 115 });
  assert.deepEqual(txnPreview("PAYMENT", 80, 20, "one", payment), { previousBalance: 100, newBalance: 80 });
});

test("invoice balance transaction helpers recognize payment discount and surcharge", () => {
  assert.equal(isInvoiceBalanceTransactionType("PAYMENT"), true);
  assert.equal(isInvoiceBalanceTransactionType("DISCOUNT"), true);
  assert.equal(isInvoiceBalanceTransactionType("SURCHARGE"), true);
  assert.equal(isInvoiceBalanceTransactionType("EXPENSE"), false);
  assert.equal(getInvoiceBalanceAmountLabelKey("PAYMENT"), "accounting.dailyIncome.form.fields.paymentAmount");
  assert.equal(getInvoiceBalanceAmountLabelKey("DISCOUNT"), "accounting.dailyIncome.form.fields.discountAmount");
  assert.equal(getInvoiceBalanceAmountLabelKey("SURCHARGE"), "accounting.dailyIncome.form.fields.surchargeAmount");
});
