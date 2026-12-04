import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

function loader(boundaries = {}) {
  const cache = new Map();
  function load(relative) {
    const filename = path.isAbsolute(relative) ? relative : path.join(root, relative);
    if (cache.has(filename)) return cache.get(filename).exports;
    const loaded = { exports: {} };
    cache.set(filename, loaded);
    const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    function localRequire(id) {
      if (id in boundaries) return boundaries[id];
      if (id.startsWith("@/") || id.startsWith(".")) {
        const file = id.startsWith("@/")
          ? path.join(root, "src", id.slice(2))
          : path.resolve(path.dirname(filename), id);
        const candidates = [`${file}.ts`, `${file}.tsx`, file];
        const match = candidates.find((candidate) => fs.existsSync(candidate));
        if (!match) throw new Error(`Unable to resolve ${id}`);
        return load(match);
      }
      return require(id);
    }
    new Function("require", "module", "exports", source)(localRequire, loaded, loaded.exports);
    return loaded.exports;
  }
  return load;
}

const display = loader()("src/lib/complaints/display.ts");

test("complainant label prefers customer name then free-text name", () => {
  assert.equal(
    display.complaintComplainantLabel({
      complainantCustomerName: "Ada",
      complainantName: "Ignored",
    }),
    "Ada"
  );
  assert.equal(
    display.complaintComplainantLabel({
      complainantName: "Walk-in",
    }),
    "Walk-in"
  );
});

test("open status helper treats only open as open", () => {
  assert.equal(display.complaintIsOpen({ status: "open" }), true);
  assert.equal(display.complaintIsOpen({ status: "closed" }), false);
});

test("locale catalogs share complaint validation and related keys", () => {
  const en = JSON.parse(fs.readFileSync(path.join(root, "src/locales/en/complaints.json"), "utf8"));
  const es = JSON.parse(fs.readFileSync(path.join(root, "src/locales/es/complaints.json"), "utf8"));
  for (const key of [
    ["form", "validation", "subjectRequired"],
    ["form", "validation", "resolutionRequired"],
    ["related", "new"],
    ["detail", "historyBlocked"],
  ]) {
    let enNode = en;
    let esNode = es;
    for (const part of key) {
      enNode = enNode[part];
      esNode = esNode[part];
    }
    assert.equal(typeof enNode, "string");
    assert.equal(typeof esNode, "string");
  }
});
