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

const codes = {
  BARCODE_NOT_FOUND: "notFound",
  BARCODE_ID_REQUIRED: "idRequired",
  BARCODE_STATUS_INVALID: "statusInvalid",
  BARCODE_CONTAINER_INVALID: "containerInvalid",
  BARCODE_DELIVERY_WORKFLOW: "deliveryWorkflow",
  ASSIGNED_ROUTE_STATUS_LOCKED: "assignedRouteStatusLocked",
  DEFAULT_LABEL_STATUS_REQUIRED: "defaultLabelStatusRequired",
  ROUTE_WORKFLOW_STATUS_MISSING: "routeWorkflowStatusMissing",
  SHARED_TRIP_MOVE_REQUIRED: "sharedTripMoveRequired",
  DELIVERY_ASSIGNMENT_INVALID: "deliveryAssignmentInvalid",
  BARCODE_LOGISTICS_CONFLICT: "logisticsConflict",
  DELIVERED_ROUTE_LOCKED: "deliveredRouteLocked",
  DAILY_ROUTE_PAST: "dailyRoutePast",
  DAILY_ROUTE_INVALID: "dailyRouteInvalid",
};

for (const language of ["en", "es"]) {
  test(`all barcode write codes resolve in ${language} for HTTP and bulk errors`, () => {
    const { localizeBarcodeWriteError, mapBarcodeLogisticsErrorMessage } = loadMapper();
    const messages = require(`../../src/locales/${language}/labels.json`).apiErrors;
    const t = key => messages[key.replace(/^labels\.apiErrors\./, "")] ?? key;
    for (const [code, key] of Object.entries(codes)) {
      assert.ok(messages[key]);
      const data = { success: false, message: code, error: "Additional server detail" };
      assert.equal(localizeBarcodeWriteError({ isAxiosError: true, response: { status: 409, data } }, t), messages[key]);
      assert.equal(mapBarcodeLogisticsErrorMessage(`${code}. Suggested solution: Review the request.`, t), messages[key]);
    }
  });
}

test("unknown and transport errors retain their ordinary error handling", () => {
  const { localizeBarcodeWriteError, mapBarcodeLogisticsErrorMessage } = loadMapper();
  const unknown = "Other business error. Suggested solution: Retry later.";
  assert.equal(mapBarcodeLogisticsErrorMessage(unknown), unknown);
  assert.equal(mapBarcodeLogisticsErrorMessage("constructor"), "constructor");
  for (const status of [401, 403, 412, 503]) {
    assert.equal(localizeBarcodeWriteError({
      isAxiosError: true, response: { status, data: { message: "BARCODE_NOT_FOUND" } },
    }, key => `translated:${key}`), undefined);
  }
});
