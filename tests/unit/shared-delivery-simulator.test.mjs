import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function mockLogisticsApi() {
  const branch = { id: 1, name: "RD", code: "RD" };
  const employee = { id: 10, name: "Employee", user: { id: 9 }, branch };
  const status = (id, name) => ({ id, name });
  const delivered = status(7, "ENTREGADO");
  const conduce = status(6, "CONDUCE");
  const warehouse = status(1, "ALM-NY");
  const primary = { number: "PIECE-A", barcodeId: "1".repeat(24), status: warehouse };
  const sibling = { number: "PIECE-B", barcodeId: "2".repeat(24), status: warehouse };
  const rows = new Map();
  const response = (data) => Response.json({ success: true, data });
  const failure = (code, message) => Response.json({ message }, { status: code });
  let sequence = 20;
  let sharedRoute;
  let invoicePath;
  let containerPath;
  let completed = false;
  const disposable = new Set();

  const lists = {
    "/branches": [branch],
    "/vehicles": [{ id: 11, name: "Vehicle" }],
    "/employees": [employee],
    "/employees/search": [employee],
    "/containers": [],
    "/barcode-statuses": [warehouse, status(5, "DEV-RD"), conduce],
    "/routes": [{ id: 12, name: "Crew", employees: [employee, { id: 13, name: "Driver" }] }],
    "/vehicle-routes/search": [{ rate: 1, container: { id: 14, name: "Borrowed" } }],
    "/invoice-policies/active": [],
    "/deliveries/assigned-barcodes": [],
    "/invoices/search": [],
    "/customers/search": [],
  };

  globalThis.fetch = async (raw, options) => {
    const pathname = new URL(raw).pathname.slice(3);
    const method = options.method;
    const body = options.body ? JSON.parse(options.body) : undefined;
    if (Object.hasOwn(lists, pathname) && (method === "GET" || pathname.endsWith("/search"))) {
      return response(lists[pathname]);
    }
    if (pathname === "/users/current") return response({ id: 9, branch });
    if (pathname === "/income-statements/context") return response({ current: { status: "OPEN" }, today: "2099-02-01" });
    if (pathname === "/deliveries/71" && method === "GET" && sharedRoute) {
      return response({ id: 71, dailyRouteId: sharedRoute.id });
    }
    if (pathname === "/barcodes/search") {
      const lookup = body.filters[0].value;
      return response([primary, sibling].filter(({ number }) => number === lookup));
    }
    if (pathname === "/deliveries/assigned-barcodes/search") return response(primary.delivery ? [primary] : []);

    const assignment = /^\/invoices\/item\/barcode\/route\/([^/]+)\/by-number$/.exec(pathname);
    if (assignment && method === "PUT") {
      if (body.barcodeNumbers.join() !== primary.number) return failure(422, "Wrong label");
      sharedRoute = rows.get(`/vehicle-routes/${assignment[1]}`);
      if (!sharedRoute) return failure(404, "Missing daily route");
      Object.assign(primary, { route: { id: sharedRoute.id }, delivery: { id: 71 }, status: conduce });
      return response({ deliveryId: 71 });
    }
    if (pathname === `/deliveries/71${invoicePath}/items`) {
      return response({ barcodes: [sibling, primary] });
    }
    if (pathname === `/deliveries/71${invoicePath}/complete`) {
      if (body.barcodeIds.join() !== primary.barcodeId) return failure(422, "Wrong completion label");
      primary.status = delivered;
      completed = true;
      return response({});
    }

    const pickupAssignment = /^\/pickups\/route\/(.+)$/.exec(pathname);
    if (pickupAssignment && method === "PUT") {
      for (const id of body.pickupIds) rows.get(`/pickups/${id}`).route = { id: pickupAssignment[1] };
      return response({});
    }
    const clear = /^(\/(pickups|barcodes)\/\d+)\/route$/.exec(pathname);
    if (clear && method === "DELETE") {
      const row = rows.get(clear[1]);
      row.route = null;
      if (clear[2] === "barcodes") row.status = status(5, "DEV-RD");
      return response(row);
    }

    if (method === "POST" && ["/vehicle-routes", "/pickups", "/barcodes", "/containers", "/invoices"].includes(pathname)) {
      const id = ++sequence;
      const path = `${pathname}/${id}`;
      const row = { ...body, id };
      if (pathname === "/invoices") {
        invoicePath = path;
        row.invoiceDetails = [{ barcodes: [primary] }, { barcodes: [sibling] }];
        row.version = `v1:${"a".repeat(64)}`;
        for (const piece of [primary, sibling]) piece.container = row.container;
      } else if (pathname === "/containers") {
        containerPath = path;
      } else {
        disposable.add(path);
      }
      rows.set(path, row);
      return response(row);
    }

    const row = rows.get(pathname);
    if (method === "GET") return row ? response(row) : failure(404, "Missing");
    if (method === "PUT" && row) {
      Object.assign(row, body);
      if (pathname.startsWith("/barcodes/") && Object.hasOwn(body, "route")) {
        row.status = body.route ? conduce : status(5, "DEV-RD");
      }
      return response(row);
    }
    if (method === "DELETE" && completed) {
      if (!disposable.has(pathname) || pathname === `/vehicle-routes/${sharedRoute.id}` ||
          pathname === invoicePath || pathname === containerPath) {
        return failure(409, "Shared delivery history is protected");
      }
      rows.delete(pathname);
      return response({});
    }
    return failure(404, `Unexpected request ${method} ${pathname}`);
  };
}

test("required delivery completes the selected label and keeps shared history through cleanup", () => {
  const fixture = `data:text/javascript,${encodeURIComponent(`(${mockLogisticsApi})()`)}`;
  const script = fileURLToPath(new URL("../../scripts/simulate-logistics-flows.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [
    "--import", fixture, script, "--require-delivery", "--skip-optimize",
  ], {
    encoding: "utf8",
    env: {
      ...process.env,
      EMSYS_API_BASE_URL: "http://127.0.0.1:19000/v1",
      EMSYS_COMPANY_ID: "fixture",
      EMSYS_TOKEN: "fixture",
      EMSYS_SKIP_CRUD: "0",
      EMSYS_SIM_KEEP: "0",
      EMSYS_SIM_SKIP_DELIVER: "0",
      EMSYS_SIM_SKIP_PRIORITY: "0",
    },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /priority sibling piece B kept prior state after complete/);
  assert.match(result.stdout, /cleanup verified retained shared delivery history.*delivery=71/);
  assert.match(result.stdout, /cleanup verified \/barcodes\//);
});
