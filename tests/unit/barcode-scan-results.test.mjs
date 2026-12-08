import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

function loadScanner(invoices, catalog) {
  const cache = new Map();
  function load(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const mod = { exports: {} };
    cache.set(filename, mod);
    const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    function localRequire(id) {
      if (id === "@/lib/invoices/api/invoices-api") return invoices;
      if (id === "@/lib/labels/api/barcodes-api") return catalog;
      if (id === "@/lib/pickup-delivery-routes/api/route-business-date-api") return {fetchRouteDateGuard: async () => load(path.join(root, "src/lib/pickup-delivery-routes/assignment-policy.ts")).assertAssignableRouteDate};
      if (id.startsWith("@/") || id.startsWith(".")) {
        const target = id.startsWith("@/") ? path.join(root, "src", id.slice(2)) : path.resolve(path.dirname(filename), id);
        if (target.endsWith(".json")) return JSON.parse(fs.readFileSync(target, "utf8"));
        return load(fs.existsSync(`${target}.ts`) ? `${target}.ts` : path.join(target, "index.ts"));
      }
      return require(id);
    }
    new Function("require", "module", "exports", source)(localRequire, mod, mod.exports);
    return mod.exports;
  }
  return load(path.join(root, "src/lib/labels/api/label-updater-api.ts"));
}

const options = {
  changeStatus: true, newStatusId: 3, changeContainer: false, changeRoute: false,
  statusOptions: [{ id: 1, name: "ALM-NY" }, { id: 3, name: "EN TRANSITO" }],
};
const translate = key => key;
const embedded = number => ({
  invoiceId: "invoice", invoiceNumber: "INV-1",
  barcode: { barcodeId: number, number, statusId: 1, statusName: "ALM-NY" },
});
const noCatalog = { fetchBarcodeByNumber: async () => { throw new Error("Not found"); } };

test("rejected invoice updates produce a failed change row with previous values and no applied fields", async () => {
  const api = loadScanner({
    findInvoiceBarcodeByNumber: async number => embedded(number),
  }, { ...noCatalog, updateInvoiceBarcode: async () => { throw new Error("Barcode write rejected"); } });
  const row = await api.applyBarcodeScanUpdate(" LABEL-1 ", options, "Scanner user", translate);
  assert.equal(row.success, false);
  assert.equal(row.barcode, "LABEL-1");
  assert.match(row.message, /Barcode write rejected/);
  assert.equal(row.invoiceNumber, "INV-1");
  assert.equal(row.previousStatus, "ALM-NY");
  assert.equal(row.createdBy, "Scanner user");
  assert.ok(row.id);
  assert.ok(row.dateTime);
  for (const field of ["newStatus", "newContainer", "newRoute"]) {
    assert.equal(row[field], undefined);
  }
});

test("bulk scan retains successful rows and continues after lookup and catalog write failures", async () => {
  const writes = [];
  const savedStatuses = new Map();
  let fail = true;
  const api = loadScanner({
    findInvoiceBarcodeByNumber: async number => {
      if (fail && number === "lookup-fails") throw new Error("Lookup unavailable");
      if (number === "catalog-fails") return null;
      const row = embedded(number);
      const saved = savedStatuses.get(number);
      if (saved) {
        row.barcode.statusId = saved.id;
        row.barcode.statusName = saved.name;
      }
      return row;
    },
  }, {
    updateInvoiceBarcode: async (_id, _barcodeId, patch) => {
      assert.deepEqual(Object.keys(patch).sort(), ["number", "scanDate", "status"]);
      assert.equal(new Date(patch.scanDate).toISOString(), patch.scanDate);
      writes.push(patch.number);
      savedStatuses.set(patch.number, patch.status);
      return { ...patch, id: 0, container: null, route: null, delivery: null };
    },
    fetchBarcodeByNumber: async number => ({ id: 1, number, status: { id: 1, name: "ALM-NY" }, container: null, route: null, delivery: null }),
    updateBarcode: async (id, patch) => {
      if (fail) throw new Error("Update rejected");
      writes.push(patch.number);
      return { ...patch, id, container: null, route: null, delivery: null };
    },
  });
  const numbers = ["first", "lookup-fails", "catalog-fails", "last"];
  const rows = await api.applyBarcodeScanUpdates(numbers, options, "Scanner user", translate);
  assert.deepEqual(rows.map(row => [row.barcode, row.success]), [
    ["first", true], ["lookup-fails", false], ["catalog-fails", false], ["last", true],
  ]);
  assert.deepEqual(writes, ["first", "last"]);
  assert.match(rows[1].message, /Lookup unavailable/);
  assert.match(rows[2].message, /Update rejected/);

  fail = false;
  const retried = await api.applyBarcodeScanUpdates(numbers, options, "Scanner user", translate);
  assert.deepEqual(retried.map(row => row.success), [true, true, true, true]);
  assert.deepEqual(writes, ["first", "last", "lookup-fails", "catalog-fails"]);
});

test("container changes fill Prev container and New container on the change row", async () => {
  const api = loadScanner({
    findInvoiceBarcodeByNumber: async number => ({
      invoiceId: "invoice",
      invoiceNumber: "INV-1",
      barcode: {
        barcodeId: number,
        number,
        statusId: 1,
        statusName: "ALM-NY",
        // Id-only embed used to blank Prev container before resolveContainerLabel.
        containerId: "10",
      },
    }),
  }, {
    ...noCatalog,
    updateInvoiceBarcode: async (_id, _barcodeId, patch) => ({
      id: 1,
      number: patch.number,
      status: { id: 1, name: "ALM-NY" },
      // Response may omit container; scanner must still report the requested new value.
      container: null,
      route: null,
      delivery: null,
      updatedAt: "2099-01-01T12:00:00.000Z",
    }),
  });
  const row = await api.applyBarcodeScanUpdate("LABEL-1", {
    changeStatus: false,
    changeContainer: true,
    newContainerId: "20",
    changeRoute: false,
    statusOptions: options.statusOptions,
    resolveContainerLabel: (id) => (id === "20" ? "NEW-CONT" : id === "10" ? "OLD-CONT" : id),
  }, "Scanner user", translate);
  assert.equal(row.success, true);
  assert.equal(row.previousContainer, "OLD-CONT");
  assert.equal(row.newContainer, "NEW-CONT");
  assert.equal(row.container, "NEW-CONT");
});

test("scanner records rejected past-route and delivered-label assignments as failed rows", async () => {
  for (const delivered of [false, true]) {
    let writes = 0;
    const api = loadScanner({
      findInvoiceBarcodeByNumber: async number => {
        const record = embedded(number);
        if (delivered) {
          record.barcode.statusId = 7;
          record.barcode.statusName = "ENTREGADO";
        }
        return record;
      },
    }, { ...noCatalog, updateInvoiceBarcode: async () => { writes++; } });
    const row = await api.applyBarcodeScanUpdate("LABEL-1", {
      ...options, changeStatus: false, changeRoute: true, newRouteRecordId: "new-route",
      statusOptions: [...options.statusOptions, { id: 7, name: "ENTREGADO" }],
      newRouteDate: delivered ? "2099-01-01" : "2000-01-01",
    }, "Scanner user", translate);
    assert.equal(row.success, false);
    assert.equal(row.barcode, "LABEL-1");
    assert.match(row.message, delivered ? /cannot be reassigned or unassigned/ : /today or later/);
    assert.equal(writes, 0);
  }
});

test("the scanner displays the localized API failure for an invoice-owned barcode", async () => {
  const api = loadScanner({ findInvoiceBarcodeByNumber: async number => embedded(number) }, {
    ...noCatalog,
    updateInvoiceBarcode: async () => {
      throw { isAxiosError: true, response: { status: 409, data: {
        success: false, message: "DELIVERED_ROUTE_LOCKED",
        error: "DELIVERED_ROUTE_LOCKED. Suggested solution: Review the current record.",
      } } };
    },
  });
  const messages = require("../../src/locales/es/labels.json").apiErrors;
  const row = await api.applyBarcodeScanUpdate("LABEL-1", options, "Scanner user",
    key => messages[key.replace(/^labels\.apiErrors\./, "")] ?? key);
  assert.equal(row.success, false);
  assert.equal(row.message, messages.deliveredRouteLocked);
  assert.equal(row.newStatus, undefined);
});
