import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");

function loadApi(axiosInstance) {
  const cache = new Map();
  function load(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const loadedModule = { exports: {} };
    cache.set(filename, loadedModule);
    const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    function localRequire(specifier) {
      if (specifier === "@/lib/api/axios") return { axiosInstance };
      if (specifier.startsWith("@/") || specifier.startsWith(".")) {
        const target = specifier.startsWith("@/")
          ? path.join(root, "src", specifier.slice(2))
          : path.resolve(path.dirname(filename), specifier);
        return load(fs.existsSync(`${target}.ts`) ? `${target}.ts` : path.join(target, "index.ts"));
      }
      throw new Error(`Unexpected dependency: ${specifier}`);
    }
    new Function("require", "module", "exports", source)(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }
  return load(path.join(root, "src/lib/insights/api/insights-api.ts"));
}

test("invoice sender insights use the documented endpoint and normalize all five periods", async () => {
  const calls = [];
  const api = loadApi({
    get: async (url, options) => {
      calls.push({ url, options });
      return {
        data: {
          success: true,
          data: {
            timezone: "America/New_York",
            currency: "USD",
            periods: [
              {
                period: "all",
                windowStart: null,
                windowEnd: "2026-12-03T10:00:00-05:00",
                mostInvoices: { senderId: "b", senderName: " Beta ", invoiceCount: 14, invoiceTotalMinor: 80000 },
                highestValue: { senderId: "a", senderName: "Alpha", invoiceCount: 4, invoiceTotalMinor: 120050 },
              },
              {
                period: "3m",
                windowStart: "2026-09-03T10:00:00-04:00",
                windowEnd: "2026-12-03T10:00:00-05:00",
                mostInvoices: { senderId: "a", senderName: "Alpha", invoiceCount: 3, invoiceTotalMinor: 45000 },
                highestValue: { senderName: "", invoiceCount: 2, invoiceTotalMinor: 90000 },
              },
            ],
          },
        },
      };
    },
  });

  const result = await api.fetchInvoiceSenderInsights();
  assert.deepEqual(calls, [{
    url: "/insights/invoices/senders",
    options: { timeout: 20_000, useDirectApi: true },
  }]);
  assert.deepEqual(result.periods.map((row) => row.period), ["3m", "6m", "1y", "5y", "all"]);
  assert.equal(result.periods[0].mostInvoices.senderName, "Alpha");
  assert.equal(result.periods[0].highestValue, null, "malformed leaders stay empty");
  assert.equal(result.periods[1].mostInvoices, null, "missing periods retain a visible empty row");
  assert.equal(result.periods[4].mostInvoices.senderName, "Beta");
  assert.equal(result.periods[4].highestValue.invoiceTotalMinor, 120050);
});
