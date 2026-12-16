import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

function loadTypes() {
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
        const resolved = fs.existsSync(`${target}.ts`)
          ? `${target}.ts`
          : fs.existsSync(target)
            ? target
            : path.join(target, "index.ts");
        return load(resolved);
      }
      return require(specifier);
    }
    new Function("require", "module", "exports", source)(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }
  return load(path.join(root, "src/lib/customers/types.ts"));
}

const {
  createEmptyCustomerCoreAddress,
  resolveCustomerAddressEditIndex,
} = loadTypes();

function address(overrides = {}) {
  return {
    ...createEmptyCustomerCoreAddress("US", false),
    address1: "123 Main St",
    city: "Bronx",
    state: "NY",
    zipcode: "10451",
    country: "US",
    ...overrides,
  };
}

test("resolveCustomerAddressEditIndex matches by id first", () => {
  const book = [
    address({ id: "a1", address1: "1 Other St", isPrimary: true }),
    address({ id: "a2", address1: "2 Target St" }),
  ];
  assert.equal(
    resolveCustomerAddressEditIndex(book, address({ id: "a2", address1: "stale text" })),
    1,
  );
});

test("resolveCustomerAddressEditIndex matches full duplicate key including country", () => {
  const book = [address({ id: "a1", isPrimary: true }), address({ id: "a2", address1: "9 Side St" })];
  assert.equal(resolveCustomerAddressEditIndex(book, address({ address1: "123 Main St" })), 0);
});

test("resolveCustomerAddressEditIndex rematches when country differs (appointment snapshot)", () => {
  const book = [address({ id: "a1", country: "US", isPrimary: true })];
  const snapshot = address({ country: "", id: undefined });
  assert.equal(resolveCustomerAddressEditIndex(book, snapshot), 0);
});

test("resolveCustomerAddressEditIndex falls back to primary when snapshot is unknown", () => {
  const book = [
    address({ id: "a1", address1: "1 Other St", isPrimary: false }),
    address({ id: "a2", address1: "2 Primary St", isPrimary: true }),
  ];
  const snapshot = address({ address1: "99 Ghost Ave", city: "Queens", zipcode: "11101" });
  assert.equal(resolveCustomerAddressEditIndex(book, snapshot), 1);
});

test("resolveCustomerAddressEditIndex returns -1 for an empty book", () => {
  assert.equal(resolveCustomerAddressEditIndex([], address()), -1);
});
