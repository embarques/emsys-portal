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
  buildInvoiceVoidCandidates,
  listInvoiceVoidActions,
  listInvoiceVoidPreview,
  shouldShowInvoiceVoidReview,
} = loadFeature("src/lib/invoices/void-invoice-transactions.ts");

function journal(overrides = {}) {
  return {
    id: "j1",
    incomeStatementId: 1,
    date: "2026-12-03",
    transactionType: "PAYMENT",
    amount: 25,
    refNumber: "R1",
    description: "",
    currency: "USD",
    rate: 1,
    version: 1,
    transactionStatus: "ACTIVE",
    reconciliationStatus: "OUTSTANDING",
    clearanceStatus: "NOT_REQUIRED",
    allowedActions: { reverse: true },
    createdAt: "2026-12-03T12:00:00.000Z",
    ...overrides,
  };
}

test("classifies payment discount surcharge as reversible and registration as invoice void", () => {
  const candidates = buildInvoiceVoidCandidates([
    journal({ id: "reg", transactionType: "INITIAL-PAYMENT", allowedActions: {} }),
    journal({ id: "pay", transactionType: "PAYMENT", amount: 40 }),
    journal({ id: "disc", transactionType: "DISCOUNT", amount: 5, allowedActions: { reverse: true, void: false } }),
    journal({ id: "stale", allowedActions: { void: true } }),
    journal({ id: "old", transactionType: "PAYMENT", transactionStatus: "VOIDED", voidedAt: "2026-12-01T00:00:00.000Z" }),
  ]);

  assert.equal(candidates.find((item) => item.journal.id === "pay")?.status, "reversible");
  assert.equal(candidates.find((item) => item.journal.id === "disc")?.status, "reversible");
  assert.equal(candidates.find((item) => item.journal.id === "reg")?.status, "requiresInvoiceVoid");
  assert.equal(candidates.find((item) => item.journal.id === "stale")?.status, "notAllowed");
  assert.equal(candidates.find((item) => item.journal.id === "old")?.status, "alreadyInactive");
  assert.deepEqual(
    listInvoiceVoidPreview(candidates).map((item) => item.journal.id),
    ["pay", "disc", "stale", "reg"],
  );
  assert.deepEqual(
    listInvoiceVoidActions(candidates).map((item) => item.journal.id),
    ["pay", "disc"],
  );
});

test("sorts registration after other active ledger rows", () => {
  const candidates = buildInvoiceVoidCandidates([
    journal({ id: "reg", transactionType: "INITIAL-PAYMENT", createdAt: "2026-12-03T18:00:00.000Z" }),
    journal({ id: "pay", transactionType: "PAYMENT", createdAt: "2026-12-03T10:00:00.000Z" }),
  ]);
  assert.deepEqual(
    candidates.map((item) => item.journal.id),
    ["pay", "reg"],
  );
});

test("skips void review when empty or only zero-amount registration", () => {
  assert.equal(shouldShowInvoiceVoidReview([]), false);
  assert.equal(
    shouldShowInvoiceVoidReview(
      buildInvoiceVoidCandidates([
        journal({ id: "reg", transactionType: "INITIAL-PAYMENT", amount: 0, allowedActions: {} }),
      ]),
    ),
    false,
  );
  assert.equal(
    shouldShowInvoiceVoidReview(
      buildInvoiceVoidCandidates([
        journal({ id: "old", transactionType: "PAYMENT", transactionStatus: "VOIDED", voidedAt: "2026-12-01T00:00:00.000Z" }),
      ]),
    ),
    false,
  );
});

test("shows void review for payments or non-zero registration", () => {
  assert.equal(
    shouldShowInvoiceVoidReview(
      buildInvoiceVoidCandidates([journal({ id: "pay", transactionType: "PAYMENT", amount: 40 })]),
    ),
    true,
  );
  const registrationOnly = buildInvoiceVoidCandidates([
    journal({ id: "reg", transactionType: "INITIAL-PAYMENT", amount: 120, allowedActions: {} }),
  ]);
  assert.equal(shouldShowInvoiceVoidReview(registrationOnly), true);
  assert.deepEqual(
    listInvoiceVoidPreview(registrationOnly).map((item) => item.journal.id),
    ["reg"],
  );
});

test("hides zero-amount registration from preview when other rows exist", () => {
  const candidates = buildInvoiceVoidCandidates([
    journal({ id: "reg", transactionType: "INITIAL-PAYMENT", amount: 0, allowedActions: {} }),
    journal({ id: "pay", transactionType: "PAYMENT", amount: 40 }),
  ]);
  assert.deepEqual(
    listInvoiceVoidPreview(candidates).map((item) => item.journal.id),
    ["pay"],
  );
});
