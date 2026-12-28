import assert from "node:assert/strict";
import test from "node:test";

import { buildManagerInvoiceFilters, getManagerBarcodes, updateManagerSelection } from "../../src/lib/barcodes/manager.ts";

test("manager builds exact invoice searches and typed invoice filters", () => {
  assert.deepEqual(buildManagerInvoiceFilters({
    numbers: " R-100, R-103, R-100 , ",
    numberFrom: " R-099 ",
    numberTo: "R-105",
    container: "14",
    dailyRoute: "aaaaaaaaaaaaaaaaaaaaaaaa",
    paidStatus: "OPEN",
    date: "",
    dateFrom: "2026-12-01",
    dateTo: "2026-12-16",
  }), [
    { field: "number", operator: "in", value: ["R-100", "R-103"] },
    { field: "container.id", operator: "eq", value: 14 },
    { field: "number", operator: "gte", value: "R-099" },
    { field: "number", operator: "lte", value: "R-105" },
    { field: "dailyRoute.id", operator: "eq", value: "aaaaaaaaaaaaaaaaaaaaaaaa" },
    { field: "paidStatus", operator: "eq", value: "OPEN" },
    { field: "date", operator: "gte", value: "2026-12-01" },
    { field: "date", operator: "lte", value: "2026-12-16" },
  ]);
  assert.deepEqual(buildManagerInvoiceFilters({
    numbers: "", numberFrom: "", numberTo: "", container: "", dailyRoute: "",
    paidStatus: "", date: "2026-12-16", dateFrom: "", dateTo: "",
  }), [{ field: "date", operator: "eq", value: "2026-12-16" }]);
});

test("manager keeps legacy piece sequences separate and preserves an explicit piece container", () => {
  const [first, second] = getManagerBarcodes(["A", "B"].map((invoiceNumber) => ({
    invoiceId: invoiceNumber,
    invoiceNumber,
    containerId: "8",
    containerName: "Invoice container",
    lineItems: [{
      itemName: "Box",
      barcodes: [{
        barcodeId: "000000000000000000000000",
        number: "LEGACY-001",
        packageSequence: 1,
        ...(invoiceNumber === "B" ? { containerId: "12" } : {}),
      }],
    }],
  })));
  assert.notEqual(first.key, second.key);
  assert.equal(first.barcodeId, undefined);
  assert.equal(first.id, 0);
  assert.deepEqual(first.container, { id: 8, name: "Invoice container" });
  assert.deepEqual(second.container, { id: 12, name: "" });
  assert.deepEqual(updateManagerSelection([first.key], [first.key, second.key], true), [first.key, second.key]);
  assert.deepEqual(updateManagerSelection([first.key, second.key], [first.key], false), [second.key]);
});
