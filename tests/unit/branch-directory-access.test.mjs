import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

function load(relative) {
  const filename = path.isAbsolute(relative) ? relative : path.join(root, relative);
  const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const loadedModule = { exports: {} };
  function localRequire(id) {
    if (id.startsWith("@/") || id.startsWith(".")) {
      const file = id.startsWith("@/")
        ? path.join(root, "src", id.slice(2))
        : path.resolve(path.dirname(filename), id);
      return load(fs.existsSync(file + ".ts") ? file + ".ts" : path.join(file, "index.ts"));
    }
    return require(id);
  }
  new Function("require", "module", "exports", source)(localRequire, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

const { PERMISSIONS } = load("src/lib/auth/permissions.ts");
const { hasCrossBranchDirectoryAccess } = load(
  "src/lib/branches/branch-directory-access.ts",
);

const unlocks = [
  PERMISSIONS.branchesList,
  PERMISSIONS.branchesView,
  PERMISSIONS.branchesCreate,
  PERMISSIONS.branchesUpdate,
  PERMISSIONS.branchesDelete,
];

for (const unlock of unlocks) {
  test(`${unlock.name} unlocks cross-branch directories`, () => {
    const hasPermission = (name, resourceType) =>
      name === unlock.name && resourceType === unlock.resourceType;

    assert.equal(hasCrossBranchDirectoryAccess(hasPermission), true);
  });
}

test("unrelated grants keep branch directories on the actor's branch", () => {
  const hasPermission = (name, resourceType) =>
    name === PERMISSIONS.employeesView.name &&
    resourceType === PERMISSIONS.employeesView.resourceType;

  assert.equal(hasCrossBranchDirectoryAccess(hasPermission), false);
});
