import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

function load(relative) {
  const filename = path.join(root, relative);
  const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const loadedModule = { exports: {} };
  function localRequire(specifier) {
    if (specifier.startsWith("@/") || specifier.startsWith(".")) {
      const target = specifier.startsWith("@/")
        ? path.join(root, "src", specifier.slice(2))
        : path.resolve(path.dirname(filename), specifier);
      const resolved = [target, `${target}.ts`, path.join(target, "index.ts")].find(
        (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
      );
      return load(path.relative(root, resolved));
    }
    return require(specifier);
  }
  new Function("require", "module", "exports", source)(localRequire, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

const {
  isRouteZipCode,
  isRouteZipRange,
  isRouteZipEntry,
  splitPredefinedRouteEntries,
} = load("src/lib/orders/predefined-route-filter.ts");

test("classifies exact ZIP, ZIP+4, and inclusive ZIP ranges", () => {
  assert.equal(isRouteZipCode("10001"), true);
  assert.equal(isRouteZipCode("10001-1234"), true);
  assert.equal(isRouteZipCode("10001-10040"), false);
  assert.equal(isRouteZipRange("10001-10040"), true);
  assert.equal(isRouteZipRange("10040-10001"), false);
  assert.equal(isRouteZipRange("10001-1234"), false);
  assert.equal(isRouteZipEntry("10001-10040"), true);
});

test("splitPredefinedRouteEntries keeps cities case text and separates ZIPs/ranges", () => {
  const split = splitPredefinedRouteEntries("Queens, 11101, 10001-10040, QUEENS, 11101");
  assert.deepEqual(split.cities, ["Queens"]);
  assert.deepEqual(split.zips, ["11101"]);
  assert.deepEqual(split.zipRanges, ["10001-10040"]);
});
