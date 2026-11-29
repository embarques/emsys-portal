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

test("loan permissions use dedicated grants with journal aliases", () => {
  const { PERMISSIONS, permissionIsGranted, permissionKey } = load("src/lib/auth/permissions.ts");

  assert.equal(PERMISSIONS.loansList.name, "canListLoan");
  assert.equal(PERMISSIONS.loansPay.name, "canPayLoan");
  assert.equal(PERMISSIONS.loansDecrease.name, "canDecreaseLoan");

  assert.equal(
    permissionIsGranted(PERMISSIONS.loansList, new Set([permissionKey(PERMISSIONS.loansList)])),
    true,
  );
  assert.equal(
    permissionIsGranted(PERMISSIONS.loansList, new Set(["journal:canviewjournal"])),
    true,
    "legacy journal view still lists loans before seed",
  );
  assert.equal(
    permissionIsGranted(PERMISSIONS.loansList, new Set(["income:canviewincome"])),
    false,
    "income view alone does not satisfy the API journal fallback",
  );
  assert.equal(
    permissionIsGranted(PERMISSIONS.loansPay, new Set(["journal:cancreatejournal"])),
    true,
    "legacy journal create still pays loans before seed",
  );
  assert.equal(
    permissionIsGranted(PERMISSIONS.loansPay, new Set([permissionKey(PERMISSIONS.loansCreate)])),
    false,
    "create loan does not imply pay loan",
  );
  assert.equal(
    permissionIsGranted(PERMISSIONS.loansDecrease, new Set([permissionKey(PERMISSIONS.loansPay)])),
    false,
    "pay loan does not imply decrease",
  );
});
