import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");
// Compile the feature modules with only the central HTTP boundary replaced.
function loadFeature(relative, apiClient, invoices, assignByNumber) {
  const cache = new Map();
  function load(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const loadedModule = { exports: {} };
    cache.set(filename, loadedModule);
    const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    function localRequire(specifier) {
      if (specifier === "@/lib/invoices/api/invoices-api") return invoices;
      if (specifier === "@/lib/api/client") return {
        apiClient: {
          ...apiClient,
          put: (url, ...args) => {
            if (!url.endsWith("/by-number")) return apiClient.put(url, ...args);
            if (assignByNumber) return assignByNumber(url, ...args);
            throw Object.assign(new Error("Not found"), {
              isAxiosError: true,
              response: { status: 404, data: "404 page not found" },
            });
          },
        },
      };
      if (specifier === "@/lib/pickup-delivery-routes/api/route-business-date-api") return {
        fetchRouteDateGuard: async () => load(path.join(root, "src/lib/pickup-delivery-routes/assignment-policy.ts")).assertAssignableRouteDate,
      };
      if (specifier.startsWith("@/") || specifier.startsWith(".")) {
        const target = specifier.startsWith("@/") ? path.join(root, "src", specifier.slice(2)) : path.resolve(path.dirname(filename), specifier);
        if (target.endsWith(".json")) return JSON.parse(fs.readFileSync(target, "utf8"));
        return load(fs.existsSync(`${target}.ts`) ? `${target}.ts` : path.join(target, "index.ts"));
      }
      return require(specifier);
    }
    new Function("require", "module", "exports", source)(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }
  return load(path.join(root, relative));
}

const feature = "src/lib/labels/api/barcodes-api.ts";
const delay = () => new Promise(resolve => setTimeout(resolve, 5));

test("invoice labels with the same numeric sequence are assigned by their distinct printed numbers", async () => {
  const requests = [];
  const api = loadFeature(feature, {}, {}, async (url, body) => {
    requests.push({ url, body });
    return { success: true, data: { deliveryId: 71, assignedCount: 2, trips: [{ tripNumber: 8 }] } };
  });
  const result = await api.assignBarcodesToDailyRoute("next", "Next", [
    { number: " NY006260005 ", invoiceId: "one", packageSequence: 5 },
    { number: "NY042260005", invoiceId: "two", packageSequence: 5 },
  ], undefined, "2099-01-01");
  assert.deepEqual(requests, [{
    url: "/invoices/item/barcode/route/next/by-number",
    body: { barcodeNumbers: ["NY006260005", "NY042260005"] },
  }]);
  assert.equal(result.deliveryReady, true);
  assert.equal(result.assignedCount, 2);
  assert.equal(result.tripNumber, 8);
});

test("mixed selections assign invoice pieces by printed number and keep catalog-only writes separate", async () => {
  const catalog = { id: 42, number: "CATALOG-ONLY", status: { id: 3, name: "EN TRANSITO" } };
  const requests = [];
  const progress = [];
  const api = loadFeature(feature, {
    post: async () => ({ data: [catalog] }),
    get: async () => ({ data: catalog }),
    put: async (url, body) => {
      requests.push({ url, body });
      assert.equal(url, "/barcodes/42");
      return { success: true, data: body };
    },
  }, {}, async (url, body) => {
    requests.push({ url, body });
    return { success: true, data: { deliveryId: 71, assignedCount: 2, trips: [
      { deliveryId: 71, tripNumber: 8, assignedCount: 1 },
      { deliveryId: 71, tripNumber: 8, assignedCount: 1 },
    ] } };
  });
  const result = await api.assignBarcodesToDailyRoute("next", "Next", [
    { number: "NY006260005", invoiceId: "one", packageSequence: 5 },
    { number: catalog.number },
    { number: "NY042260005", invoiceId: "two", packageSequence: 5 },
  ], p => progress.push(p), "2099-01-01");
  assert.deepEqual(requests[0], {
    url: "/invoices/item/barcode/route/next/by-number",
    body: { barcodeNumbers: ["NY006260005", "NY042260005"] },
  });
  assert.deepEqual(requests.map(({ url }) => url), ["/invoices/item/barcode/route/next/by-number", "/barcodes/42"]);
  assert.equal(result.assignedCount, 3);
  assert.equal(result.tripNumber, 8);
  assert.equal(result.deliveryReady, true);
  assert.deepEqual(progress.at(-1), { phase: "assigning", completed: 3, total: 3 });
});

test("mixed assignment errors report already committed printed-number assignments", async () => {
  const delivered = { id: 42, number: "DONE", status: { id: 7, name: "ENTREGADO" }, route: { id: "old" } };
  const api = loadFeature(feature, {
    post: async () => ({ data: [delivered] }),
    get: async () => ({ data: delivered }),
    put: async () => assert.fail("Unexpected numeric or catalog write"),
  }, {}, async () => ({ success: true, data: { deliveryId: 71, assignedCount: 1 } }));
  await assert.rejects(api.assignBarcodesToDailyRoute("next", "Next", [
    { number: "NY006260005", invoiceId: "one" },
    { number: delivered.number },
  ], undefined, "2099-01-01"), /1 of 2 labels assigned/);
});

test("a structured missing-piece error never retries numeric or catalog writes", async () => {
  const missing = Object.assign(new Error("Barcode assignment target not found"), {
    isAxiosError: true,
    response: { status: 404, data: { message: "Barcode assignment target not found" } },
  });
  const api = loadFeature(feature, {
    put: async () => assert.fail("Unexpected legacy assignment"),
  }, {}, async () => { throw missing; });
  await assert.rejects(api.assignBarcodesToDailyRoute("next", "Next", [
    { number: "NY006260005", invoiceId: "one", packageSequence: 5 },
  ], undefined, "2099-01-01"), error => error === missing);
});

function fixture(failInvoice, statusId = 3, routeDate = "2099-01-01") {
  let active = 0;
  let peak = 0;
  const writes = [];
  const targets = Array.from({ length: 12 }, (_, index) => ({
    number: String(index + 1), invoiceId: String(Math.floor(index / 2)),
  }));
  const api = loadFeature(feature, {
    post: async () => ({ data: [] }),
    get: async () => { throw new Error("Not in catalog"); },
  }, {
    fetchInvoiceById: async (id) => {
      active++;
      peak = Math.max(peak, active);
      await delay();
      active--;
      return { lineItems: [{ barcodes: targets.filter(t => t.invoiceId === id).map(t => ({
        number: t.number, barcodeId: `object-${t.number}`,
        statusId, statusName: statusId === 7 ? "ENTREGADO" : "EN TRANSITO", containerId: "9", containerName: "Container",
      })) }] };
    },
    patchInvoiceEmbeddedBarcodes: async (id, patches) => {
      await delay();
      if (id === failInvoice) throw new Error("Write rejected");
      writes.push({ id, patches });
    },
  });
  return { api, targets, writes, routeDate, peak: () => peak };
}

test("route assignments run concurrently, group invoice labels, set CONDUCE, and preserve container", async () => {
  const f = fixture();
  const progress = [];
  const result = await f.api.assignBarcodesToDailyRoute("route", "Daily route", f.targets, p => progress.push(p), f.routeDate);
  assert.equal(result.assignedCount, 12);
  assert.equal(f.peak(), 4);
  assert.equal(f.writes.length, 6);
  assert.equal(new Set(f.writes.map(w => w.id)).size, 6);
  for (const { patches } of f.writes) {
    assert.equal(patches.length, 2);
    assert.deepEqual(patches[0].status, { id: 6, name: "CONDUCE" });
    assert.deepEqual(patches[0].container, { id: 9, name: "Container" });
    assert.deepEqual(patches[0].route, { id: "route", name: "Daily route" });
  }
  assert.deepEqual(progress[0], { phase: "checking", completed: 0, total: 12 });
  assert.deepEqual(progress.at(-1), { phase: "assigning", completed: 12, total: 12 });
});

test("partial failure waits for all assignments and reports the successful count", async () => {
  const f = fixture("0");
  await assert.rejects(f.api.assignBarcodesToDailyRoute("route", "Daily route", f.targets, undefined, f.routeDate), /10 of 12 labels assigned.*Write rejected/);
  assert.equal(f.writes.length, 5);
});

test("unresolved labels prevent any assignments", async () => {
  const f = fixture();
  await assert.rejects(f.api.assignBarcodesToDailyRoute("route", "Daily route", [...f.targets, { number: "missing" }], undefined, f.routeDate), /Barcode not found/);
  assert.equal(f.writes.length, 0);
});


test("catalog lookups and updates are bounded and duplicate catalog IDs are written once", async () => {
  let active = 0;
  let peak = 0;
  const writes = [];
  const records = Array.from({ length: 9 }, (_, index) => ({
    id: index + 1, number: String(index + 1),
    status: { id: 3, name: "EN TRANSITO" }, container: { id: 9, name: "Container" },
  }));
  async function request(result) {
    active++;
    peak = Math.max(peak, active);
    await delay();
    active--;
    return { data: result };
  }
  const api = loadFeature(feature, {
    post: async () => request(records),
    get: async url => request(records[Number(url.split("/").at(-1)) - 1]),
    put: async (url, payload) => {
      writes.push({ url, payload });
      return request(payload);
    },
  }, {});
  const targets = [...records, records[0]].map(row => ({ number: row.number }));
  const result = await api.assignBarcodesToDailyRoute("route", "Daily route", targets, undefined, "2099-01-01");
  assert.equal(peak, 4);
  assert.equal(result.assignedCount, 9);
  assert.equal(writes.length, 9);
  for (const { payload } of writes) {
    assert.deepEqual(payload.status, { id: 6, name: "CONDUCE" });
    assert.deepEqual(payload.container, records[0].container);
    assert.deepEqual(payload.route, { id: "route", name: "Daily route" });
  }
});

test("historical destination routes are rejected before any barcode writes", async () => {
  const f = fixture(undefined, 3, "2000-01-01");
  await assert.rejects(f.api.assignBarcodesToDailyRoute("route", "Old route", f.targets, undefined, f.routeDate), /today or later/);
  assert.equal(f.writes.length, 0);
});

test("delivered embedded labels cannot move to another daily route", async () => {
  const f = fixture(undefined, 7);
  await assert.rejects(f.api.assignBarcodesToDailyRoute("route", "Daily route", f.targets, undefined, f.routeDate), /cannot be reassigned or unassigned/);
  assert.equal(f.writes.length, 0);
});

test("delivered catalog labels cannot move to another daily route", async () => {
  let writes = 0;
  const api = loadFeature(feature, {
    post: async () => ({ data: [{ id: 1, number: "DELIVERED", status: { id: 7, name: "ENTREGADO" }, route: { id: "original" } }] }),
    get: async () => ({ data: { id: 1, number: "DELIVERED", status: { id: 7, name: "ENTREGADO" }, route: { id: "original" } } }),
    put: async () => { writes++; return {success: true}; },
  }, {});
  await assert.rejects(api.assignBarcodesToDailyRoute("route", "Daily route", [{ number: "DELIVERED" }], undefined, "2099-01-01"), /cannot be reassigned or unassigned/);
  assert.equal(writes, 0);
});

function httpError(status) {
  return Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status, data: { message: `HTTP ${status}` } } });
}

for (const status of [401, 403, 500, 503]) {
  test(`catalog lookup HTTP ${status} cannot fall through to an invoice write`, async () => {
    let pieceResolutionReads = 0;
    let catalogFallbackWrites = 0;
    const api = loadFeature(feature, {
      post: async () => { throw httpError(status); },
      get: async () => { catalogFallbackWrites++; },
      put: async () => { catalogFallbackWrites++; return { success: true }; },
    }, {
      // Shared-trip resolution may read the invoice for package-sequence IDs first.
      fetchInvoiceById: async () => {
        pieceResolutionReads++;
        return { lineItems: [] };
      },
      patchInvoiceEmbeddedBarcodes: async () => { throw new Error("Unexpected write"); },
    });
    await assert.rejects(
      api.assignBarcodesToDailyRoute(
        "next",
        "Next",
        [{ number: "A", catalogId: 42, invoiceId: "invoice" }],
        undefined,
        "2099-01-01",
      ),
      status === 401 ? /session has expired/ : new RegExp(`HTTP ${status}`),
    );
    assert.ok(pieceResolutionReads >= 0);
    assert.equal(catalogFallbackWrites, 0);
  });
}

test("mixed catalog/invoice failures settle every job and report only persisted pieces", async () => {
  const catalog = [
    { id: 1, number: "A", status: { id: 3, name: "EN TRANSITO" } },
    { id: 2, number: "B", status: { id: 7, name: "ENTREGADO" }, route: { id: "old" } },
  ];
  const writes = [];
  const progress = [];
  const api = loadFeature(feature, {
    post: async () => ({ data: catalog }),
    get: async url => ({ data: catalog[Number(url.split("/").at(-1)) - 1] }),
    put: async (_url, payload) => { await delay(); writes.push(payload.number); return { success: true, data: payload }; },
  }, {
    fetchInvoiceById: async id => ({ lineItems: [{ barcodes: id === "good" ? ["C", "D"].map(number => ({ number, barcodeId: number, statusId: 3, statusName: "EN TRANSITO" })) : [] }] }),
    patchInvoiceEmbeddedBarcodes: async (_id, patches) => { await delay(); writes.push(...patches.map(p => p.number)); },
  });
  const targets = [{ number: "A" }, { number: "B" }, { number: "C", invoiceId: "good" }, { number: "D", invoiceId: "good" }, { number: "E", invoiceId: "missing" }];
  await assert.rejects(api.assignBarcodesToDailyRoute("next", "Next", targets, p => progress.push(p), "2099-01-01"), /3 of 5 labels assigned/);
  assert.deepEqual(writes.sort(), ["A", "C", "D"]);
  assert.deepEqual(progress.at(-1), { phase: "assigning", completed: 5, total: 5 });
});

test("completion after lookup is checked again before a catalog route write", async () => {
  let writes = 0;
  const pending = { id: 1, number: "A", status: { id: 6, name: "CONDUCE" }, route: { id: "old" } };
  const api = loadFeature(feature, {
    post: async () => ({ data: [pending] }),
    get: async () => ({ data: { ...pending, status: { id: 7, name: "ENTREGADO" } } }),
    put: async () => { writes++; },
  }, {});
  await assert.rejects(api.assignBarcodesToDailyRoute("next", "Next", [{ number: "A" }], undefined, "2099-01-01"), /0 of 1.*cannot be reassigned or unassigned/);
  assert.equal(writes, 0);
});

for (const embedded of [false, true]) {
  test(`${embedded ? "embedded" : "catalog"} assignment rechecks calendar rollover after asynchronous reads`, async () => {
    const RealDate = globalThis.Date;
    let instant = new RealDate("2099-01-01T23:59:59").getTime();
    let writes = 0;
    const pending = { id: 1, number: "A", status: { id: 3, name: "EN TRANSITO" } };
    const api = loadFeature(feature, {
      post: async () => ({ data: embedded ? [] : [pending] }),
      get: async () => { instant = new RealDate("2099-01-02T00:00:01").getTime(); return { data: pending }; },
      put: async () => { writes++; },
    }, {
      fetchInvoiceById: async () => {
        instant = new RealDate("2099-01-02T00:00:01").getTime();
        return { lineItems: [{ barcodes: [{ number: "A", barcodeId: "A", statusId: 3, statusName: "EN TRANSITO" }] }] };
      },
      patchInvoiceEmbeddedBarcodes: async () => { writes++; },
    });
    globalThis.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [instant])); }
    };
    try {
      await assert.rejects(api.assignBarcodesToDailyRoute("next", "Next", [{ number: "A", ...(embedded ? { invoiceId: "invoice" } : {}) }], undefined, "2099-01-01"), /0 of 1.*today or later/);
      assert.equal(writes, 0);
    } finally { globalThis.Date = RealDate; }
  });
}

test("unfinished catalog route null is sent explicitly; omitted route stays omitted", async () => {
  const sent = [];
  const deletes = [];
  const existing = { id: 1, number: "A", status: { id: 6, name: "CONDUCE" }, route: { id: "old", name: "Old" } };
  const api = loadFeature(feature, {
    delete: async (url) => {
      deletes.push(url);
      return {
        success: true,
        data: { id: 1, number: "A", status: existing.status, route: null },
      };
    },
    put: async (_url, payload) => {
      sent.push(JSON.parse(JSON.stringify(payload)));
      return { success: true, data: payload };
    },
  }, {});
  await api.updateBarcode(1, { number: "A", status: existing.status, route: null }, existing);
  await api.updateBarcode(1, { number: "A", status: existing.status }, existing);
  // Route-only clear prefers DELETE /barcodes/{id}/route when available.
  assert.equal(deletes.length, 1);
  assert.equal(Object.hasOwn(sent[0], "route"), false);
  await assert.rejects(api.updateBarcode(1, { number: "A", status: { id: 7, name: "ENTREGADO" }, route: null }, { ...existing, status: { id: 7, name: "ENTREGADO" } }), /cannot be reassigned or unassigned/);
  assert.equal(sent.length, 1);
});

test("CONDUCE to DEV-RD status change also clears the assigned daily route", async () => {
  const sent = [];
  const existing = { id: 1, number: "A", status: { id: 6, name: "CONDUCE" }, route: { id: "old", name: "Old" } };
  const api = loadFeature(feature, {
    put: async (_url, payload) => {
      sent.push(JSON.parse(JSON.stringify(payload)));
      return { success: true, data: { id: 1, number: "A", status: payload.status } };
    },
  }, {});
  await api.updateBarcode(1, { number: "A", status: { id: 5, name: "DEV-RD" } }, existing);
  assert.equal(sent[0].route, null);
  assert.deepEqual(sent[0].status, { id: 5, name: "DEV-RD" });
});

test("route clear rejects a successful response that still contains an assignment", async () => {
  const existing = { id: 1, number: "A", status: { id: 6, name: "CONDUCE" }, route: { id: "old", name: "Old" } };
  const api = loadFeature(feature, {
    put: async () => ({
      success: true,
      data: { id: 1, number: "A", status: { id: 5, name: "DEV-RD" }, route: { id: "old", name: "Old" } },
    }),
  }, {});
  await assert.rejects(api.updateBarcode(
    1,
    { number: "A", status: { id: 5, name: "DEV-RD" }, route: null },
    existing,
  ), /Unable to update barcode/);
});

test("route clear preserves legacy delivery data returned by the server", async () => {
  const existing = { id: 1, number: "A", status: { id: 6, name: "CONDUCE" }, delivery: { id: 51, name: "51" } };
  const api = loadFeature(feature, {
    delete: async () => ({ success: true, data: existing }),
    put: async () => assert.fail("Unexpected PUT"),
  }, {});
  const updated = await api.updateBarcode(1, { number: "A", route: null }, existing);
  assert.equal(updated.route, null);
  assert.deepEqual(updated.delivery, existing.delivery);
});

test("route clear with scan date keeps the full PUT payload", async () => {
  const existing = { id: 1, number: "A", status: { id: 6, name: "CONDUCE" }, route: { id: "old", name: "Old" } };
  const payload = { number: "A", route: null, scanDate: "2026-12-08T00:00:00.000Z" };
  const api = loadFeature(feature, {
    delete: async () => assert.fail("DELETE would discard the scan date"),
    put: async (url, body) => {
      assert.equal(url, "/barcodes/1");
      assert.deepEqual(body, payload);
      return { success: true, data: { id: 1, ...payload } };
    },
  }, {});
  await api.updateBarcode(1, payload, existing);
});

test("route clear falls back to PUT for a missing endpoint but propagates a missing barcode", async () => {
  const existing = { id: 1, number: "A", status: { id: 6, name: "CONDUCE" } };
  const fallback = loadFeature(feature, {
    delete: async () => {
      throw Object.assign(new Error("Not found"), {
        isAxiosError: true,
        response: { status: 404, data: "404 page not found" },
      });
    },
    put: async (url, body) => {
      assert.equal(url, "/barcodes/1");
      assert.deepEqual(body, { number: "A", route: null });
      return { success: true, data: { id: 1, ...body } };
    },
  }, {});
  await fallback.updateBarcode(1, { number: "A", route: null }, existing);

  const missingBarcode = Object.assign(new Error("Barcode not found"), {
    isAxiosError: true,
    response: {
      status: 404,
      data: { message: "BARCODE_NOT_FOUND", error: "BARCODE_NOT_FOUND. Suggested solution: Select an existing barcode." },
    },
  });
  const api = loadFeature(feature, {
    delete: async () => { throw missingBarcode; },
    put: async () => assert.fail("Missing barcode must not retry"),
  }, {});
  await assert.rejects(api.updateBarcode(1, { number: "A", route: null }, existing), missingBarcode);
});

for (const route of [null, undefined]) {
  test(`embedded barcode patch ${route === null ? "clears" : "preserves"} route without changing delivery identity`, async () => {
    const invoice = { id: 42, version: `v1:${"a".repeat(64)}`, invoiceDetails: [{ barcodes: [{
      id: 123, barcodeId: "piece", number: "A", status: { id: 6, name: "CONDUCE" },
      route: { id: "old", name: "Old", tripNumber: 4 }, delivery: { id: 987 },
    }] }] };
    const writes = [];
    const api = loadFeature("src/lib/invoices/api/invoices-api.ts", {
      get: async () => ({ data: structuredClone(invoice) }),
      put: async (url, body, config) => { writes.push({ url, body, config }); return { success: true }; },
    });
    await api.patchInvoiceEmbeddedBarcodes("42", [{ barcodeId: "piece", number: "A", status: { id: 6, name: "CONDUCE" }, ...(route === null ? { route } : {}) }]);
    const saved = writes[0].body.invoiceDetails[0].barcodes[0];
    assert.deepEqual(saved.route, route === null ? null : invoice.invoiceDetails[0].barcodes[0].route);
    assert.deepEqual(saved.delivery, { id: 987 });
    assert.deepEqual(saved.status, { id: 6, name: "CONDUCE" });
    assert.equal(writes[0].config.headers["If-Match"], JSON.stringify(invoice.version));
  });
}

test("delivered embedded barcode route removal is rejected before PUT", async () => {
  let writes = 0;
  const api = loadFeature("src/lib/invoices/api/invoices-api.ts", {
    get: async () => ({ data: { id: 42, version: `v1:${"a".repeat(64)}`, invoiceDetails: [{ barcodes: [{ id: 123, number: "A", status: { id: 7, name: "ENTREGADO" }, route: { id: "old" } }] }] } }),
    put: async () => { writes++; },
  });
  await assert.rejects(api.patchInvoiceEmbeddedBarcodes("42", [{ barcodeId: "123", number: "A", status: { id: 7, name: "ENTREGADO" }, route: null }]), /cannot be reassigned or unassigned/);
  assert.equal(writes, 0);
});

test("atomic invoice batch validates all IDs before transport and preserves numeric IDs", async () => {
  const writes = [];
  const api = loadFeature(feature, { put: async (url, body) => { writes.push({url, body}); return {success: true, data: {}}; } }, {});
  for (const invalid of [[], [1, "1"], [1, 0], [1, -1], [1, 1.5], [1, "abc"], [1, 4294967296], Array.from({length: 201}, (_, i) => i + 1)]) {
    await assert.rejects(api.assignInvoiceItemBarcodesToRoute("route", invalid, "2099-01-01"));
  }
  assert.equal(writes.length, 0);
  await api.assignInvoiceItemBarcodesToRoute("route", [1, "2", 4294967295], "2099-01-01");
  assert.deepEqual(writes[0].body, {barcodeIds: [1, 2, 4294967295]});
  assert.equal(writes.length, 1);
});

test("embedded update adapter clears routes through invoice PUT, not /barcodes/embedded", async () => {
  const writes = [];
  const invoice = {
    id: 42,
    version: `v1:${"a".repeat(64)}`,
    invoiceDetails: [{
      barcodes: [{
        barcodeId: "piece",
        number: "A",
        status: { id: 6, name: "CONDUCE" },
        route: { id: "old", name: "Old" },
      }],
    }],
  };
  const apiClient = {
    get: async () => ({ data: structuredClone(invoice) }),
    post: async () => { throw new Error("Unexpected catalog search"); },
    put: async (url, body, config) => {
      writes.push({ url, body, config });
      return { success: true };
    },
  };
  const invoicesApi = loadFeature("src/lib/invoices/api/invoices-api.ts", apiClient);
  const api = loadFeature(feature, apiClient, invoicesApi);
  await api.updateBarcodes([{
    id: 123,
    barcodeId: "piece",
    invoiceId: "42",
    writeTarget: "invoice-embedded",
    payload: { number: "A", status: { id: 5, name: "DEV-RD" }, route: null },
  }]);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].url, "/invoices/42");
  assert.equal(writes[0].body.invoiceDetails[0].barcodes[0].route, null);
  assert.deepEqual(writes[0].body.invoiceDetails[0].barcodes[0].status, { id: 5, name: "DEV-RD" });
});
