import assert from "node:assert/strict";
import test from "node:test";
import { createPortalLoader } from "../../scripts/lib/portal-modules.mjs";

function barcode(id, number, statusName) {
  return {
    id,
    barcodeId: String(id).padStart(24, "a"),
    number,
    status: { id: statusName === "ENTREGADO" ? 7 : 3, name: statusName },
    container: { id: 10, name: "C-10" },
    route: null,
  };
}

test("fetchAllBarcodesByContainer walks page two so a locked label there is visible", async () => {
  const calls = [];
  const pageOne = Array.from({ length: 100 }, (_, index) =>
    barcode(index + 1, `INV-1-${index + 1}`, "EN TRANSITO"),
  );
  const pageTwo = [
    barcode(101, "INV-1-101", "EN TRANSITO"),
    // Locked delivered piece lives on page two.
    barcode(102, "INV-1-102", "ENTREGADO"),
  ];

  const load = createPortalLoader({
    apiClient: {
      get: async () => {
        throw new Error("container barcode paging uses POST search");
      },
      post: async (url, body) => {
        calls.push({ url, body });
        const page = Number(new URL(url, "https://example.test").searchParams.get("page") ?? 1);
        if (page === 1) {
          return { success: true, data: pageOne, page: 1, resultsPerPage: 100, total: 102 };
        }
        if (page === 2) {
          return { success: true, data: pageTwo, page: 2, resultsPerPage: 100, total: 102 };
        }
        throw new Error(`Unexpected page ${page}`);
      },
    },
  });

  const api = load("src/lib/barcodes/api/barcodes-catalog-api.ts");
  const items = await api.fetchAllBarcodesByContainer({ id: 10, name: "RENAMED-10" });

  assert.equal(calls.length, 2, "page two must be fetched when total exceeds page one");
  assert.match(calls[0].url, /page=1/);
  assert.match(calls[1].url, /page=2/);
  for (const { body } of calls) {
    assert.deepEqual(body.filters, [{ field: "container.id", operator: "eq", value: "10" }]);
  }
  assert.equal(items.length, 102);
  assert.equal(items.at(-1)?.status?.name, "ENTREGADO");
  assert.ok(
    items.some((item) => item.number === "INV-1-102" && item.status?.name === "ENTREGADO"),
    "locked label on page two must be present for delete guards",
  );
});

test("a page-two catalog error blocks incomplete barcode loads", async () => {
  const load = createPortalLoader({
    apiClient: {
      post: async (url) => {
        const page = Number(new URL(url, "https://example.test").searchParams.get("page") ?? 1);
        if (page === 1) {
          return {
            success: true,
            data: [barcode(1, "INV-1-1", "EN TRANSITO")],
            page: 1,
            resultsPerPage: 100,
            total: 150,
          };
        }
        const error = new Error("catalog page two unavailable");
        error.response = { status: 500, data: { message: "catalog page two unavailable" } };
        throw error;
      },
    },
  });

  const api = load("src/lib/barcodes/api/barcodes-catalog-api.ts");
  await assert.rejects(
    () => api.fetchAllBarcodesByContainer({ id: 10, name: "C-10" }),
    /catalog page two unavailable/,
  );
});

for (const [name, laterPage] of [
  ["an empty later catalog page", { success: true, page: 2, total: 2, data: [] }],
  ["a changed total", { success: true, page: 2, total: 0, data: [] }],
  ["an unsuccessful envelope", { success: false, page: 2, total: 2, data: [] }],
  ["a repeated page number", { success: true, page: 1, total: 2, data: [barcode(1, "INV-1-1", "EN TRANSITO")] }],
  ["a malformed barcode row", { success: true, page: 2, total: 2, data: [null] }],
]) {
  test(`${name} rejects the incomplete container catalog`, async () => {
    const load = createPortalLoader({
      apiClient: {
        post: async (url) => {
          const page = new URL(url, "https://example.test").searchParams.get("page");
          return page === "1"
            ? { success: true, page: 1, total: 2, data: [barcode(1, "INV-1-1", "EN TRANSITO")] }
            : laterPage;
        },
      },
    });

    const api = load("src/lib/barcodes/api/barcodes-catalog-api.ts");
    await assert.rejects(
      () => api.fetchAllBarcodesByContainer({ id: 10, name: "C-10" }),
      /full container barcode list|incompleteContainerCatalog/i,
    );
  });
}

test("an empty successful catalog with null data allows a container with no labels", async () => {
  const load = createPortalLoader({
    apiClient: {
      post: async () => ({ success: true, page: 1, total: 0, data: null }),
    },
  });

  const api = load("src/lib/barcodes/api/barcodes-catalog-api.ts");
  assert.deepEqual(await api.fetchAllBarcodesByContainer({ id: 10, name: "C-10" }), []);
});
