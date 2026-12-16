import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

function loadRowClick() {
  const filename = path.join(root, "src/lib/table/row-click.ts");
  const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const loadedModule = { exports: {} };
  new Function("require", "module", "exports", source)(require, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

const { isOverlayRowClickTarget, shouldIgnoreRowClick } = loadRowClick();

test("isOverlayRowClickTarget detects dialog and stop-row-click hosts", () => {
  const dialog = { closest: (selector) => selector.includes('role="dialog"') ? {} : null };
  const stop = { closest: (selector) => selector.includes("data-stop-row-click") ? {} : null };
  const plain = { closest: () => null };
  assert.equal(isOverlayRowClickTarget(dialog), true);
  assert.equal(isOverlayRowClickTarget(stop), true);
  assert.equal(isOverlayRowClickTarget(plain), false);
  assert.equal(isOverlayRowClickTarget(null), false);
});

test("shouldIgnoreRowClick ignores dialog targets from portaled overlays", () => {
  const dialogTarget = { closest: (selector) => selector.includes('role="dialog"') ? {} : null };
  assert.equal(shouldIgnoreRowClick(null, 0, 0, dialogTarget), true);
  assert.equal(shouldIgnoreRowClick(null, 0, 0, { closest: () => null }), false);
});
