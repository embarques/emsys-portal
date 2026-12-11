import assert from "node:assert/strict";
import test from "node:test";
import { createPortalLoader } from "../../scripts/lib/portal-modules.mjs";

const load = createPortalLoader({ apiClient: {} });
const { normalizeUserActivity } = load("src/lib/user-activities/api/user-activities-api.ts");
const { formatUserActivityRoute } = load("src/lib/user-activities/display.ts");

test("event type and barcode route changes are kept from the API activity", () => {
  const activity = normalizeUserActivity({
    activityId: "a-1", id: "barcode-1", origin: "barcodes", timestamp: "2026-11-13T12:00:00Z",
    eventType: "BARCODE_DAILY_ROUTE_CHANGED", description: "Undelivered barcode left its daily route",
    barcodeRouteChange: {
      barcodeId: "bc-1", previousTripNumber: 2,
      previous: { id: "route-a", name: "North", dailyRoute: { date: "2026-11-13" } },
      next: null,
    },
  });
  assert.equal(activity.eventType, "BARCODE_DAILY_ROUTE_CHANGED");
  assert.deepEqual(activity.routeChange, {
    barcodeId: "bc-1",
    previous: { id: "route-a", name: "North", date: "2026-11-13" },
    next: null,
    previousTripNumber: 2,
  });
  assert.equal(formatUserActivityRoute(activity.routeChange.previous), "North (2026-11-13)");
});

test("older activities without event metadata still normalize", () => {
  const activity = normalizeUserActivity({ activityId: "a-2", id: "x", origin: "invoices", barcodeRouteChange: { previous: {} } });
  assert.equal(activity.eventType, "");
  assert.equal(activity.routeChange, null);
  assert.equal(formatUserActivityRoute({ id: "route-b", name: "", date: "" }), "route-b");
});

test("legacy Tenares list fields map into the portal activity shape", () => {
  const activity = normalizeUserActivity({
    id: 4547840,
    description_for_user:
      "La factura #490153 fue editada. Furgon = 92-26, Envia = MARIA MENDEZ (#195582), Recibe = CELIA MARINEZ(#195583), Costo = 180.0",
    description:
      "La factura #490153 fue editada. Furgon = 92-26, Envia = MARIA MENDEZ (#195582), Recibe = CELIA MARINEZ(#195583), Costo = 180.0",
    origin: "Invoice",
    amount: "180.00",
    time_created: "2026-12-09T17:47:30.493157+00:00",
    created_by: "geraldine",
    user: "geraldine",
  });

  assert.equal(activity.activityId, "4547840");
  assert.equal(activity.entityId, "490153");
  assert.equal(activity.origin, "invoices");
  assert.equal(activity.quantity, 180);
  assert.equal(activity.timestamp, "2026-12-09T17:47:30.493157+00:00");
  assert.equal(activity.user.name, "geraldine");
  assert.equal(activity.user.id, "");
  assert.match(activity.description, /factura #490153/);
});

test("legacy pickup create keeps activity id separate from entity id", () => {
  const activity = normalizeUserActivity({
    id: 4547865,
    description_for_user:
      "La recogida #336183 fue creada, Cliente: CYNTHIA PEREZ(#140342), Ciudad: QUEENS, Fecha: 2026-12-11",
    origin: "Pickup",
    amount: "0.00",
    time_created: "2026-12-09T19:08:01.973594+00:00",
    user: "denisse",
  });

  assert.equal(activity.activityId, "4547865");
  assert.equal(activity.entityId, "336183");
  assert.equal(activity.origin, "pickups");
  assert.equal(activity.quantity, 0);
});

test("list and search preserve migrated API identities, actor name, severity and zero quantity", async () => {
  const wire = {
    activityId: "675715fe5567444ff61a1c52",
    id: "336183",
    timestamp: "2026-12-09T19:08:01.973Z",
    user: { id: "17", name: "actor@example.test", userName: "legacy-actor" },
    description: "La recogida #336183 fue creada",
    origin: "pickups",
    quantity: 0,
    severity: "common",
    eventType: "PICKUP_CREATED",
  };
  const calls = [];
  const client = {
    async get(path) {
      calls.push({ method: "GET", path });
      return { data: [wire], total: 1 };
    },
    async post(path, body) {
      calls.push({ method: "POST", path, body });
      return { data: [wire], total: 1 };
    },
  };
  const loadWithClient = createPortalLoader({ apiClient: client });
  const { fetchUserActivities } = loadWithClient("src/lib/user-activities/api/user-activities-api.ts");
  const { buildUserActivityListParams } = loadWithClient("src/lib/user-activities/types.ts");

  const list = await fetchUserActivities();
  const search = await fetchUserActivities(buildUserActivityListParams({ page: 1, query: "336183" }));
  assert.equal(calls.length, 2);
  assert.equal(calls[0].method, "GET");
  assert.match(calls[0].path, /^\/user-activities\?/);
  assert.equal(calls[1].method, "POST");
  assert.match(calls[1].path, /^\/user-activities\/search\?/);
  assert.match(JSON.stringify(calls[1].body), /336183/);
  assert.deepEqual(search, list);
  const [activity] = list.items;
  assert.equal(activity.activityId, "675715fe5567444ff61a1c52");
  assert.equal(activity.entityId, "336183");
  assert.deepEqual(activity.user, { id: "17", name: "actor@example.test" });
  assert.equal(activity.timestamp, "2026-12-09T19:08:01.973Z");
  assert.equal(activity.quantity, 0);
  assert.equal(activity.severity, "common");
  assert.equal(activity.eventType, "PICKUP_CREATED");
});

test("canonical activity fields win when a response includes source aliases", () => {
  const activity = normalizeUserActivity({
    activityId: "activity-1", id: "entity-1", origin: "invoice",
    description: "API description", description_for_user: "Legacy description",
    quantity: null, amount: "180.00", severity: "rare",
  });
  assert.equal(activity.activityId, "activity-1");
  assert.equal(activity.entityId, "entity-1");
  assert.equal(activity.origin, "invoice");
  assert.equal(activity.description, "API description");
  assert.equal(activity.quantity, null);
  assert.equal(activity.severity, "rare");
});

test("raw fallback keeps its activity key when no entity can be parsed", () => {
  const activity = normalizeUserActivity({
    id: 4547850, created_by: "actor", amount: " ", origin: "Constructor",
  });
  assert.equal(activity.activityId, "4547850");
  assert.equal(activity.entityId, "");
  assert.equal(activity.origin, "constructor");
  assert.equal(activity.quantity, null);
});
