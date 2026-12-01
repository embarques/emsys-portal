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
  buildChartAccountTree,
  collectDefaultExpandedIds,
  filterChartAccountTree,
  flattenVisibleChartAccountTree,
} = loadFeature("src/lib/accounting/chart-accounts/account-tree.ts");

const assets = {
  id: 10,
  name: "ASSETS",
  displayName: "Assets",
  type: "ASSET",
  nonPosting: true,
  templateLayer: 1,
  systemAccount: true,
};
const current = {
  id: 11,
  name: "CURRENT ASSETS",
  displayName: "Current Assets",
  type: "ASSET",
  nonPosting: true,
  templateLayer: 2,
  parentAccount: { id: 10 },
  systemAccount: true,
};
const cashGroup = {
  id: 12,
  name: "CASH EQUIVALENTS",
  displayName: "Cash & Cash Equivalents",
  type: "ASSET",
  nonPosting: true,
  templateLayer: 3,
  codeRange: "1000-1099",
  classification: "Assets",
  subType: "Current Assets",
  customizationPolicy: "PERMITTED",
  parentAccount: { id: 11 },
  systemAccount: true,
};
const cashOnHand = {
  id: 1,
  name: "CASH ON HAND",
  displayName: "Cash on hand",
  type: "ASSET",
  parentAccount: { id: 12 },
  systemAccount: true,
};
const petty = {
  id: 31,
  name: "PETTY CASH",
  displayName: "Petty cash",
  type: "ASSET",
  parentAccount: { id: 1 },
};
const orphan = {
  id: 99,
  name: "ORPHAN",
  displayName: "Orphan expense",
  type: "EXPENSE",
  parentAccount: { id: 404 },
};

test("builds nested forest and treats missing parents as roots", () => {
  const roots = buildChartAccountTree([petty, cashOnHand, cashGroup, current, assets, orphan]);
  assert.equal(roots.length, 2);
  assert.equal(roots[0].account.id, 10);
  assert.equal(roots[0].children[0].account.id, 11);
  assert.equal(roots[0].children[0].children[0].account.id, 12);
  assert.equal(roots[0].children[0].children[0].children[0].account.id, 1);
  assert.equal(roots[1].account.id, 99);
});

test("promotes parent cycles to roots without hanging", () => {
  const a = { id: 1, name: "A", displayName: "A", type: "BANK", parentAccount: { id: 2 } };
  const b = { id: 2, name: "B", displayName: "B", type: "BANK", parentAccount: { id: 1 } };
  const roots = buildChartAccountTree([a, b]);
  assert.equal(roots.length, 1);
  const flat = flattenVisibleChartAccountTree(roots, new Set([roots[0].account.id]));
  assert.equal(flat.length, 2);
});

test("filter keeps ancestors of matches", () => {
  const roots = buildChartAccountTree([assets, current, cashGroup, cashOnHand, petty]);
  const filtered = filterChartAccountTree(roots, "petty");
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].account.id, 10);
  assert.equal(filtered[0].children[0].children[0].children[0].children[0].account.id, 31);
});

test("default expand and flatten respect depth", () => {
  const roots = buildChartAccountTree([assets, current, cashGroup, cashOnHand, petty]);
  const expanded = collectDefaultExpandedIds(roots, 1);
  assert.ok(expanded.has(10));
  assert.ok(expanded.has(11));
  assert.equal(expanded.has(12), false);
  const rows = flattenVisibleChartAccountTree(roots, expanded);
  assert.deepEqual(
    rows.map((row) => row.account.id),
    [10, 11, 12],
  );
});
