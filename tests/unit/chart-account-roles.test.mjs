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
    if (cache.has(filename)) return cache.get(filename).exports;
    const loadedModule = { exports: {} };
    cache.set(filename, loadedModule);
    const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText;
    function localRequire(specifier) {
      if (specifier.startsWith("@/") || specifier.startsWith(".")) {
        const target = specifier.startsWith("@/")
          ? path.join(root, "src", specifier.slice(2))
          : path.resolve(path.dirname(filename), specifier);
        if (target.endsWith(".json")) return JSON.parse(fs.readFileSync(target, "utf8"));
        return load(fs.existsSync(`${target}.ts`) ? `${target}.ts` : path.join(target, "index.ts"));
      }
      return require(specifier);
    }
    new Function("require", "module", "exports", source)(
      localRequire,
      loadedModule,
      loadedModule.exports,
    );
    return loadedModule.exports;
  }
  return load(path.join(root, relative));
}

const {
  canAddChartAccountChild,
  chartAccountPostingKind,
  inferChartAccountTypeFromParent,
  isCashAccount,
  resolveChartAccountRole,
} = loadFeature("src/lib/accounting/chart-accounts/account-roles.ts");

const {
  chartAccountValuesFromParent,
  findChartAccountParent,
  isNestingParentAccount,
  resolveCreateFromParentMode,
} = loadFeature("src/lib/accounting/chart-accounts/create-from-parent.ts");

const cashOnHand = {
  id: 1,
  name: "CASH ON HAND",
  displayName: "Cash on hand",
  type: "ASSET",
  systemAccount: true,
};
const petty = {
  id: 31,
  name: "PETTY CASH",
  displayName: "Petty cash",
  type: "ASSET",
  parentAccount: { id: 1 },
};
const bank = {
  id: 4_000_000_004,
  name: "BANK",
  displayName: "Bank",
  type: "BANK",
  systemAccount: true,
};
const chase = {
  id: 40,
  name: "CHASE",
  displayName: "Chase",
  type: "BANK",
  parentAccount: { id: 4_000_000_004 },
};
const ar = {
  id: 2,
  name: "ACCOUNTS RECEIVABLE",
  displayName: "Accounts Receivable",
  type: "ASSET",
  systemAccount: true,
};
const bankGroup = {
  id: 102,
  name: "BANK ACCOUNTS",
  displayName: "Bank Accounts",
  type: "ASSET",
  templateLayer: 3,
  codeRange: "1100-1199",
  classification: "Assets",
  subType: "Current Assets",
  customizationPolicy: "PERMITTED",
  nonPosting: true,
  systemAccount: true,
};
const restricted = {
  id: 201,
  name: "ACCOUNTS PAYABLE",
  displayName: "Accounts Payable",
  type: "LIABILITY",
  templateLayer: 3,
  codeRange: "2000-2099",
  classification: "Liabilities",
  subType: "Current Liabilities",
  customizationPolicy: "RESTRICTED",
  nonPosting: true,
  systemAccount: true,
};

const chart = [cashOnHand, petty, bank, chase, ar, bankGroup, restricted];

test("group vs ledger posting kind", () => {
  assert.equal(chartAccountPostingKind(bankGroup), "group");
  assert.equal(chartAccountPostingKind(cashOnHand), "ledger");
});

test("resolves cash bank receivable roles", () => {
  assert.equal(resolveChartAccountRole(cashOnHand, chart), "cash");
  assert.equal(resolveChartAccountRole(petty, chart), "cash");
  assert.equal(resolveChartAccountRole(chase, chart), "bank");
  assert.equal(resolveChartAccountRole(ar, chart), "receivable");
  assert.equal(isCashAccount(ar, chart), false);
});

test("Add Child allowed only on permitted groups and cash/bank nests", () => {
  assert.equal(canAddChartAccountChild(bankGroup, chart), true);
  assert.equal(canAddChartAccountChild(restricted, chart), false);
  assert.equal(canAddChartAccountChild(cashOnHand, chart), true);
  assert.equal(canAddChartAccountChild(petty, chart), true);
  assert.equal(canAddChartAccountChild(bank, chart), true);
  assert.equal(canAddChartAccountChild(ar, chart), false);
});

test("create-from-parent opens the matching bucket flow", () => {
  assert.equal(resolveCreateFromParentMode(bankGroup, chart), "master");
  assert.equal(resolveCreateFromParentMode(petty, chart), "nesting");
  assert.equal(inferChartAccountTypeFromParent(bankGroup), "BANK");

  const fromBankGroup = chartAccountValuesFromParent(bankGroup, chart);
  assert.deepEqual(fromBankGroup, {
    displayName: "",
    type: "BANK",
    description: "",
    parentAccountId: bank.id,
    parentAccountName: "Bank",
  });

  const fromCash = chartAccountValuesFromParent(petty, chart);
  assert.equal(fromCash?.type, "ASSET");
  assert.equal(fromCash?.parentAccountId, 31);

  assert.equal(chartAccountValuesFromParent(restricted, chart), null);
});

test("edit/create parent field treats cash and bank parents as nesting", () => {
  assert.equal(isNestingParentAccount(petty, chart), true);
  assert.equal(isNestingParentAccount(bank, chart), true);
  assert.equal(isNestingParentAccount(bankGroup, chart), false);
  assert.equal(findChartAccountParent(31, chart)?.id, 31);
  assert.equal(findChartAccountParent(102, chart, [bankGroup])?.displayName, "Bank Accounts");
});
