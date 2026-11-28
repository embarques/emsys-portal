import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

function loadMapper() {
  const filename = path.join(root, "src/lib/labels/barcode-api-error.ts");
  const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  function localRequire(id) {
    if (id === "@/lib/i18n/translate-current") {
      return { translateCurrent: (key) => key };
    }
    if (id === "@/lib/feedback/messages") return {};
    return require(id);
  }
  new Function("require", "module", "exports", source)(localRequire, mod, mod.exports);
  return mod.exports;
}

test("maps barcode logistics codes and legacy English to i18n keys", () => {
  const { mapBarcodeLogisticsErrorMessage } = loadMapper();
  const t = (key) => `ES:${key}`;

  assert.equal(
    mapBarcodeLogisticsErrorMessage("DELIVERED_ROUTE_LOCKED", t),
    "ES:labels.apiErrors.deliveredRouteLocked",
  );
  assert.equal(
    mapBarcodeLogisticsErrorMessage(
      "a delivered barcode must retain its daily route and delivered status",
      t,
    ),
    "ES:labels.apiErrors.deliveredRouteLocked",
  );
  assert.equal(
    mapBarcodeLogisticsErrorMessage("BARCODE_NOT_FOUND", t),
    "ES:labels.apiErrors.notFound",
  );
  assert.equal(mapBarcodeLogisticsErrorMessage("something else", t), "something else");
});
