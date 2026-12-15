import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { hashKey } from "@tanstack/react-query";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");

function load(relative, replacements = {}) {
  const loadedModule = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.join(root, relative), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  new Function("require", "module", "exports", source)((id) => {
    if (id in replacements) return replacements[id];
    throw new Error(`Unexpected dependency: ${id}`);
  }, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

const permissions = load("src/lib/auth/permissions.ts");
const { PERMISSIONS, permissionIsGranted, permissionKey } = permissions;

function authFor(grants, extra = {}) {
  const keys = new Set(grants.map(([name, resourceType]) => permissionKey({ name, resourceType })));
  return {
    permissions: grants.map(([name, resourceType]) => ({ name, resourceType })),
    isAuthenticated: true,
    companyId: 1,
    user: { uid: "worker-1" },
    email: "worker@example.test",
    hasPermission: (name, resourceType) => permissionIsGranted({ name, resourceType }, keys),
    ...extra,
  };
}

function appointmentAccess(grants) {
  const { canView, canUpdate } = load("src/lib/orders/hooks/use-route-appointments-access.ts", {
    "@/lib/auth/permissions": permissions,
    "@/lib/auth/hooks/use-auth": { useAuth: () => authFor(grants) },
  }).useRouteAppointmentsAccess();
  return { canView, canUpdate };
}

function deliveryAccess(grants, { signedIn = true, companyId = 1 } = {}) {
  return load("src/lib/deliveries/hooks/use-deliver-invoice.ts", {
    "@/lib/auth/permissions": permissions,
    "@/lib/auth/hooks/use-auth": { useAuth: () => authFor(grants, { isAuthenticated: signedIn }) },
    "@/lib/store/hooks": { useAppSelector: (select) => select({ auth: { companyId } }) },
  }).useDeliveryAccess();
}

test("route appointments accept broad or assigned view, without promoting assigned access to broad access", () => {
  assert.deepEqual(appointmentAccess([["canViewPickup", "pickup"]]), { canView: true, canUpdate: false });
  assert.deepEqual(appointmentAccess([["canViewAssignedAppointments", "pickup"]]), { canView: true, canUpdate: false });
  assert.deepEqual(appointmentAccess([]), { canView: false, canUpdate: false });
  const assigned = authFor([["canViewAssignedAppointments", "pickup"]]);
  assert.equal(assigned.hasPermission(PERMISSIONS.pickupsView.name, PERMISSIONS.pickupsView.resourceType), false);
});

test("route appointment update grants are independent of read access", () => {
  for (const name of ["canUpdatePickup", "canUpdateAssignedAppointments"]) {
    assert.deepEqual(appointmentAccess([[name, "pickup"]]), { canView: false, canUpdate: true });
  }
});

test("route workspaces preserve the documented legacy view fallbacks", () => {
  for (const name of ["canViewRoute", "canViewVehicle", "canViewDispatch"]) {
    assert.equal(appointmentAccess([[name, "legacy"]]).canView, true);
  }
  assert.equal(deliveryAccess([["canViewInventory", "inventory"]]).canList, true);
});

test("route deliveries accept assigned view while keeping printing and completion separately gated", () => {
  for (const name of ["canViewDelivery", "canViewAssignedDeliveries"]) {
    const access = deliveryAccess([[name, "delivery"]]);
    assert.equal(access.canList, true);
    assert.equal(access.canPrint, false);
    assert.equal(access.canDeliver, false);
  }
  const assigned = authFor([["canViewAssignedDeliveries", "delivery"]]);
  assert.equal(assigned.hasPermission(PERMISSIONS.deliveriesView.name, PERMISSIONS.deliveriesView.resourceType), false);
});

test("assigned delivery completion still requires invoice read and update; printing requires its own grant", () => {
  const grants = [["canViewAssignedDeliveries", "delivery"], ["canUpdateAssignedDeliveries", "delivery"]];
  assert.equal(deliveryAccess(grants).canDeliver, false);
  assert.equal(deliveryAccess([...grants, ["canViewInvoice", "invoice"]]).canDeliver, false);
  const complete = [...grants, ["canViewInvoice", "invoice"], ["canUpdateInvoice", "invoice"]];
  assert.equal(deliveryAccess(complete).canDeliver, true);
  assert.equal(deliveryAccess(complete).canPrint, false);
  assert.equal(deliveryAccess([...complete, ["canPrintInvoice", "invoice"]]).canPrint, true);
  assert.equal(deliveryAccess(complete, { signedIn: false }).canDeliver, false);
  assert.equal(deliveryAccess(complete, { companyId: null }).canDeliver, false);
});

test("route work scope filters by exact employee id and daily-route id, never by name", () => {
  const {
    isExactRouteEmployeeId,
    isExactDailyRouteId,
    resolveRouteWorkScope,
  } = load("src/lib/pickup-delivery-routes/route-work-scope.ts", {
    "@/components/pickup-delivery-routes/route-work-scope-filter": {},
  });

  assert.equal(isExactRouteEmployeeId("72"), true);
  assert.equal(isExactRouteEmployeeId("Jonathan A"), false);
  assert.equal(isExactRouteEmployeeId("72Jonathan"), false);
  assert.equal(isExactRouteEmployeeId("0"), false);
  assert.equal(isExactDailyRouteId("65f000000000000000000001"), true);
  assert.equal(isExactDailyRouteId("2026-11-26_Van_Jonathan A"), false);

  const jonathanA = resolveRouteWorkScope(true, { mode: "supervisor", value: "101" });
  assert.deepEqual(jonathanA, {
    routeEmployee: "101",
    scopedRouteId: null,
    scopeKey: "supervisor:101",
    hasScopeFilter: true,
  });
  // Same first name must not activate a name-based scope.
  assert.deepEqual(
    resolveRouteWorkScope(true, { mode: "supervisor", value: "Jonathan A" }),
    { routeEmployee: "me", scopedRouteId: null, scopeKey: "me", hasScopeFilter: false },
  );
  assert.deepEqual(
    resolveRouteWorkScope(true, { mode: "supervisor", value: "102" }),
    {
      routeEmployee: "102",
      scopedRouteId: null,
      scopeKey: "supervisor:102",
      hasScopeFilter: true,
    },
  );

  const route = resolveRouteWorkScope(true, {
    mode: "dailyRoute",
    value: "65f000000000000000000042",
  });
  assert.deepEqual(route, {
    routeEmployee: null,
    scopedRouteId: "65f000000000000000000042",
    scopeKey: "dailyRoute:65f000000000000000000042",
    hasScopeFilter: true,
  });
  assert.deepEqual(
    resolveRouteWorkScope(true, { mode: "dailyRoute", value: "North Jonathan route" }),
    { routeEmployee: "me", scopedRouteId: null, scopeKey: "me", hasScopeFilter: false },
  );

  // Route Deliveries: broad view stays empty until an exact supervisor or daily route is chosen.
  assert.deepEqual(
    resolveRouteWorkScope(true, { mode: "", value: "" }, { requireExplicitScope: true }),
    { routeEmployee: null, scopedRouteId: null, scopeKey: "none", hasScopeFilter: false },
  );
  assert.deepEqual(
    resolveRouteWorkScope(true, { mode: "supervisor", value: "Jonathan A" }, { requireExplicitScope: true }),
    { routeEmployee: null, scopedRouteId: null, scopeKey: "none", hasScopeFilter: false },
  );
  assert.deepEqual(
    resolveRouteWorkScope(
      true,
      { mode: "dailyRoute", value: "2026-12-01_Camion 6_AFA+ADOLFO+ALBERTO" },
      { requireExplicitScope: true },
    ),
    { routeEmployee: null, scopedRouteId: null, scopeKey: "none", hasScopeFilter: false },
  );
  assert.deepEqual(
    resolveRouteWorkScope(true, { mode: "supervisor", value: "101" }, { requireExplicitScope: true }),
    {
      routeEmployee: "101",
      scopedRouteId: null,
      scopeKey: "supervisor:101",
      hasScopeFilter: true,
    },
  );
  assert.deepEqual(
    resolveRouteWorkScope(false, { mode: "", value: "" }, { requireExplicitScope: true }),
    { routeEmployee: "me", scopedRouteId: null, scopeKey: "me", hasScopeFilter: false },
  );
});

test("barcode delivery allows CONDUCE, ALM-RD, and DEV-RD when invoice and delivery are present", () => {
  const { canStartBarcodeDelivery, isDeliverableBarcodeStatus, isWarehouseDeliverableStatus } = load(
    "src/lib/deliveries/utils/can-start-barcode-delivery.ts",
  );
  const barcode = { invoiceId: "invoice-1", delivery: { id: 10 }, status: { id: 6, name: "CONDUCE" } };
  assert.equal(canStartBarcodeDelivery(barcode), true);
  assert.equal(canStartBarcodeDelivery({ ...barcode, status: { name: " conduce " } }), true);
  assert.equal(canStartBarcodeDelivery({ ...barcode, status: { id: 4, name: "ALM-RD" } }), true);
  assert.equal(canStartBarcodeDelivery({ ...barcode, status: { id: 5, name: "DEV-RD" } }), true);
  assert.equal(isDeliverableBarcodeStatus({ id: 4, name: "ALM-RD" }), true);
  assert.equal(isDeliverableBarcodeStatus({ name: "dev-rd" }), true);
  assert.equal(isWarehouseDeliverableStatus({ id: 4, name: "ALM-RD" }), true);
  assert.equal(isWarehouseDeliverableStatus({ id: 6, name: "CONDUCE" }), false);
  for (const patch of [
    { invoiceId: "" }, { invoiceId: " " }, { delivery: null }, { delivery: { id: 0 } },
    { delivery: { id: -1 } }, { delivery: { id: 1.5 } }, { delivery: { id: Infinity } },
    { status: null }, { status: { id: 7, name: "ENTREGADO" } },
    { status: { id: 1, name: "ALM-NY" } }, { status: { id: 1, name: "CONDUCE" } },
  ]) assert.equal(canStartBarcodeDelivery({ ...barcode, ...patch }), false);
  assert.equal(canStartBarcodeDelivery(null), false);
});

test("appointment lists separate company, actor, permission scope and workspace caches", async () => {
  const params = { page: 2, limit: 40, sort: "date:desc" };
  let auth = authFor([["canViewPickup", "pickup"]]);
  const calls = [];
  const { useOrders } = load("src/lib/orders/hooks/use-orders.ts", {
    "@tanstack/react-query": { hashKey },
    "@/lib/query/use-workspace-query": { useWorkspaceQuery: (options) => options },
    "@/lib/auth/hooks/use-auth": { useAuth: () => auth },
    "@/lib/orders/api/orders-api": { fetchOrders: async (input) => { calls.push(input); return { items: [], total: 0 }; } },
    "@/lib/orders/order-stats": {},
    "@/lib/insights/hooks/use-insights-kpis": {},
    "@/lib/orders/types": {},
    "@/lib/query/query-keys": { queryKeys: { orders: { list: (input) => ["orders", "list", input] } } },
    "@/lib/store/hooks": { useAppSelector: (select) => select({ auth: { idToken: "test-token", companyId: auth.companyId } }) },
  });
  const ordinary = useOrders(params);
  const broad = useOrders(params, { routeMode: true });
  assert.notDeepEqual(ordinary.queryKey, broad.queryKey);
  assert.equal(broad.enabled, true);
  await broad.queryFn();
  assert.deepEqual(calls, [{ ...params, assignedRouteOnly: true, routeEmployee: "me" }], "Only the routed-pickup scope is added; the API owns employee assignment scope");

  const previous = { items: [{ id: 101 }], total: 1 };
  const nextPage = useOrders({ ...params, page: 3 }, { routeMode: true });
  assert.equal(nextPage.placeholderData(previous, broad), previous);
  const otherRoute = useOrders({ ...params, scopedRouteId: "route-2" }, { routeMode: true });
  assert.equal(otherRoute.placeholderData(previous, broad), undefined);
  assert.equal(ordinary.placeholderData(previous, broad), undefined);

  auth = authFor([["canViewAssignedAppointments", "pickup"]]);
  const assigned = useOrders(params, { routeMode: true });
  assert.notDeepEqual(assigned.queryKey, broad.queryKey);
  assert.equal(assigned.placeholderData(previous, broad), undefined);
  auth = { ...auth, companyId: 2 };
  const otherCompany = useOrders(params, { routeMode: true });
  assert.notDeepEqual(otherCompany.queryKey, assigned.queryKey);
  assert.equal(otherCompany.placeholderData(previous, assigned), undefined);
  auth = { ...auth, user: { uid: "worker-2" } };
  assert.notDeepEqual(useOrders(params, { routeMode: true }).queryKey, otherCompany.queryKey);
  const disabled = useOrders(params, { routeMode: true, enabled: false });
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.placeholderData(previous, useOrders(params, { routeMode: true })), undefined);
});
