import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

// Compile feature modules with only the central HTTP boundary replaced.
function createLoader(apiClient = {}) {
  const cache = new Map();
  return function load(relative) {
    const filename = path.isAbsolute(relative) ? relative : path.join(root, relative);
    if (cache.has(filename)) return cache.get(filename).exports;
    const loadedModule = { exports: {} };
    cache.set(filename, loadedModule);
    if (filename.endsWith(".json")) {
      loadedModule.exports = JSON.parse(fs.readFileSync(filename, "utf8"));
      return loadedModule.exports;
    }
    const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    function localRequire(specifier) {
      if (specifier === "@/lib/api/client") return { apiClient };
      if (specifier.startsWith("@/") || specifier.startsWith(".")) {
        const target = specifier.startsWith("@/")
          ? path.join(root, "src", specifier.slice(2))
          : path.resolve(path.dirname(filename), specifier);
        const resolved = [target, `${target}.ts`, `${target}.tsx`, path.join(target, "index.ts")].find(
          (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
        );
        return load(resolved);
      }
      return require(specifier);
    }
    new Function("require", "module", "exports", source)(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  };
}

const ordersApi = "src/lib/orders/api/orders-api.ts";
const row = (field, operator, value, join = "and") => ({ id: `${field}-${operator}`, join, field, operator, value });

function createRecordingClient(respond = () => ({ success: true, data: [], total: 0 })) {
  const calls = [];
  const client = Object.fromEntries(["get", "post", "put", "delete"].map((method) => [method, async (...args) => {
    calls.push([method, ...args]);
    return respond(method, ...args);
  }]));
  return { calls, client };
}

function pickupSearchBody(calls) {
  const post = calls.find(([method, url]) => method === "post" && url.startsWith("/pickups/search"));
  assert.ok(post, "expected POST /pickups/search");
  return post[2];
}


function leaves(node) {
 if (Array.isArray(node)) return node.flatMap(leaves);
 if (!node || typeof node !== "object") return [];
 return node.field ? [node] : leaves(node.filters);
}

test("route selection sends a server-side route ID in one pickup request", async () => {
 const {calls,client}=createRecordingClient();
 await createLoader(client)(ordersApi).fetchOrders({ page: 2, limit: 25, filterRows: [row("predefinedRoute.id","eq","5")] });
 assert.equal(calls.length,1);
 assert.equal(calls[0][0],"post");
 assert.match(calls[0][1], /page=2/);
 assert.deepEqual(leaves(pickupSearchBody(calls)).filter(leaf=>leaf.field==="predefinedRoute.id"), [{field:"predefinedRoute.id",operator:"eq",value:5}]);
});

test("route restriction is ANDed with the existing OR filter group", async () => {
 const {calls,client}=createRecordingClient();
 await createLoader(client)(ordersApi).fetchOrders({ filterRows: [row("sender.address.city","eq","Miami"),row("sender.address.zipcode","eq","02119","or"),row("predefinedRoute.id","eq","2")] });
 const body=pickupSearchBody(calls);
 assert.equal(body.operator,"and");
 assert.ok(leaves(body).some(leaf=>leaf.field==="predefinedRoute.id" && leaf.value===2));
 assert.ok(JSON.stringify(body).includes('"operator":"or"'));
 assert.equal(calls.length,1,"no route detail request per pickup page");
});

test("All routes omits the route condition and preserves other filters", async () => {
 const {calls,client}=createRecordingClient();
 await createLoader(client)(ordersApi).fetchOrders({filterRows:[row("sender.address.city","contains","Miami"),row("predefinedRoute.id","eq","")]});
 assert.ok(!leaves(pickupSearchBody(calls)).some(leaf=>leaf.field==="predefinedRoute.id"));
 assert.ok(leaves(pickupSearchBody(calls)).some(leaf=>leaf.field==="sender.address.city"));
});

test("route appointments search only pickups with an assigned route, even without other filters", async () => {
 const {calls,client}=createRecordingClient();
 await createLoader(client)(ordersApi).fetchOrders({ page: 1, limit: 50, assignedRouteOnly: true });
 assert.equal(calls.length,1);
 assert.deepEqual(pickupSearchBody(calls).filters,[{field:"route.id",operator:"neq",value:null}]);
});

test("assigned-route scope is ANDed with search and filter rows", async () => {
 const {calls,client}=createRecordingClient();
 await createLoader(client)(ordersApi).fetchOrders({ assignedRouteOnly: true, filterRows: [row("sender.address.city","eq","Miami"),row("sender.address.zipcode","eq","02119","or")] });
 const body=pickupSearchBody(calls);
 assert.equal(body.operator,"and");
 assert.ok(leaves(body).some(leaf=>leaf.field==="route.id" && leaf.operator==="neq" && leaf.value===null));
 assert.ok(leaves(body).some(leaf=>leaf.field==="sender.address.city"));
});

test("route appointments bar search covers every text column; regular appointments keep their fields", async () => {
 const route=createRecordingClient();
 await createLoader(route.client)(ordersApi).fetchOrders({ assignedRouteOnly: true, search: { value: "santiago" } });
 const routeFields=leaves(pickupSearchBody(route.calls)).map(leaf=>leaf.field);
 for (const field of ["route.name","employee.name","sector.name","branch.code","createdBy.name","updatedBy.name","purpose","sender.name"]) assert.ok(routeFields.includes(field), field);
 const regular=createRecordingClient();
 await createLoader(regular.client)(ordersApi).fetchOrders({ search: { value: "santiago" } });
 const regularFields=leaves(pickupSearchBody(regular.calls)).map(leaf=>leaf.field);
 assert.ok(!regularFields.includes("route.name"));
 assert.ok(!regularFields.includes("employee.name"));
});

test("regular appointments keep the unfiltered GET without a route scope", async () => {
 const {calls,client}=createRecordingClient();
 await createLoader(client)(ordersApi).fetchOrders({ page: 1, limit: 50 });
 assert.equal(calls[0][0],"get");
 assert.match(calls[0][1],/^\/pickups\?/);
});

test("invalid route ID fails without issuing an API request", async () => {
 const {calls,client}=createRecordingClient();
 await assert.rejects(createLoader(client)(ordersApi).fetchOrders({filterRows:[row("predefinedRoute.id","eq","abc")]}),/invalid predefined route/i);
 assert.equal(calls.length,0);
});

test("the map loads exactly its selected stops in one scoped request", async () => {
  const { calls, client } = createRecordingClient(() => ({
    success: true,
    data: [{ id: 7850 }, { id: 9061 }],
    total: 2,
  }));
  const api = createLoader(client)(ordersApi);
  const signal = new AbortController().signal;
  const result = await api.fetchSelectedMapOrders({
    pickupIds: [7850, 9061],
    assignedRouteOnly: true,
    routeEmployee: "me",
    filterRows: [row("sender.address.city", "eq", "Miami")],
  }, signal);

  assert.equal(calls.length, 1);
  assert.match(calls[0][1], /limit=2(?:&|$)/);
  assert.deepEqual(calls[0][3], { signal, params: { routeEmployee: "me" } });
  const body = pickupSearchBody(calls);
  assert.equal(body.operator, "and");
  assert.deepEqual(leaves(body).find((leaf) => leaf.field === "id"), {
    field: "id", operator: "in", value: [7850, 9061],
  });
  assert.ok(leaves(body).some((leaf) => leaf.field === "route.id"));
  assert.ok(leaves(body).some((leaf) => leaf.field === "sender.address.city"));
  assert.deepEqual(result.items.map((order) => order.id), [7850, 9061]);
  assert.deepEqual((await api.fetchSelectedMapOrders({ pickupIds: [] })).items, []);
  assert.equal(calls.length, 1);
});

test("the map reads past the first page for routes with more than 500 selected stops", async () => {
  const pickupIds = Array.from({ length: 501 }, (_, index) => index + 1001);
  const { calls, client } = createRecordingClient((_method, url) => {
    const offset = Number(new URL(url, "https://api.test").searchParams.get("offset"));
    return { success: true, total: pickupIds.length, data: pickupIds.slice(offset, offset + 500).map((id) => ({ id })) };
  });
  const result = await createLoader(client)(ordersApi).fetchSelectedMapOrders({ pickupIds });

  assert.equal(calls.length, 2);
  assert.deepEqual(result.items.map((order) => order.id), pickupIds);
  assert.match(calls[1][1], /offset=500(?:&|$)/);
});

test("completion and reopening each use one sparse PUT and report failures by ID", async () => {
  const { calls, client } = createRecordingClient((method, url, body) => {
    assert.equal(method, "put");
    if (url === "/pickups/2") return { success: false, message: "Appointment is outside your assigned route" };
    return { success: true, data: { completed: body.completed } };
  });
  const { setOrdersCompleted } = createLoader(client)(ordersApi);
  const appointments = [{ id: 1 }, { id: 2 }, { id: 3 }];

  for (const completed of [true, false]) {
    const result = await setOrdersCompleted(appointments, completed);
    assert.deepEqual(result.succeededIds.sort(), ["1", "3"]);
    assert.deepEqual(result.failedIds, ["2"]);
    assert.match(result.firstErrorMessage, /outside your assigned route/);
  }
  assert.equal(calls.length, 6);
  assert.deepEqual(calls.slice(0, 3).map((call) => call[2]), Array(3).fill({ completed: true }));
  assert.deepEqual(calls.slice(3).map((call) => call[2]), Array(3).fill({ completed: false }));
});

test("a deleted route returns an error instead of removing its restriction", async () => {
 const {client}=createRecordingClient(()=>{throw new Error("Predefined route not found")});
 await assert.rejects(createLoader(client)(ordersApi).fetchOrders({filterRows:[row("predefinedRoute.id","eq","99")]}),/not found/);
});

test("mixed entries preserve order and ZIP leading zeros for display and editing", () => {
 const load=createLoader();
 const types=load("src/lib/predefined-routes/types.ts");
 const original={id:1,name:"Mixed",content:"Kendall, 02119, Cutler Bay, 33030-1234, 01001-01004"};
 const form=types.predefinedRouteToFormValues(original);
 assert.deepEqual(form.cities.map(entry=>entry.value),["Kendall","02119","Cutler Bay","33030-1234","01001-01004"]);
 assert.deepEqual(types.toPredefinedRoutePayload(form),{name:original.name,content:original.content});
 assert.deepEqual(load("src/lib/orders/predefined-route-filter.ts").splitPredefinedRouteEntries(original.content),{cities:["Kendall","Cutler Bay"],zips:["02119","33030-1234"],zipRanges:["01001-01004"]});
});

test("appointment mutations send charge for Payment and preserve untouched imported comments", async () => {
  const imported = {
    id: 24,
    date: "2026-12-09",
    purpose: "PICKUP,CHARGE,COMMENT",
    sender: { id: "000000000000000000000147", name: "Fixture sender", customerType: 1 },
    branch: { id: 1, code: "NY", name: "Fixture branch" },
    sector: { id: 1, name: "TODOS" },
    driver: { id: 42, name: "Legacy driver" },
    comments: [{ purpose: "comment", unit: "", quantity: 0, description: "RECOGER 1 CAJA, COBRAR 25." }],
  };
  const { calls, client } = createRecordingClient(() => ({ success: true, data: imported }));
  const load = createLoader(client);
  const api = load(ordersApi);
  const types = load("src/lib/orders/types.ts");
  const existing = await api.fetchOrderById("24");
  const draft = types.orderToFormValues(existing);

  await api.updateOrder("24", { ...draft, date: "2026-12-10" }, draft.comments);
  const dateEdit = calls.find(([method]) => method === "put")[2];
  assert.equal(dateEdit.date, "2026-12-10");
  for (const key of ["purpose", "comments", "sector", "driver"]) {
    assert.equal(Object.hasOwn(dateEdit, key), false, key);
  }

  const payment = { purpose: "PAYMENT", itemType: "", customItem: "", quantity: "", description: "Collect balance" };
  await api.createOrder({ ...draft, id: 0, comments: [payment] });
  const created = calls.find(([method]) => method === "post")[2];
  assert.equal(created.purpose, "CHARGE");
  assert.equal(created.comments[0].purpose, "charge");
  assert.equal(Object.hasOwn(created, "sector"), false);

  await api.updateOrder("24", { ...draft, comments: [] }, draft.comments);
  const clearEdit = calls.filter(([method]) => method === "put").at(-1)[2];
  assert.equal(clearEdit.purpose, "");
  assert.deepEqual(clearEdit.comments, []);
});
