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
  BANK_MASTER_CODE_RANGE,
  findDefaultBankMasterParent,
  listMasterClassifications,
  listMasterGlParents,
  listMasterSubTypes,
  listPermittedMasterParents,
  masterGlParentLabel,
  resolveMasterHierarchyFromParent,
  usesMasterChartParentHierarchy,
} = loadFeature("src/lib/accounting/chart-accounts/master-chart-hierarchy.ts");

const cashEquivalents = {
  id: 101,
  name: "CASH AND CASH EQUIVALENTS",
  displayName: "Cash & Cash Equivalents",
  templateLayer: 3,
  classification: "Assets",
  subType: "Current Assets",
  codeRange: "1000-1099",
  customizationPolicy: "PERMITTED",
};

const bankAccounts = {
  id: 102,
  name: "BANK ACCOUNTS",
  displayName: "Bank Accounts",
  templateLayer: 3,
  classification: "Assets",
  subType: "Current Assets",
  codeRange: BANK_MASTER_CODE_RANGE,
  customizationPolicy: "PERMITTED",
};

const accountsPayable = {
  id: 201,
  name: "ACCOUNTS PAYABLE",
  displayName: "Accounts Payable",
  templateLayer: 3,
  classification: "Liabilities",
  subType: "Current Liabilities",
  codeRange: "2000-2099",
  customizationPolicy: "RESTRICTED",
};

const creditCards = {
  id: 202,
  name: "CREDIT CARDS",
  displayName: "Credit Cards",
  templateLayer: 3,
  classification: "Liabilities",
  subType: "Current Liabilities",
  codeRange: "2100-2199",
  customizationPolicy: "PERMITTED",
};

const longTermDebt = {
  id: 203,
  name: "LONG TERM DEBT",
  displayName: "Long-Term Debt (Borrower Loans)",
  templateLayer: 3,
  classification: "Liabilities",
  subType: "Non-Current Liabilities",
  codeRange: "2600-2799",
  customizationPolicy: "PERMITTED",
};

const equity = {
  id: 301,
  name: "SHARE CAPITAL",
  displayName: "Share Capital & Retained Earnings",
  templateLayer: 3,
  classification: "Equity",
  subType: "Equity",
  codeRange: "3000-3499",
  customizationPolicy: "RESTRICTED",
};

const layerFourLeaf = {
  id: 21,
  name: "PETTY CASH",
  displayName: "Petty cash",
  templateLayer: 4,
  classification: "Assets",
  subType: "Current Assets",
  codeRange: "1001",
  customizationPolicy: "PERMITTED",
};

const parents = [
  cashEquivalents,
  bankAccounts,
  accountsPayable,
  creditCards,
  longTermDebt,
  equity,
  layerFourLeaf,
];

test("master hierarchy applies to balance-sheet types only", () => {
  assert.equal(usesMasterChartParentHierarchy("ASSET"), true);
  assert.equal(usesMasterChartParentHierarchy("BANK"), true);
  assert.equal(usesMasterChartParentHierarchy("LIABILITY"), true);
  assert.equal(usesMasterChartParentHierarchy("EQUITY"), true);
  assert.equal(usesMasterChartParentHierarchy("LOAN"), true);
  assert.equal(usesMasterChartParentHierarchy("REVENUE"), false);
  assert.equal(usesMasterChartParentHierarchy("EXPENSE"), false);
  assert.equal(usesMasterChartParentHierarchy("CONTRA-REVENUE"), false);
});

test("permitted parents exclude restricted and non-layer-3 records", () => {
  const permitted = listPermittedMasterParents(parents);
  assert.deepEqual(
    permitted.map((account) => account.id).sort((a, b) => a - b),
    [101, 102, 202, 203],
  );
});

test("classification → subtype → GL parent cascade mirrors master chart metadata", () => {
  assert.deepEqual(listMasterClassifications(parents), ["Assets", "Liabilities"]);
  assert.deepEqual(listMasterSubTypes(parents, "Assets"), ["Current Assets"]);
  assert.deepEqual(listMasterSubTypes(parents, "Liabilities"), [
    "Current Liabilities",
    "Non-Current Liabilities",
  ]);
  assert.deepEqual(
    listMasterGlParents(parents, "Assets", "Current Assets").map((account) => account.id),
    [102, 101],
  );
  assert.deepEqual(
    listMasterGlParents(parents, "Liabilities", "Current Liabilities").map(
      (account) => account.id,
    ),
    [202],
  );
  assert.deepEqual(listMasterGlParents(parents, "Assets", ""), []);
});

test("BANK default parent resolves to the 1100-1199 Bank Accounts umbrella", () => {
  const bankParent = findDefaultBankMasterParent(parents);
  assert.equal(bankParent?.id, 102);
  assert.equal(bankParent?.codeRange, BANK_MASTER_CODE_RANGE);

  const bankOnly = listPermittedMasterParents(parents, {
    codeRange: BANK_MASTER_CODE_RANGE,
  });
  assert.deepEqual(
    bankOnly.map((account) => account.id),
    [102],
  );

  const resolved = resolveMasterHierarchyFromParent(parents, bankParent.id);
  assert.deepEqual(resolved, {
    classification: "Assets",
    subType: "Current Assets",
    parent: bankAccounts,
  });
});

test("GL parent labels include the code range when present", () => {
  assert.equal(masterGlParentLabel(bankAccounts), "Bank Accounts (1100-1199)");
  assert.equal(
    masterGlParentLabel({ ...bankAccounts, codeRange: undefined }),
    "Bank Accounts",
  );
});
