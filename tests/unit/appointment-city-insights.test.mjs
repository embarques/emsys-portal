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

test("pending appointment city insights use the documented endpoint and normalize buckets", async () => {
  const calls = [];
  const api = loadApi({
    get: async (url, options) => {
      calls.push({ url, options });
      return {
        data: {
          success: true,
          data: {
            totalPending: 12,
            cities: [
              { city: " Miami ", count: 7 },
              { city: "", count: 3 },
              { city: "Orlando", count: "bad" },
            ],
            unspecifiedCount: 2,
            otherCount: 3,
            limit: 50,
          },
        },
      };
    },
  });

  const result = await api.fetchPendingAppointmentsByCity();
  assert.deepEqual(calls, [{
    url: "/insights/appointments/pending-by-city",
    options: { timeout: 20_000, useDirectApi: true },
  }]);
  assert.deepEqual(result, {
    totalPending: 12,
    cities: [{ city: "Miami", count: 7 }],
    unspecifiedCount: 2,
    otherCount: 3,
    limit: 50,
  });
});
