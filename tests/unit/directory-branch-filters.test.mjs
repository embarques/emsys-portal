import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const source = ts.transpileModule(
  fs.readFileSync(path.join(root, "src/lib/branches/directory-branch-filters.ts"), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
).outputText;
const loadedModule = { exports: {} };
new Function("module", "exports", source)(loadedModule, loadedModule.exports);
const {
  isBranchFilterField,
  omitBranchFilterFields,
  omitBranchFilterRows,
} = loadedModule.exports;

test("identifies branch filter fields", () => {
  assert.equal(isBranchFilterField("branch.code"), true);
  assert.equal(isBranchFilterField("branch.id"), true);
  assert.equal(isBranchFilterField("branch.name"), true);
  assert.equal(isBranchFilterField("name"), false);
});

test("hides branch fields and rows without cross-branch permission", () => {
  const fields = [{ field: "name" }, { field: "branch.code" }, { field: "active" }];
  const rows = [
    { field: "name", value: "Unit" },
    { field: "branch.code", value: "NY" },
  ];

  assert.deepEqual(omitBranchFilterFields(fields, true), fields);
  assert.deepEqual(omitBranchFilterRows(rows, true), rows);
  assert.deepEqual(
    omitBranchFilterFields(fields, false).map((field) => field.field),
    ["name", "active"],
  );
  assert.deepEqual(
    omitBranchFilterRows(rows, false).map((row) => row.field),
    ["name"],
  );
});
