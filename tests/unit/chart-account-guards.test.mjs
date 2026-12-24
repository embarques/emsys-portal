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
  canDeleteChartAccount,
  canEditChartAccount,
  chartAccountDeleteErrorKey,
  chartAccountHasChildren,
} = loadFeature("src/lib/accounting/chart-accounts/account-guards.ts");

const parent = { id: 1, systemAccount: true, parentAccount: undefined };
const child = { id: 31, systemAccount: false, hasTransactions: false, parentAccount: { id: 1 } };
const leaf = { id: 40, systemAccount: false, hasTransactions: false, parentAccount: { id: 31 } };

test("system accounts cannot be edited or deleted", () => {
  assert.equal(canEditChartAccount(parent), false);
  assert.deepEqual(canDeleteChartAccount(parent, [parent, child]), {
    allowed: false,
    reason: "system",
  });
});

test("accounts with children cannot be deleted", () => {
  assert.equal(chartAccountHasChildren(1, [parent, child, leaf]), true);
  assert.deepEqual(canDeleteChartAccount(child, [parent, child, leaf]), {
    allowed: false,
    reason: "hasChildren",
  });
  assert.deepEqual(canDeleteChartAccount(leaf, [parent, child, leaf]), {
    allowed: true,
  });
  assert.equal(canEditChartAccount(leaf), true);
});

test("maps API delete messages to locale keys", () => {
  assert.equal(
    chartAccountDeleteErrorKey("system chart account is protected"),
    "accounting.chartOfAccounts.errors.deleteProtected",
  );
  assert.equal(
    chartAccountDeleteErrorKey("chart account is assigned to a journal"),
    "accounting.chartOfAccounts.errors.deleteInUse",
  );
  assert.equal(
    chartAccountDeleteErrorKey("chart account has children"),
    "accounting.chartOfAccounts.errors.deleteHasChildren",
  );
  assert.equal(chartAccountDeleteErrorKey("something else"), null);
});

test("accounts with a journal entry cannot be edited or deleted", () => {
  const used = { ...leaf, hasTransactions: true };
  assert.equal(canEditChartAccount(used), false);
  assert.deepEqual(canDeleteChartAccount(used, [used]), { allowed: false, reason: "inUse" });
});

test("missing transaction history keeps mutation actions disabled", () => {
  const unknown = { ...leaf, hasTransactions: undefined };
  assert.equal(canEditChartAccount(unknown), false);
  assert.deepEqual(canDeleteChartAccount(unknown, [unknown]), { allowed: false, reason: "usageUnknown" });
});
