#!/usr/bin/env node
/**
 * Simulate logistics flows used by the portal against a wipeable mock API:
 *
 *   1. Appointment daily-route assign / unassign
 *   2. Manual stop order (orderNumber) + automatic optimize (/route-optimizer/single)
 *   3. Barcode daily-route assign / unassign (RD delivery routes)
 *   4. Barcode status change
 *   5. Barcode container change
 *   6. Ensure employee ↔ user link for the signed-in actor (create + link if needed)
 *   7. Assign an invoice barcode via PUT /invoices/item/barcode/route/{routeId}
 *      onto an RD delivery daily route supervised by that employee (preserves or
 *      mints shared-trip numeric delivery.id); confirm assigned-barcodes visibility
 *   8. Delivery completion end-to-end: pay balance if needed → active policies →
 *      review → complete
 *   9. Priority: create an invoice with labels, assign one piece to a daily
 *      route, complete delivery, reload and confirm invoice + barcode directory
 *      agree on the delivered piece while siblings keep their prior status
 *  10. Priority: delete a container with assigned labels — locked/delivered
 *      pieces block status writes; a retry only writes remaining unlocked pieces
 *
 * Usage:
 *   EMSYS_TOKEN='<jwt>' npm run simulate:logistics
 *   See README.md for the focused barcode permission and readback check.
 *
 * Options (same as other API suites):
 *   --company <id>  --base-url <url>  --bearer  --keep  --skip-optimize  --skip-deliver
 *   --skip-priority    Skip priority invoice-delivery + container-delete cases
 *   --require-delivery Require the invoice→delivery scenario and verified cleanup
 *
 * Cleanup is the default: created fixtures are deleted and borrowed invoice
 * barcode routes are restored unless `--keep` is passed.
 */

import { randomUUID } from "node:crypto";
import { createApiSuite } from "./lib/api-suite.mjs";

const suite = createApiSuite({
  title: "Logistics flow simulator (assign / optimize / barcode / deliver)",
  usage: `  --keep              Keep fixtures (default: cleanup created + restore borrowed barcode routes)
  --skip-optimize     Skip route-optimizer/single
  --skip-deliver      Skip shared-trip assign + delivery completion
  --skip-priority     Skip invoice-label-through-delivery + container-delete cases
  --require-delivery  Require shared-trip assignment, delivery and catalog readback
  --verify-barcode-unassign  Run only barcode permission and readback checks against a loopback test API
  --daily-route-id    Existing RD delivery route in the disposable test company
`,
  options: {
    keep: { env: "EMSYS_SIM_KEEP", flag: "--keep" },
    skipOptimize: { env: "EMSYS_SIM_SKIP_OPTIMIZE", flag: "--skip-optimize" },
    skipDeliver: { env: "EMSYS_SIM_SKIP_DELIVER", flag: "--skip-deliver" },
    requireDelivery: { flag: "--require-delivery" },
    skipPriority: { env: "EMSYS_SIM_SKIP_PRIORITY", flag: "--skip-priority" },
    verifyBarcodeUnassign: { flag: "--verify-barcode-unassign" },
    dailyRouteId: { flag: "--daily-route-id", takesValue: true },
  },
});

suite.banner(suite.opts.verifyBarcodeUnassign ? ["Scenario: barcode route permission and readback"] : [
  `Cleanup:  ${suite.opts.keep ? "keep fixtures" : "yes (default)"}`,
  `Optimize: ${suite.opts.skipOptimize ? "skipped" : "enabled"}`,
  `Deliver:  ${suite.opts.skipDeliver ? "skipped" : "employee link + shared-trip assign + complete"}`,
  `Priority: ${suite.opts.skipPriority ? "skipped" : "invoice→delivery + container delete"}`,
]);

const { request, ok, check, pass, fail, note, rowsOf, extractId, stamp } = suite;
const owned = []; // { path } delete targets
const priorityBarcodeNumbers = new Set();
let priorityDeliveryVerified = false;
let retainedPriorityDelivery = null;

if (suite.opts.requireDelivery && suite.opts.verifyBarcodeUnassign) {
  fail("logistics options", 0, "Run --require-delivery and --verify-barcode-unassign separately.");
  suite.finish("Invalid options.");
}

if (suite.opts.skipCrud || (suite.opts.requireDelivery &&
  (suite.opts.skipPriority || suite.opts.skipDeliver || suite.opts.keep))) {
  fail("logistics options", 0, "The simulator writes fixtures. Required delivery also needs priority, delivery and cleanup enabled.");
  suite.finish("Invalid options.");
}

async function create(path, body, label) {
  const res = await request("POST", path, body);
  const id = extractId(res);
  if (ok(res) && id != null) {
    pass(label || `POST ${path}`, `id=${id}`);
    owned.push({ path: `${path}/${id}` });
    return { id, data: res.json?.data, body };
  }
  fail(label || `POST ${path}`, res.status, suite.errDetail(res));
  return null;
}

async function get(path) {
  const res = await request("GET", path);
  return ok(res) ? res.json?.data : null;
}

async function verifyBarcodeRouteClear(barcode, route, deniedHeaders) {
  const path = `/barcodes/${barcode.id}`;
  for (const method of ["PUT", "DELETE"]) {
    const assigned = await request("PUT", path, { number: barcode.body.number, route });
    if (!check(`assign barcode before ${method} clear`, assigned)) continue;
    const assignedReadback = await request("GET", path, undefined, deniedHeaders);
    if (!ok(assignedReadback) || String(assignedReadback.json?.data?.route?.id) !== route.id) {
      fail(`barcode route persisted before ${method} clear`, assignedReadback.status, suite.errDetail(assignedReadback));
      continue;
    }

    const unassignPath = method === "DELETE" ? `${path}/route` : path;
    const payload = method === "PUT" ? { number: barcode.body.number, route: null } : undefined;
    if (deniedHeaders) {
      const denied = await request(method, unassignPath, payload, deniedHeaders);
      if (denied.status === 403) pass(`${method} denied for the restricted actor`);
      else fail(`${method} denied for the restricted actor`, denied.status, "Expected HTTP 403.");

      const retained = await request("GET", path);
      if (!ok(retained) || retained.json?.data?.route?.id !== route.id ||
        Number(retained.json?.data?.status?.id) !== 6) {
        fail(`barcode still assigned after denied ${method}`, retained.status, "Expected the original route and CONDUCE status.");
        continue;
      }
      pass(`barcode still assigned after denied ${method}`);
    }

    const unassign = await request(method, unassignPath, payload);
    if (!check(`unassign barcode route via ${method}`, unassign)) continue;
    for (const [label, response] of [["response", unassign], ["GET readback", await request("GET", path)]]) {
      const cleared = response.json?.data;
      const checkLabel = `${method} clear verified on ${label}`;
      if (ok(response) && Number(cleared?.id) === Number(barcode.id) && cleared.route == null &&
        cleared.delivery == null && !cleared.tripNumber && Number(cleared.status?.id) === 5) {
        pass(checkLabel);
      } else {
        fail(checkLabel, response.status, "Expected the barcode in DEV-RD without route, delivery, or trip number.");
      }
    }
  }
}

async function verifyBarcodeUnassignOnly() {
  const { baseUrl, dailyRouteId, useBearer, token, keep } = suite.opts;
  const deniedToken = (process.env.EMSYS_BARCODE_ROUTE_DENIED_TOKEN ?? "").trim().replace(/^Bearer\s+/i, "");
  const target = URL.canParse(baseUrl) ? new URL(baseUrl) : null;
  const explicitCompany = process.argv.includes("--company") || Boolean(process.env.EMSYS_COMPANY_ID?.trim());
  if (!target || !["http:", "https:"].includes(target.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
    !explicitCompany || !suite.opts.companyId || !dailyRouteId || !deniedToken ||
    deniedToken === token.replace(/^Bearer\s+/i, "") || !useBearer || keep || suite.opts.skipCrud) {
    fail("barcode verification options", 0, "Use a loopback test API, a disposable company and daily route, --bearer, and distinct operator tokens. Fixture writes and cleanup are required.");
    return;
  }

  const route = await request("GET", `/vehicle-routes/${encodeURIComponent(dailyRouteId)}`);
  if (!check("read disposable daily-route fixture", route)) return;
  const statuses = await request("GET", "/barcodes/status-options");
  if (!check("read barcode fixture status options", statuses)) return;
  const warehouseStatus = rowsOf(statuses).find(({ id }) => Number(id) === 1);
  if (!warehouseStatus?.name) {
    fail("resolve barcode fixture status", statuses.status, "Expected the seeded ALM-NY status (ID 1).");
    return;
  }
  const barcode = await create("/barcodes", {
    number: `MOCKROUTE${stamp}`,
    status: { id: Number(warehouseStatus.id), name: warehouseStatus.name },
  }, "create disposable barcode");
  if (!barcode) return;
  const path = `/barcodes/${barcode.id}`;
  try {
    await verifyBarcodeRouteClear(barcode, {
      id: dailyRouteId,
      name: String(route.json?.data?.name ?? dailyRouteId),
    }, { Authorization: `Bearer ${deniedToken}` });
  } finally {
    check("delete disposable barcode", await request("DELETE", path));
    const readback = await request("GET", path);
    if (readback.status === 404) pass("verify disposable barcode cleanup");
    else fail("verify disposable barcode cleanup", readback.status, "Expected HTTP 404.");
  }
}

if (suite.opts.verifyBarcodeUnassign) {
  await verifyBarcodeUnassignOnly();
  suite.finish("Barcode route unassignment verification passed.");
  process.exit(0);
}

async function searchFirst(path, filters = [], sort) {
  const body = { filters, ...(sort ? { sort } : {}) };
  const res = await request("POST", `${path}?page=1&limit=20&offset=0`, body);
  if (!ok(res)) return { res, row: null };
  return { res, row: rowsOf(res)[0] ?? null };
}

function branchRef(branch) {
  if (!branch) return null;
  return {
    id: branch.id,
    code: branch.code ?? "NY",
    name: branch.name ?? "Branch",
  };
}

function employeeRef(employee) {
  if (!employee?.id) return null;
  return { id: Number(employee.id), name: String(employee.name ?? employee.id) };
}

function slim(ref) {
  if (!ref?.id) return null;
  return { id: ref.id, name: ref.name ?? String(ref.id) };
}

/** True when a barcode/appointment has a real route assignment (ignore empty ObjectId). */
function hasRoute(entity) {
  const id = String(entity?.route?.id ?? "").trim();
  return Boolean(id) && id !== "000000000000000000000000";
}

/** Delivery vehicle-routes expect container `{ id, number }` (name alone is not enough). */
function toContainerRef(container) {
  if (!container?.id) return null;
  return {
    id: container.id,
    number: String(container.containerNumber ?? container.number ?? container.name ?? container.id),
    ...(container.name ? { name: container.name } : {}),
  };
}

/** Synthetic 24-char hex ids for /route-optimizer/single (API unmarshals ObjectIDs). */
function oid(seed) {
  return String(seed)
    .replace(/\D/g, "")
    .padStart(24, "0")
    .slice(-24);
}

/** Minimal PNG for delivery receiver signature (raw base64, no data-URL prefix). */
const SIGNATURE_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function money(value) {
  return Math.round(Number(value ?? 0) * 100) / 100;
}

/** Invoice package-sequence id required by PUT /invoices/item/barcode/route/{id}. */
function packageSequenceFromInvoice(invoice, barcodeNumber) {
  const number = String(barcodeNumber ?? "").trim();
  const details = Array.isArray(invoice?.invoiceDetails)
    ? invoice.invoiceDetails
    : Array.isArray(invoice?.lineItems)
      ? invoice.lineItems
      : [];
  for (const detail of details) {
    const barcodes = detail?.barcodes ?? [];
    for (const barcode of barcodes) {
      if (String(barcode?.number ?? "").trim() !== number) continue;
      const seq = Number(barcode.packageSequence ?? barcode.id ?? barcode._id);
      if (Number.isSafeInteger(seq) && seq > 0 && seq <= 0xffffffff) return seq;
    }
  }
  return null;
}

/** Embedded invoice piece snapshot (catalog id optional for legacy RD rows). */
function invoicePieceByNumber(invoice, barcodeNumber) {
  const number = String(barcodeNumber ?? "").trim();
  const details = Array.isArray(invoice?.invoiceDetails)
    ? invoice.invoiceDetails
    : Array.isArray(invoice?.lineItems)
      ? invoice.lineItems
      : [];
  for (const detail of details) {
    for (const barcode of detail?.barcodes ?? []) {
      if (String(barcode?.number ?? "").trim() !== number) continue;
      return barcode;
    }
  }
  return null;
}

async function loadActivePolicyIds() {
  const active = await request("GET", "/invoice-policies/active");
  if (ok(active)) {
    return rowsOf(active)
      .map((row) => Number(row.id))
      .filter((id) => Number.isSafeInteger(id) && id > 0);
  }
  const listed = await request("GET", "/invoice-policies?page=1&limit=50");
  return rowsOf(listed)
    .filter((row) => row.active !== false)
    .map((row) => Number(row.id))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
}

// ---------------------------------------------------------------------------
// Prerequisites
// ---------------------------------------------------------------------------
console.log("\n=== Prerequisites ===");
const me = await request("GET", "/users/current");
if (!check("GET /users/current", me, (r) => `id=${r.json?.data?.id}`)) {
  suite.finish("Auth failed.");
  process.exit(1);
}
const actorUser = me.json?.data ?? {};
const actorUserId = Number(actorUser.id ?? 0);

const linkedEmployeeRes = await request("POST", "/employees/search?page=1&limit=5&offset=0", {
  filters: [
    { field: "user.id", operator: "eq", value: actorUserId },
    { field: "active", operator: "neq", value: false },
  ],
});
let actorEmployee = rowsOf(linkedEmployeeRes).find((row) => Number(row.user?.id) === actorUserId) ?? null;

const branches = rowsOf(await request("GET", "/branches?page=1&limit=10"));
const vehicles = rowsOf(await request("GET", "/vehicles?page=1&limit=10"));
const employees = rowsOf(await request("GET", "/employees?page=1&limit=20"));
const containers = rowsOf(await request("GET", "/containers?page=1&limit=5"));
const statuses = rowsOf(await request("GET", "/barcode-statuses?page=1&limit=20"));
const crews = rowsOf(await request("GET", "/routes?page=1&limit=10&sort=createdAt:desc"));

const nyBranch =
  branches.find((b) => String(b.code ?? "").toUpperCase() === "NY") ??
  branches.find((b) => !String(b.code ?? "").toUpperCase().includes("RD")) ??
  branches[0];
const rdBranch =
  branches.find((b) => String(b.code ?? "").toUpperCase() === "RD") ??
  branches.find((b) => /tenares|rd/i.test(String(b.name ?? ""))) ??
  branches[1] ??
  branches[0];

if (branches.length) pass("branches available", String(branches.length));
else fail("branches available", 0, "none");
if (vehicles.length) pass("vehicles available", String(vehicles.length));
else fail("vehicles available", 0, "none");
if (employees.length) pass("employees available", String(employees.length));
else fail("employees available", 0, "none");

if (!nyBranch || !vehicles[0] || employees.length < 1) {
  fail("prerequisites", 0, "need branch + vehicle + employee");
  suite.finish("Logistics simulation aborted.");
  process.exit(1);
}

console.log("\n=== Employee / user linking ===");
if (actorEmployee?.id) {
  pass(
    "actor already linked to employee",
    `employee=${actorEmployee.id} name=${actorEmployee.name ?? "—"} user=${actorUserId}`,
  );
} else if (actorUserId) {
  // Create + link a throwaway employee so assigned-only delivery scope can resolve.
  const createdEmp = await create(
    "/employees",
    {
      name: String(actorUser.name ?? actorUser.fullName ?? `MOCK LOG EMP ${stamp}`),
      active: true,
      branch: branchRef(actorUser.branch ?? nyBranch),
    },
    "create employee for current user",
  );
  if (createdEmp?.id) {
    const link = await request("PUT", `/employees/${createdEmp.id}/user-link`, {
      userId: actorUserId,
    });
    if (check("link employee to current user", link)) {
      actorEmployee = (await get(`/employees/${createdEmp.id}`)) ?? {
        id: createdEmp.id,
        name: createdEmp.body?.name,
        user: { id: actorUserId },
      };
      const verify = await request("POST", "/employees/search?page=1&limit=5&offset=0", {
        filters: [{ field: "user.id", operator: "eq", value: actorUserId }],
      });
      const linked = rowsOf(verify).find((row) => Number(row.user?.id) === actorUserId);
      if (linked?.id) {
        pass("employee↔user link searchable", `employee=${linked.id} user=${actorUserId}`);
      } else {
        note("employee linked but search by user.id did not return the row");
      }
    }
  }
} else {
  note("No current user id — cannot create employee link");
}
if (actorEmployee?.id) {
  pass(
    "actor linked employee",
    `employee=${actorEmployee.id} name=${actorEmployee.name ?? "—"} user=${actorEmployee.user?.id ?? actorUserId}`,
  );
} else {
  note("No employee linked to current user — assigned-delivery scope may stay empty for assigned-only grants");
}

const statusAlmNy =
  statuses.find((s) => String(s.name ?? "").toUpperCase() === "ALM-NY") ?? statuses[0];
const statusAlt =
  statuses.find((s) => Number(s.id) !== Number(statusAlmNy?.id)) ?? statusAlmNy;
const statusConduce =
  statuses.find((s) => String(s.name ?? "").toUpperCase() === "CONDUCE") ??
  statuses.find((s) => Number(s.id) === 6);
const container = containers[0];

// Ensure a route crew exists
let crew = crews[0];
if (!crew?.id) {
  const refs = employees.slice(0, 2).map(employeeRef).filter(Boolean);
  crew = (
    await create(
      "/routes",
      { active: true, branch: branchRef(nyBranch), employees: refs },
      "create throwaway route crew",
    )
  )?.data;
}
if (!crew?.id) {
  note("No route crew — appointment/daily-route steps may skip");
}

const crewEmployees = (crew?.employees ?? employees.slice(0, 2)).map(employeeRef).filter(Boolean);
const actorEmpRef = employeeRef(actorEmployee);
// Delivery routes used for assigned-barcodes must be supervised by the signed-in user's employee.
const driver = crewEmployees[0] ?? actorEmpRef;
const supervisor = actorEmpRef ?? crewEmployees[1] ?? driver;
const deliveryCrewEmployees = [
  ...(supervisor ? [supervisor] : []),
  ...crewEmployees.filter((emp) => Number(emp.id) !== Number(supervisor?.id)),
].slice(0, 3);
if (supervisor && !deliveryCrewEmployees.some((emp) => Number(emp.id) === Number(supervisor.id))) {
  deliveryCrewEmployees.unshift(supervisor);
}

function dailyRouteBody({ routeType, branch, date, containerRef, rate, forDeliveryAssign = false }) {
  const people = forDeliveryAssign ? deliveryCrewEmployees : crewEmployees;
  const routeDriver = forDeliveryAssign ? supervisor ?? driver : driver;
  const routeSupervisor = forDeliveryAssign ? supervisor ?? driver : supervisor;
  return {
    routeType,
    active: true,
    name: `MOCK LOG ${routeType} ${stamp}`,
    branch: branchRef(branch),
    date,
    route: crew?.id ? { id: String(crew.id), name: String(crew.name ?? crew.id) } : undefined,
    vehicle: { id: String(vehicles[0].id), name: String(vehicles[0].name ?? vehicles[0].id) },
    employees: people.map((emp, i) => ({
      id: emp.id,
      name: emp.name,
      role:
        Number(emp.id) === Number(routeSupervisor?.id)
          ? "supervisor"
          : Number(emp.id) === Number(routeDriver?.id)
            ? "driver"
            : i === 0
              ? "driver"
              : "helper",
      ...(Number(emp.id) === Number(routeSupervisor?.id) && Number(emp.id) === Number(routeDriver?.id)
        ? { roles: ["driver", "supervisor"] }
        : {}),
    })),
    driver: slim(routeDriver),
    supervisor: slim(routeSupervisor),
    ...(routeType === "delivery" && containerRef ? { container: toContainerRef(containerRef) } : {}),
    ...(routeType === "delivery" ? { rate: rate ?? 0 } : {}),
  };
}

function farDate(offsetDays) {
  const day = (Number(String(stamp).slice(-3)) + offsetDays) % 28 + 1;
  const month = ((Number(String(stamp).slice(-5, -3)) || 1) + offsetDays) % 12 + 1;
  return `2099-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T00:00:00Z`;
}

// ---------------------------------------------------------------------------
// 1) Appointment assign / unassign on a pickup daily route
// ---------------------------------------------------------------------------
console.log("\n=== Appointments: daily-route assign / unassign ===");
const pickupDate = farDate(1);
const pickupRoute = await create(
  "/vehicle-routes",
  dailyRouteBody({ routeType: "pickup", branch: nyBranch, date: pickupDate }),
  "create pickup daily route",
);

const apptDay = pickupDate.slice(0, 10);
const apptA = await create(
  "/pickups",
  {
    date: apptDay,
    branch: branchRef(nyBranch),
    sender: { name: `MOCK LOG Sender A ${stamp}`, customerType: 1, phone1: "555-1111" },
    receiver: { name: `MOCK LOG Receiver A ${stamp}`, customerType: 2, phone1: "555-2222" },
    purpose: `MOCK LOG appt A ${stamp}`,
  },
  "create appointment A",
);
const apptB = await create(
  "/pickups",
  {
    date: apptDay,
    branch: branchRef(nyBranch),
    sender: { name: `MOCK LOG Sender B ${stamp}`, customerType: 1, phone1: "555-3333" },
    receiver: { name: `MOCK LOG Receiver B ${stamp}`, customerType: 2, phone1: "555-4444" },
    purpose: `MOCK LOG appt B ${stamp}`,
  },
  "create appointment B",
);

if (pickupRoute?.id && apptA?.id && apptB?.id) {
  const assign = await request("PUT", `/pickups/route/${pickupRoute.id}`, {
    pickupIds: [Number(apptA.id), Number(apptB.id)],
  });
  check("assign appointments to pickup daily route", assign);

  const readA = await get(`/pickups/${apptA.id}`);
  const readB = await get(`/pickups/${apptB.id}`);
  if (String(readA?.route?.id) === String(pickupRoute.id)) pass("appointment A route persisted");
  else fail("appointment A route persisted", 0, `route=${readA?.route?.id}`);
  if (String(readB?.route?.id) === String(pickupRoute.id)) pass("appointment B route persisted");
  else fail("appointment B route persisted", 0, `route=${readB?.route?.id}`);

  // Manual optimize: set order numbers
  const manual1 = await request("PUT", `/pickups/${apptA.id}`, { orderNumber: 1 });
  const manual2 = await request("PUT", `/pickups/${apptB.id}`, { orderNumber: 2 });
  check("manual stop order appointment A → 1", manual1);
  check("manual stop order appointment B → 2", manual2);

  // Automatic optimize (geo required). Use synthetic NYC points when addresses lack geo.
  if (!suite.opts.skipOptimize) {
    console.log("\n=== Route optimizer (automatic) ===");
    const stopOidA = oid(`a${apptA.id}${stamp}`);
    const stopOidB = oid(`b${apptB.id}${stamp}`);
    const pickupByOid = new Map([
      [stopOidA, apptA.id],
      [stopOidB, apptB.id],
    ]);
    const optimizeBody = {
      start: {
        id: oid(`start${stamp}`),
        location: { type: "Point", coordinates: [-73.9857, 40.7484] },
      },
      end: {
        id: oid(`end${stamp}`),
        location: { type: "Point", coordinates: [-73.9857, 40.758] },
      },
      stops: [
        {
          id: stopOidA,
          location: { type: "Point", coordinates: [-73.97, 40.75] },
        },
        {
          id: stopOidB,
          location: { type: "Point", coordinates: [-73.98, 40.76] },
        },
      ],
    };
    const optimized = await request("POST", "/route-optimizer/single", optimizeBody);
    if (optimized.status === 503 || /optimizer service is unavailable/i.test(suite.errDetail(optimized))) {
      note(`POST /route-optimizer/single unavailable in this environment — ${suite.errDetail(optimized)}`);
    } else if (check("POST /route-optimizer/single", optimized, (r) => `routes=${r.json?.data?.routes?.length ?? 0}`)) {
      const ordered = optimized.json?.data?.routes?.[0]?.addresses ?? [];
      for (let i = 0; i < ordered.length; i += 1) {
        const addressId = String(ordered[i]?.id ?? "");
        const pickupId = pickupByOid.get(addressId);
        const orderNumber = Number(ordered[i]?.routeOrder ?? i + 1);
        if (pickupId == null) continue;
        const save = await request("PUT", `/pickups/${pickupId}`, { orderNumber });
        check(`persist optimized order pickup ${pickupId} → ${orderNumber}`, save);
      }
    }
  }

  const unassignA = await request("DELETE", `/pickups/${apptA.id}/route`);
  check("unassign appointment A (DELETE /pickups/{id}/route)", unassignA);
  const afterUnassign = await get(`/pickups/${apptA.id}`);
  if (!afterUnassign?.route?.id) pass("appointment A route cleared");
  else fail("appointment A route cleared", 0, `still route=${afterUnassign.route.id}`);
} else {
  note("Skipped appointment assign — missing pickup route or appointments");
}

// ---------------------------------------------------------------------------
// 2) Barcode assign / unassign / status / container on delivery daily route
// ---------------------------------------------------------------------------
console.log("\n=== Barcodes: route / status / container ===");
let deliveryRoute = null;
const deliverySample = rowsOf(
  await request("POST", "/vehicle-routes/search?page=1&limit=5&offset=0", {
    filters: [{ field: "routeType", operator: "eq", value: "delivery" }],
    sort: [{ field: "date", direction: "desc" }],
  }),
).find((row) => row.container?.id);

// Prefer a CONDUCE piece that already has numeric delivery.id on the RD delivery
// branch (portal barcode assign uses RD daily routes). Scalar assign currently
// stamps route/tripNumber but does not always mint delivery.id for fresh
// EN TRANSITO embeds — reassigning a delivery-bearing piece keeps delivery.id
// and still exercises PUT /invoices/item/barcode/route/{routeId} + complete.
let invoiceBarcode = null;
let invoiceForAssign = null;
let packageSequence = null;
const deliveryBranch = rdBranch ?? nyBranch;

const assignedSeed = rowsOf(await request("GET", "/deliveries/assigned-barcodes?limit=100"));
for (const row of assignedSeed) {
  if (!(Number(row?.delivery?.id) > 0)) continue;
  if (Number(row?.status?.id) !== 6 && String(row?.status?.name ?? "").toUpperCase() !== "CONDUCE") {
    continue;
  }
  if (money(row?.invoice?.balance) !== 0) continue;
  const invoiceId = String(row?.invoice?.id ?? "").trim();
  if (!invoiceId || invoiceId === "000000000000000000000000") continue;
  const invoice = await get(`/invoices/${invoiceId}`);
  if (!invoice?.container?.id) continue;
  if (
    deliveryBranch?.id != null &&
    invoice.branch?.id != null &&
    Number(invoice.branch.id) !== Number(deliveryBranch.id)
  ) {
    continue;
  }
  if (Number(invoice.container.id) !== Number(row.container?.id ?? invoice.container.id)) continue;
  const seq = packageSequenceFromInvoice(invoice, row.number);
  if (seq == null) continue;
  const embedded = invoicePieceByNumber(invoice, row.number);
  const catalogObjectId = String(row.barcodeId ?? embedded?.barcodeId ?? "").trim();
  const hasCatalogObjectId =
    Boolean(catalogObjectId) &&
    /^[a-f\d]{24}$/i.test(catalogObjectId) &&
    !/^0{24}$/.test(catalogObjectId);
  // Assigned-list `id` is the package sequence for legacy embeds — not a /barcodes catalog id.
  invoiceBarcode = {
    id: hasCatalogObjectId && Number(row.id) > 0 ? Number(row.id) : null,
    number: row.number,
    invoice: { id: invoiceId, number: invoice.number ?? row.invoice?.number },
    invoiceNumber: invoice.number ?? row.invoice?.number,
    container: row.container ?? invoice.container,
    status: row.status ?? embedded?.status,
    route: row.route ?? embedded?.route,
    delivery: row.delivery ?? embedded?.delivery,
  };
  invoiceForAssign = invoice;
  packageSequence = seq;
  break;
}

// Fallback: RD invoice embeds with package sequence (may lack delivery.id until assign).
if (!invoiceBarcode || packageSequence == null) {
  const rdInvoices = rowsOf(
    await request("POST", "/invoices/search?page=1&limit=30&offset=0", {
      filters: [
        ...(deliveryBranch?.id != null
          ? [{ field: "branch.id", operator: "eq", value: Number(deliveryBranch.id) }]
          : []),
        { field: "registration", operator: "eq", value: "completed" },
        { field: "balance", operator: "eq", value: 0 },
      ],
      sort: [{ field: "createdAt", direction: "desc" }],
    }),
  );
  for (const row of rdInvoices) {
    const invoice = await get(`/invoices/${row.id}`);
    if (!invoice?.container?.id) continue;
    for (const detail of invoice.invoiceDetails ?? []) {
      for (const barcode of detail?.barcodes ?? []) {
        if (Number(barcode?.status?.id) === 7) continue;
        const seq = Number(barcode.packageSequence ?? barcode.id ?? barcode._id);
        if (!(Number.isSafeInteger(seq) && seq > 0 && seq <= 0xffffffff)) continue;
        if (Number(barcode.container?.id) !== Number(invoice.container.id)) continue;
        invoiceBarcode = {
          id: null,
          number: barcode.number,
          invoice: { id: String(invoice.id), number: invoice.number },
          invoiceNumber: invoice.number,
          container: barcode.container ?? invoice.container,
          status: barcode.status,
          route: barcode.route,
          delivery: barcode.delivery,
        };
        invoiceForAssign = invoice;
        packageSequence = seq;
        break;
      }
      if (packageSequence != null) break;
    }
    if (packageSequence != null) break;
  }
}

if (invoiceBarcode?.number && packageSequence != null) {
  pass(
    "invoice barcode for user assign",
    `number=${invoiceBarcode.number} invoice=${invoiceBarcode.invoice?.number ?? invoiceBarcode.invoiceNumber} pieceId=${packageSequence} branch=${invoiceForAssign?.branch?.code ?? invoiceForAssign?.branch?.id ?? "—"} container=${invoiceBarcode.container?.id} delivery=${invoiceBarcode.delivery?.id ?? "—"}`,
  );
} else {
  note(
    "No same-branch invoice barcode with package sequence — shared-trip assign/complete may skip",
  );
}
const deliveryContainerRef =
  toContainerRef(invoiceBarcode?.container) ??
  toContainerRef(invoiceForAssign?.container) ??
  toContainerRef(deliverySample?.container) ??
  toContainerRef(container);
const deliveryRouteRate = Math.max(1, Number(deliverySample?.rate) || 0);

if (deliveryContainerRef?.id && deliveryBranch) {
  deliveryRoute = await create(
    "/vehicle-routes",
    dailyRouteBody({
      routeType: "delivery",
      branch: deliveryBranch,
      date: farDate(3),
      containerRef: deliveryContainerRef,
      rate: deliveryRouteRate,
      forDeliveryAssign: true,
    }),
    "create delivery daily route (actor supervisor)",
  );
  if (deliveryRoute?.id && supervisor?.id) {
    const createdRoute = await get(`/vehicle-routes/${deliveryRoute.id}`);
    const supervisedByActor =
      Number(createdRoute?.supervisor?.id) === Number(supervisor.id) ||
      (createdRoute?.employees ?? []).some(
        (emp) =>
          Number(emp.id) === Number(supervisor.id) &&
          (String(emp.role ?? "").toLowerCase() === "supervisor" ||
            (emp.roles ?? []).map((role) => String(role).toLowerCase()).includes("supervisor")),
      );
    if (supervisedByActor) pass("delivery route supervised by actor employee", `employee=${supervisor.id}`);
    else note(`delivery route supervisor=${createdRoute?.supervisor?.id ?? "—"} (wanted ${supervisor.id})`);
  }
} else {
  fail("create delivery daily route fixture", 0, "An RD branch and container are required to verify barcode route clears.");
}

const barcodeStatus = statusAlmNy ? { id: Number(statusAlmNy.id), name: statusAlmNy.name } : null;
const barcode = await create(
  "/barcodes",
  {
    number: `MOCKLOG${stamp}`,
    ...(barcodeStatus ? { status: barcodeStatus } : {}),
    ...(container ? { container: toContainerRef(container) } : {}),
  },
  "create throwaway barcode",
);

if (barcode?.id) {
  if (deliveryRoute?.id) {
    await verifyBarcodeRouteClear(barcode, {
      id: String(deliveryRoute.id),
      name: String(deliveryRoute.data?.name ?? deliveryRoute.id),
    });
  }

  if (statusAlt && barcodeStatus) {
    const statusChange = await request("PUT", `/barcodes/${barcode.id}`, {
      number: barcode.body.number,
      status: { id: Number(statusAlt.id), name: statusAlt.name },
      ...(container ? { container: toContainerRef(container) } : {}),
    });
    check(`change barcode status → ${statusAlt.name}`, statusChange);
  }

  if (containers[1]) {
    const containerChange = await request("PUT", `/barcodes/${barcode.id}`, {
      number: barcode.body.number,
      ...(barcodeStatus ? { status: barcodeStatus } : {}),
      container: toContainerRef(containers[1]),
    });
    check(`change barcode container → ${containers[1].name ?? containers[1].id}`, containerChange);
  } else {
    note("Only one container available — container-change skipped");
  }
}

// ---------------------------------------------------------------------------
// 3) Shared-trip assign (creates/preserves delivery.id) + assigned-barcodes
// ---------------------------------------------------------------------------
let assignedInvoiceBarcode = null;
let completedDelivery = false;
if (!suite.opts.skipDeliver && !suite.opts.requireDelivery) {
  console.log("\n=== Assign delivery barcode (shared trip) ===");
  if (!deliveryRoute?.id) {
    note("No delivery route — assign-to-user skipped");
  } else if (!invoiceBarcode?.number || packageSequence == null) {
    note("No invoice-owned piece with package sequence — shared-trip assign skipped");
  } else if (!supervisor?.id) {
    note("No actor employee — cannot scope assigned-deliveries to this user");
  } else {
    const previousRoute = hasRoute(invoiceBarcode) ? { ...invoiceBarcode.route } : null;
    const previousStatus = invoiceBarcode.status
      ? { id: Number(invoiceBarcode.status.id), name: invoiceBarcode.status.name }
      : null;
    const previousDeliveryId = Number(invoiceBarcode.delivery?.id) > 0 ? Number(invoiceBarcode.delivery.id) : null;
    const catalogId = Number(invoiceBarcode.id) > 0 ? Number(invoiceBarcode.id) : null;
    // Clear prior unfinished route so shared-trip moves do not 409 (catalog rows only).
    if (catalogId && hasRoute(invoiceBarcode)) {
      let clearPrior = await request("DELETE", `/barcodes/${catalogId}/route`);
      if (clearPrior.status === 404 || clearPrior.status === 405) {
        clearPrior = await request("PUT", `/barcodes/${catalogId}`, {
          number: invoiceBarcode.number,
          status: invoiceBarcode.status,
          container: toContainerRef(invoiceBarcode.container),
          route: null,
        });
      }
      if (!ok(clearPrior)) {
        note(`could not clear prior route on ${invoiceBarcode.number} — ${suite.errDetail(clearPrior)}`);
      }
    }

    // Portal-aligned: bulk assign creates/joins numeric delivery for the daily route.
    const assignToUser = await request(
      "PUT",
      `/invoices/item/barcode/route/${deliveryRoute.id}`,
      { barcodeIds: [packageSequence] },
    );
    if (
      check(
        `PUT /invoices/item/barcode/route/{id} piece=${packageSequence}`,
        assignToUser,
        (res) =>
          `trips=${res.json?.data?.trips?.length ?? "—"} assigned=${res.json?.data?.assignedCount ?? "—"}`,
      )
    ) {
      const invoiceLive = await get(
        `/invoices/${invoiceBarcode.invoice?.id ?? invoiceForAssign?.id}`,
      );
      const embedded = invoicePieceByNumber(invoiceLive, invoiceBarcode.number);
      const catalogLive = catalogId ? await get(`/barcodes/${catalogId}`) : null;
      const deliveryId =
        Number(embedded?.delivery?.id) ||
        Number(catalogLive?.delivery?.id) ||
        previousDeliveryId ||
        null;
      assignedInvoiceBarcode = {
        id: catalogId,
        number: invoiceBarcode.number,
        previousRoute,
        previousStatus,
        previousDeliveryId,
        container: toContainerRef(invoiceBarcode.container),
        invoiceId: String(invoiceBarcode.invoice?.id ?? invoiceForAssign?.id ?? ""),
        deliveryId,
        packageSequence,
      };
      if (deliveryId) {
        pass(
          "shared-trip delivery.id ready",
          `delivery=${deliveryId} number=${invoiceBarcode.number} route=${embedded?.route?.id ?? deliveryRoute.id}`,
        );
        if (!embedded?.delivery?.id && !catalogLive?.delivery?.id && previousDeliveryId) {
          note(
            "assign kept prior delivery.id (scalar did not rewrite delivery on route stamp)",
          );
        }
      } else {
        note(
          "assign set route but no delivery.id — scalar AssignBarcodesRoute did not mint sharedRouteDelivery; completion needs a delivery-bearing piece",
        );
      }

      const listed = await request("POST", "/deliveries/assigned-barcodes/search?page=1&limit=5&offset=0", {
        filters: [{ field: "number", operator: "eq", value: invoiceBarcode.number }],
      });
      if (check("POST /deliveries/assigned-barcodes/search (assigned piece)", listed)) {
        const row = rowsOf(listed).find((entry) => String(entry.number) === String(invoiceBarcode.number));
        if (row && String(row.route?.id) === String(deliveryRoute.id)) {
          pass(
            "assigned-barcodes includes actor-supervised piece",
            `number=${row.number} route=${row.route?.id} delivery=${row.delivery?.id ?? "—"} invoice=${row.invoice?.id ?? row.invoiceNumber}`,
          );
          if (row.delivery?.id && !assignedInvoiceBarcode.deliveryId) {
            assignedInvoiceBarcode.deliveryId = row.delivery.id;
          }
        } else if (row) {
          note(`piece listed but route=${row.route?.id ?? "—"} (wanted ${deliveryRoute.id})`);
          if (row.delivery?.id && !assignedInvoiceBarcode.deliveryId) {
            assignedInvoiceBarcode.deliveryId = row.delivery.id;
          }
        } else if (deliveryId) {
          // CONDUCE + delivery pieces should list under assigned-only supervisor scope.
          fail("assigned-barcodes includes actor-supervised piece", 0, "search returned no matching row");
        } else {
          note("assigned-barcodes empty — expected when assign did not reach CONDUCE + delivery.id");
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 4) Delivery completion end-to-end
// ---------------------------------------------------------------------------
if (!suite.opts.skipDeliver && !suite.opts.requireDelivery) {
  console.log("\n=== Delivery completion ===");
  const assigned = await request("GET", "/deliveries/assigned-barcodes?limit=10");
  if (ok(assigned)) {
    pass("GET /deliveries/assigned-barcodes", suite.summarizeList(assigned));
  } else {
    fail("GET /deliveries/assigned-barcodes", assigned.status, suite.errDetail(assigned));
  }

  const rows = ok(assigned) ? rowsOf(assigned) : [];
  const mine =
    (assignedInvoiceBarcode &&
      rows.find((row) => String(row.number) === String(assignedInvoiceBarcode.number))) ||
    rows.find((row) => row?.delivery?.id && row?.invoice?.id && row?.route?.id);

  const deliveryId = Number(mine?.delivery?.id ?? assignedInvoiceBarcode?.deliveryId ?? 0);
  const invoiceId = String(mine?.invoice?.id ?? assignedInvoiceBarcode?.invoiceId ?? "").trim();

  if (!(deliveryId > 0 && invoiceId)) {
    note("No numeric delivery.id + invoice for completion — skipped");
  } else {
    pass(
      "delivery work ready for completion",
      `number=${mine?.number ?? assignedInvoiceBarcode?.number} delivery=${deliveryId} invoice=${invoiceId}`,
    );

    // Completion requires authoritative invoice balance === 0.
    let invoiceLive = await get(`/invoices/${invoiceId}`);
    let balance = money(invoiceLive?.balance);
    if (balance > 0) {
      const methods = rowsOf(await request("GET", "/payment-methods?page=1&limit=20"));
      const cash =
        methods.find((row) => String(row.name ?? "").toUpperCase() === "CASH") ?? methods[0];
      const closeouts = rowsOf(
        await request("POST", "/income-statements/search?page=1&limit=5&offset=0", {
          filters: [
            { field: "status", operator: "eq", value: "OPEN" },
            ...(invoiceLive?.branch?.id
              ? [{ field: "branch.id", operator: "eq", value: invoiceLive.branch.id }]
              : []),
          ],
        }),
      );
      const closeout = closeouts[0];
      if (cash && closeout?.id) {
        const pay = await request("POST", "/journals", {
          branch: invoiceLive?.branch ? { id: invoiceLive.branch.id } : undefined,
          currency: closeout.currency ?? "USD",
          rate: closeout.rate ?? 1,
          transactionType: "PAYMENT",
          invoiceId,
          amount: balance,
          paymentMethod: { id: cash.id, name: cash.name },
          description: `MOCK LOG complete pay ${stamp}`,
          allowDuplicatePayment: true,
        });
        if (check(`POST /journals PAYMENT (clear balance ${balance})`, pay)) {
          invoiceLive = await get(`/invoices/${invoiceId}`);
          balance = money(invoiceLive?.balance);
        }
      } else {
        note("Cannot clear invoice balance — missing CASH method or open closeout");
      }
    }

    if (balance !== 0) {
      note(`invoice balance=${balance} — completion requires 0; skipped complete`);
    } else {
      const policyIds = await loadActivePolicyIds();
      if (policyIds.length) {
        pass("active invoice policies for completion", `count=${policyIds.length}`);
      } else {
        note("No active invoice policies — completing with empty policyIds");
      }
      const review = await request("GET", `/deliveries/${deliveryId}/invoices/${invoiceId}/items`);
      if (!check("GET delivery review items", review, () => `delivery=${deliveryId}`)) {
        note(`delivery review failed — ${suite.errDetail(review)}`);
      } else {
        const reviewData = review.json?.data ?? {};
        const barcodeIds = (reviewData.barcodes ?? [])
          .map((row) => String(row.barcodeId ?? "").trim())
          .filter((id) => /^[a-f\d]{24}$/i.test(id) && !/^0{24}$/.test(id));
        const legacyBarcodeIds = (reviewData.barcodes ?? [])
          .map((row) => Number(row.legacyId))
          .filter((id) => Number.isSafeInteger(id) && id > 0);
        if (!barcodeIds.length && !legacyBarcodeIds.length) {
          fail("delivery review barcodes", 0, "review returned no barcode identities");
        } else {
          const complete = await request(
            "POST",
            `/deliveries/${deliveryId}/invoices/${invoiceId}/complete`,
            {
              requestId: randomUUID(),
              barcodeIds,
              ...(legacyBarcodeIds.length ? { legacyBarcodeIds } : {}),
              documentIds: [],
              policyIds,
              agreed: true,
              receiverSignature: {
                signerName: `MOCK Receiver ${stamp}`,
                data: SIGNATURE_PNG_B64,
                contentType: "image/png",
                idNumber: `ID${String(stamp).slice(-8)}`,
              },
            },
          );
          if (
            check(
              "POST delivery complete",
              complete,
              (res) =>
                `delivered=${res.json?.data?.deliveredCount ?? "—"} signature=${res.json?.data?.signatureId ?? "—"}`,
            )
          ) {
            completedDelivery = true;
            const pieceNumber = String(
              assignedInvoiceBarcode?.number ?? mine?.number ?? "",
            ).trim();
            let statusName = "";
            let statusId = 0;
            // Prefer invoice embed — assigned-list `id` is often the package sequence, not a catalog row.
            if (invoiceId && pieceNumber) {
              const invoiceAfter = await get(`/invoices/${invoiceId}`);
              const embedded = invoicePieceByNumber(invoiceAfter, pieceNumber);
              statusName = String(embedded?.status?.name ?? "").toUpperCase();
              statusId = Number(embedded?.status?.id);
            }
            if (!statusName && !statusId) {
              const catalogId = Number(assignedInvoiceBarcode?.id ?? mine?.id);
              if (catalogId > 0) {
                const after = await get(`/barcodes/${catalogId}`);
                statusName = String(after?.status?.name ?? "").toUpperCase();
                statusId = Number(after?.status?.id);
              }
            }
            if (statusName === "ENTREGADO" || statusId === 7) {
              pass("barcode status after complete", statusName || String(statusId));
            } else {
              note(`barcode status after complete=${statusName || statusId || "—"} (expected ENTREGADO)`);
            }
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Priority case 2: invoice label through delivery (owned multi-piece invoice)
// ---------------------------------------------------------------------------
let priorityInvoiceId = null;
let priorityContainerId = null;
if (!suite.opts.skipPriority && !suite.opts.skipDeliver) {
  console.log("\n=== Priority: invoice label through delivery ===");
  const senderSample = rowsOf(
    await request("POST", "/customers/search?page=1&limit=5&offset=0", {
      filters: [{ field: "customerType", operator: "eq", value: 1 }],
    }),
  )[0];
  const employeesForInvoice = rowsOf(await request("GET", "/employees?page=1&limit=5"));
  // Invoice numbering requires container names like `66-26` / `812345-26` (not MOCK labels).
  const numberingName = (c) => String(c?.name ?? c?.number ?? c?.containerNumber ?? "");
  const looksLikeInvoiceContainer = (c) => /^\d{1,6}-\d{2}$/.test(numberingName(c));
  let invoiceContainer =
    [container, deliveryContainerRef, ...(containers ?? [])]
      .map((c) => toContainerRef(c))
      .find((c) => looksLikeInvoiceContainer(c)) ?? null;
  if (!invoiceContainer?.id) {
    const yy = new Date().getUTCFullYear().toString().slice(-2);
    const seedName = `${800000 + (Number(String(stamp).replace(/\D/g, "").slice(-5)) % 199999)}-${yy}`;
    const seeded = await create(
      "/containers",
      {
        name: seedName,
        containerNumber: seedName,
        booking: `PW${String(stamp).slice(-8)}`,
        cost: 0,
        departureDate: new Date().toISOString(),
        arrivalDate: new Date().toISOString(),
        active: true,
      },
      "priority create invoice-numbering container",
    );
    if (seeded?.id) {
      invoiceContainer = toContainerRef({
        id: seeded.id,
        name: seeded.data?.name ?? seedName,
        containerNumber: seeded.data?.containerNumber ?? seedName,
        number: seeded.data?.containerNumber ?? seedName,
      });
    }
  }
  const invoiceEmployee = slim(employeesForInvoice[0] ?? actorEmployee ?? driver);
  let priorityBranch;
  let priorityDate;
  for (const branch of [rdBranch, nyBranch]) {
    if (!branch?.id) continue;
    const context = await get(`/income-statements/context?branchId=${branch.id}`);
    if (String(context?.current?.status).toUpperCase() === "OPEN" && /^\d{4}-\d{2}-\d{2}$/.test(context.today)) {
      priorityBranch = branch;
      priorityDate = context.today;
      break;
    }
  }
  if (!invoiceContainer?.id || !invoiceEmployee?.id || !priorityBranch) {
    note("Priority invoice→delivery skipped — need a container, employee and a branch with today's open closeout");
  } else {
    const invoiceNumber = `PW-DEL-${stamp}`.slice(0, 24);
    const createdInvoice = await create(
      "/invoices",
      {
        number: invoiceNumber,
        date: priorityDate,
        branch: branchRef(priorityBranch),
        cost: 0,
        payment: 0,
        balance: 0,
        discount: 0,
        surcharge: 0,
        paidStatus: "PAID",
        employee: invoiceEmployee,
        container: invoiceContainer,
        sender: {
          name: senderSample?.name ?? `MOCK Sender ${stamp}`,
          customerType: 1,
          phone1: senderSample?.phone1 ?? "555-0100",
        },
        receiver: {
          name: `MOCK Receiver ${stamp}`,
          customerType: 2,
          phone1: "555-0200",
        },
        // Two labels so delivery of one piece must leave the sibling unchanged.
        invoiceDetails: [
          { name: "Box A", quantity: 1, labels: 1, price: 0, total: 0 },
          { name: "Box B", quantity: 1, labels: 1, price: 0, total: 0 },
        ],
      },
      "priority create invoice with 2 labels",
    );
    priorityInvoiceId = createdInvoice?.id ?? null;
    if (priorityInvoiceId) {
      const live = await get(`/invoices/${priorityInvoiceId}`);
      const pieces = (live?.invoiceDetails ?? []).flatMap((detail) => detail?.barcodes ?? []);
      for (const piece of pieces) {
        if (piece.number) priorityBarcodeNumbers.add(String(piece.number));
      }
      if (pieces.length !== 2) {
        note(`Priority invoice created with ${pieces.length} piece(s) — sibling-state check skipped`);
      } else {
        const [pieceA, pieceB] = pieces;
        const priorB = {
          statusId: Number(pieceB.status?.id),
          statusName: String(pieceB.status?.name ?? ""),
          routeId: pieceB.route?.id ?? null,
          deliveryId: pieceB.delivery?.id ?? null,
        };
        pass(
          "priority invoice has two pieces",
          `${pieceA.number ?? "A"} + ${pieceB.number ?? "B"}`,
        );

        // Prefer a delivery daily route whose container matches piece A (trip join).
        const pieceContainer = toContainerRef(pieceA.container) ?? toContainerRef(live?.container);
        let priorityRouteId = deliveryRoute?.id ?? null;
        if (
          pieceContainer?.id &&
          (suite.opts.requireDelivery || !deliveryRoute?.id || priorityBranch.id !== rdBranch?.id ||
            Number(deliveryContainerRef?.id) !== Number(pieceContainer.id))
        ) {
          const matchedRoute = await create(
            "/vehicle-routes",
            {
              date: `${priorityDate}T00:00:00Z`,
              routeType: "delivery",
              branch: branchRef(priorityBranch),
              vehicle: slim(vehicles[0]),
              driver: employeeRef(actorEmployee ?? driver),
              supervisor: employeeRef(actorEmployee ?? driver),
              helpers: [],
              employees: [
                {
                  id: Number((actorEmployee ?? driver)?.id),
                  name: String((actorEmployee ?? driver)?.name ?? ""),
                  roles: ["driver", "supervisor"],
                },
              ].filter((row) => Number.isSafeInteger(row.id) && row.id > 0),
              container: pieceContainer,
              rate: Math.max(1, Number(deliveryRouteRate) || 1),
              active: true,
            },
            "priority create delivery route for invoice container",
          );
          priorityRouteId = matchedRoute?.id ?? null;
        }

        const seqA = packageSequenceFromInvoice(live, pieceA.number);
        const catalogARow = rowsOf(
          await request("POST", "/barcodes/search?page=1&limit=5&offset=0", {
            filters: [{ field: "number", operator: "eq", value: pieceA.number }],
          }),
        ).find((row) => String(row.number) === String(pieceA.number));
        const catalogAId = Number(catalogARow?.id);

        let assignedOk = false;
        if (priorityRouteId && (suite.opts.requireDelivery ? pieceA.number : seqA != null)) {
          const assignmentPath = `/invoices/item/barcode/route/${priorityRouteId}`;
          const assignOne = await request(
            "PUT",
            suite.opts.requireDelivery ? `${assignmentPath}/by-number` : assignmentPath,
            suite.opts.requireDelivery ? { barcodeNumbers: [pieceA.number] } : { barcodeIds: [seqA] },
          );
          if (suite.opts.requireDelivery && (ok(assignOne) || assignOne.status === 0 || assignOne.status >= 500)) {
            const result = assignOne.json?.data;
            retainedPriorityDelivery = {
              deliveryId: Number(result?.deliveryId ?? result?.trips?.[0]?.deliveryId) || 0,
              routeId: priorityRouteId,
              invoiceId: priorityInvoiceId,
              containerId: pieceContainer?.id ?? invoiceContainer.id,
              employeeIds: [invoiceEmployee.id, (actorEmployee ?? driver)?.id].filter(Boolean),
              selectedNumber: String(pieceA.number),
              siblingNumber: String(pieceB.number),
              priorSibling: priorB,
            };
          }
          if (ok(assignOne)) {
            assignedOk = check("priority assign only piece A to daily route", assignOne);
          } else if (!suite.opts.requireDelivery && catalogAId > 0) {
            // ObjectId embeds (small local ids) reject invoice-item uint32 assign.
            // Catalog PUT still stamps route + CONDUCE for sibling-isolation checks.
            note(
              `invoice-item assign rejected for piece A (HTTP ${assignOne.status}) — falling back to catalog PUT`,
            );
            const catalogAssign = await request("PUT", `/barcodes/${catalogAId}`, {
              number: pieceA.number,
              status: { id: 6, name: "CONDUCE" },
              route: { id: priorityRouteId },
              ...(pieceContainer?.id
                ? { container: { id: pieceContainer.id, name: pieceContainer.name ?? pieceContainer.number } }
                : {}),
              scanDate: new Date().toISOString(),
            });
            assignedOk = check("priority assign only piece A via catalog PUT", catalogAssign);
          } else {
            fail("priority assign only piece A to daily route", assignOne.status,
              `label=${pieceA.number}: ${suite.errDetail(assignOne)}`);
          }
        } else {
          note("Priority assign/complete skipped — missing delivery route or piece identity");
        }

        if (assignedOk) {
            const afterAssign = await get(`/invoices/${priorityInvoiceId}`);
            const aAssigned = invoicePieceByNumber(afterAssign, pieceA.number);
            const bAssigned = invoicePieceByNumber(afterAssign, pieceB.number);
            if (String(bAssigned?.route?.id ?? "") === String(priorityRouteId)) {
              note("piece B unexpectedly shared the delivery route before complete");
            } else {
              pass(
                "priority only piece A received the daily route",
                `B route=${bAssigned?.route?.id ?? "—"} status=${bAssigned?.status?.name ?? priorB.statusName}`,
              );
            }
            const bStatusAfterAssign = Number(bAssigned?.status?.id);
            if (
              bStatusAfterAssign === priorB.statusId &&
              String(bAssigned?.status?.name ?? "") === priorB.statusName
            ) {
              pass(
                "priority sibling piece B unchanged after A assign",
                priorB.statusName || String(priorB.statusId),
              );
            } else {
              fail(
                "priority sibling piece B unchanged after A assign",
                0,
                `before=${priorB.statusName} after=${bAssigned?.status?.name ?? "—"}`,
              );
            }

            const onPriorityRoute = (row) => String(row?.route?.id ?? "") === String(priorityRouteId);
            const assignedCatalog = rowsOf(
              await request("POST", "/deliveries/assigned-barcodes/search?page=1&limit=5&offset=0", {
                filters: [{ field: "number", operator: "eq", value: pieceA.number }],
              }),
            ).find((row) => String(row.number) === String(pieceA.number) && onPriorityRoute(row));
            const deliveryId = Number(onPriorityRoute(aAssigned) ? aAssigned?.delivery?.id : 0) ||
              Number(assignedCatalog?.delivery?.id) || 0;
            if (retainedPriorityDelivery && !retainedPriorityDelivery.deliveryId) {
              retainedPriorityDelivery.deliveryId = deliveryId;
            }

            if (!(deliveryId > 0)) {
              note(
                "Priority piece A has no delivery.id after assign — complete skipped (ObjectId embeds do not mint shared-trip delivery.id; invoice-item assign required)",
              );
            } else {
              const policyIds = await loadActivePolicyIds();
              const review = await request(
                "GET",
                `/deliveries/${deliveryId}/invoices/${priorityInvoiceId}/items`,
              );
              const reviewBarcodes = ok(review) ? review.json?.data?.barcodes ?? [] : [];
              const selected = reviewBarcodes.find((row) =>
                String(row.number ?? "") === String(pieceA.number) ||
                (pieceA.barcodeId && row.barcodeId === pieceA.barcodeId),
              );
              const barcodeId = String(selected?.barcodeId ?? "").trim();
              const legacyId = Number(selected?.legacyId);
              const selectedIds = /^[a-f\d]{24}$/i.test(barcodeId) && !/^0{24}$/.test(barcodeId)
                ? [barcodeId] : [];
              const selectedLegacy = !selectedIds.length && Number.isSafeInteger(legacyId) && legacyId > 0
                ? [legacyId] : [];
              if (!selectedIds.length && !selectedLegacy.length) {
                note("Priority complete skipped — the review did not identify label A");
              } else {
                const complete = await request(
                  "POST",
                  `/deliveries/${deliveryId}/invoices/${priorityInvoiceId}/complete`,
                  {
                    requestId: randomUUID(),
                    barcodeIds: selectedIds,
                    ...(selectedLegacy.length ? { legacyBarcodeIds: selectedLegacy } : {}),
                    documentIds: [],
                    policyIds,
                    agreed: true,
                    receiverSignature: {
                      signerName: `MOCK Priority ${stamp}`,
                      data: SIGNATURE_PNG_B64,
                      contentType: "image/png",
                      idNumber: `P${String(stamp).slice(-8)}`,
                    },
                  },
                );
                if (check("priority complete delivery for piece A only", complete)) {
                  const reloaded = await get(`/invoices/${priorityInvoiceId}`);
                  const aReload = invoicePieceByNumber(reloaded, pieceA.number);
                  const bReload = invoicePieceByNumber(reloaded, pieceB.number);
                  const aStatusId = Number(aReload?.status?.id);
                  const aStatusName = String(aReload?.status?.name ?? "").toUpperCase();
                  if (aStatusId === 7 || aStatusName === "ENTREGADO") {
                    pass("priority invoice piece A is ENTREGADO after reload", aStatusName || String(aStatusId));
                  } else {
                    fail(
                      "priority invoice piece A is ENTREGADO after reload",
                      0,
                      `got ${aStatusName || aStatusId || "—"}`,
                    );
                  }

                  const catalogA = rowsOf(
                    await request("POST", "/barcodes/search?page=1&limit=5&offset=0", {
                      filters: [{ field: "number", operator: "eq", value: pieceA.number }],
                    }),
                  ).find((row) => String(row.number) === String(pieceA.number));
                  let catalogAgrees = false;
                  if (catalogA) {
                    const catalogStatusId = Number(catalogA.status?.id);
                    const catalogStatusName = String(catalogA.status?.name ?? "").toUpperCase();
                    catalogAgrees = catalogStatusId === 7 || catalogStatusName === "ENTREGADO";
                    if (catalogAgrees) {
                      pass(
                        "priority barcode directory agrees on piece A",
                        catalogStatusName || String(catalogStatusId),
                      );
                    } else {
                      fail(
                        "priority barcode directory agrees on piece A",
                        0,
                        `invoice=${aStatusName || aStatusId} catalog=${catalogStatusName || catalogStatusId}`,
                      );
                    }
                  } else {
                    note("Priority piece A not listed in barcode directory — embed-only piece");
                  }

                  const bStatusId = Number(bReload?.status?.id);
                  const bRouteId = bReload?.route?.id ?? null;
                  const siblingUnchanged =
                    bStatusId === priorB.statusId &&
                    String(bReload?.status?.name ?? "") === priorB.statusName &&
                    String(bRouteId ?? "") === String(priorB.routeId ?? "");
                  priorityDeliveryVerified = Boolean(
                    bAssigned && String(bAssigned.route?.id ?? "") !== String(priorityRouteId) &&
                    (aStatusId === 7 || aStatusName === "ENTREGADO") && catalogAgrees && siblingUnchanged
                  );
                  if (siblingUnchanged) {
                    pass(
                      "priority sibling piece B kept prior state after complete",
                      `${priorB.statusName || priorB.statusId} route=${priorB.routeId ?? "—"}`,
                    );
                  } else {
                    fail(
                      "priority sibling piece B kept prior state after complete",
                      0,
                      `before=${priorB.statusName}/${priorB.routeId ?? "—"} after=${bReload?.status?.name}/${bRouteId ?? "—"}`,
                    );
                  }
                }
              }
            }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Priority case 1: delete a container with assigned labels
// ---------------------------------------------------------------------------
if (!suite.opts.skipPriority && !suite.opts.requireDelivery) {
  console.log("\n=== Priority: delete container with assigned labels ===");
  const statusList = rowsOf(await request("GET", "/barcodes/status-options"));
  const unlockedStatus =
    statusList.find((s) => String(s.name ?? "").toUpperCase() === "ALM-RD") ??
    statusList.find((s) => Number(s.id) === 4) ??
    statusAlmNy;
  const lockedProbe = rowsOf(
    await request("POST", "/barcodes/search?page=1&limit=20&offset=0", {
      filters: [{ field: "status.id", operator: "eq", value: 7 }],
    }),
  ).find((row) => row?.container?.id && Number(row.status?.id) === 7);
  const selectedProbe = container && unlockedStatus?.id ? await create(
    "/barcodes",
    {
      number: `MOCKCLEANUP${stamp}`,
      status: { id: unlockedStatus.id, name: unlockedStatus.name },
      container: toContainerRef(container),
    },
    "priority create disposable deletion-probe barcode",
  ) : null;
  const unlockedProbe = selectedProbe?.id ? await get(`/barcodes/${selectedProbe.id}`) : null;

  if (lockedProbe?.container?.id && unlockedStatus?.id) {
    // A delivered label on the container must block a free status rewrite for that piece.
    const lockedWrite = await request("PUT", `/barcodes/${lockedProbe.id}`, {
      number: lockedProbe.number,
      status: { id: unlockedStatus.id, name: unlockedStatus.name },
      container: toContainerRef(lockedProbe.container),
    });
    if (lockedWrite.status >= 400) {
      pass(
        "priority locked/delivered label blocks status write",
        `HTTP ${lockedWrite.status} number=${lockedProbe.number}`,
      );
    } else {
      fail(
        "priority locked/delivered label blocks status write",
        lockedWrite.status,
        "delivered piece accepted a free status rewrite",
      );
    }
  } else {
    note("Priority locked-label probe skipped — no ENTREGADO catalog barcode with container");
  }

  const deleteContainer = await create(
    "/containers",
    {
      name: `MOCK-DEL-${stamp}`.slice(0, 20),
      containerNumber: `MD${String(stamp).slice(-8)}`,
      active: true,
    },
    "priority create disposable container",
  );
  priorityContainerId = deleteContainer?.id ?? null;

  if (priorityContainerId && unlockedProbe?.id && unlockedStatus?.id) {
    const moveOnto = await request("PUT", `/barcodes/${unlockedProbe.id}`, {
      number: unlockedProbe.number,
      status: unlockedProbe.status,
      container: {
        id: priorityContainerId,
        number: deleteContainer?.data?.containerNumber ?? deleteContainer?.body?.containerNumber,
        name: deleteContainer?.data?.name ?? deleteContainer?.body?.name,
      },
    });
    if (!check(`priority move unlocked barcode onto disposable container`, moveOnto)) {
      note("Could not attach barcode to disposable container — delete-with-labels path limited");
    } else {
      const beforeDelete = await request("DELETE", `/containers/${priorityContainerId}`);
      if (beforeDelete.status >= 400) {
        pass(
          "priority container delete blocked while labels remain assigned",
          `HTTP ${beforeDelete.status}`,
        );
      } else {
        note(
          "API allowed container delete while a barcode still referenced it — portal still reassigns status first",
        );
        priorityContainerId = null;
      }

      if (priorityContainerId) {
        const reassign = await request("PUT", `/barcodes/${unlockedProbe.id}`, {
          number: unlockedProbe.number,
          status: { id: unlockedStatus.id, name: unlockedStatus.name },
          container: toContainerRef(unlockedProbe.container),
        });
        if (check("priority reassign barcode off disposable container", reassign)) {
          // Retry path: barcode already at target status should be a no-op write.
          const retrySame = await request("PUT", `/barcodes/${unlockedProbe.id}`, {
            number: unlockedProbe.number,
            status: { id: unlockedStatus.id, name: unlockedStatus.name },
            container: toContainerRef(unlockedProbe.container),
          });
          if (ok(retrySame) || retrySame.status === 409) {
            pass(
              "priority retry accounts for already-succeeded status update",
              `HTTP ${retrySame.status}`,
            );
          } else {
            note(`retry same-status write HTTP ${retrySame.status} — ${suite.errDetail(retrySame)}`);
          }

          const afterClear = await request("DELETE", `/containers/${priorityContainerId}`);
          if (check("priority DELETE container after labels cleared", afterClear)) {
            priorityContainerId = null;
          }
        }
      }
    }
  } else if (priorityContainerId) {
    note("Priority container-delete label flow skipped — no unlocked catalog barcode available");
  }
}

// ---------------------------------------------------------------------------
// Cleanup (default) — restore borrowed invoice barcode, then delete creates
// ---------------------------------------------------------------------------
if (!suite.opts.keep) {
  console.log("\n=== Cleanup ===");
  if (assignedInvoiceBarcode?.number) {
    if (completedDelivery) {
      note(
        `skip restore ${assignedInvoiceBarcode.number} — delivered pieces keep route/status locks`,
      );
    } else if (!(Number(assignedInvoiceBarcode.id) > 0)) {
      note(
        `skip restore ${assignedInvoiceBarcode.number} — invoice-only piece has no catalog id for DELETE /barcodes/{id}/route`,
      );
    } else {
      let restored = await request("DELETE", `/barcodes/${assignedInvoiceBarcode.id}/route`);
      if (restored.status === 404 || restored.status === 405) {
        restored = await request("PUT", `/barcodes/${assignedInvoiceBarcode.id}`, {
          number: assignedInvoiceBarcode.number,
          status: assignedInvoiceBarcode.previousStatus,
          container: assignedInvoiceBarcode.container,
          route: assignedInvoiceBarcode.previousRoute ?? null,
        });
      } else if (ok(restored) && assignedInvoiceBarcode.previousStatus) {
        // DELETE clears to DEV-RD; restore prior warehouse status when we had one.
        await request("PUT", `/barcodes/${assignedInvoiceBarcode.id}`, {
          number: assignedInvoiceBarcode.number,
          status: assignedInvoiceBarcode.previousStatus,
          container: assignedInvoiceBarcode.container,
        });
      }
      if (ok(restored)) {
        pass(
          `restore invoice barcode ${assignedInvoiceBarcode.number}`,
          assignedInvoiceBarcode.previousRoute
            ? `cleared shared trip (was route=${assignedInvoiceBarcode.previousRoute.id})`
            : "route cleared",
        );
      } else {
        note(`restore ${assignedInvoiceBarcode.number} failed — ${suite.errDetail(restored)}`);
      }
    }
  }
  const retainedPaths = new Set();
  if (retainedPriorityDelivery) {
    const { routeId, invoiceId, containerId, employeeIds } = retainedPriorityDelivery;
    retainedPaths.add(`/vehicle-routes/${routeId}`);
    retainedPaths.add(`/invoices/${invoiceId}`);
    retainedPaths.add(`/containers/${containerId}`);
    for (const id of employeeIds) retainedPaths.add(`/employees/${id}`);
  }
  const disposable = owned.filter(({ path }) => !retainedPaths.has(path));
  const cleanupRank = (path) => path.startsWith("/invoices/") ? 0 : 1;
  for (const entry of [...disposable].reverse().sort((a, b) => cleanupRank(a.path) - cleanupRank(b.path))) {
    const existing = await request("GET", entry.path);
    if (existing.status === 404) continue;
    if (entry.path.startsWith("/invoices/")) {
      const live = existing.json?.data;
      const version = typeof live?.version === "string" ? live.version : undefined;
      if (!version || !/^v1:[0-9a-f]{64}$/i.test(version)) {
        fail(`DELETE ${entry.path}`, existing.status, "Missing saved invoice version for If-Match.");
        continue;
      }
      const del = await request("DELETE", entry.path, undefined, { "If-Match": `"${version}"` });
      check(`DELETE ${entry.path}`, del);
      continue;
    }
    const del = await request("DELETE", entry.path);
    if (entry.path.startsWith("/containers/") && del.status === 404) {
      note(`DELETE ${entry.path} — already removed`);
      continue;
    }
    check(`DELETE ${entry.path}`, del);
  }
  for (const { path } of disposable) {
    const readback = await request("GET", path);
    if (readback.status === 404) pass(`cleanup verified ${path}`);
    else fail(`cleanup verified ${path}`, readback.status, "Expected HTTP 404 after cleanup.");
    if (path.startsWith("/containers/")) {
      const refs = await request("POST", "/barcodes/search?page=1&limit=1&offset=0", {
        filters: [{ field: "container.id", operator: "eq", value: Number(path.split("/").at(-1)) }],
      });
      if (ok(refs) && rowsOf(refs).length === 0) pass(`cleanup verified no barcode references to ${path}`);
      else fail(`cleanup verified no barcode references to ${path}`, refs.status, "Expected no remaining catalog references.");
    }
  }
  if (retainedPriorityDelivery) {
    await verifyRetainedPriorityDelivery(retainedPriorityDelivery, owned.filter(({ path }) => retainedPaths.has(path)));
  } else {
    for (const number of priorityBarcodeNumbers) {
      const readback = await request("POST", "/barcodes/search?page=1&limit=5&offset=0", {
        filters: [{ field: "number", operator: "eq", value: number }],
      });
      if (ok(readback) && rowsOf(readback).length === 0) pass(`cleanup removed catalog barcode ${number}`);
      else fail(`cleanup removed catalog barcode ${number}`, readback.status, "Expected an empty barcode search.");
    }
  }
} else if (owned.length || assignedInvoiceBarcode) {
  note(
    `Kept fixtures (--keep): ${owned.length} created path(s)` +
      (assignedInvoiceBarcode ? `, borrowed barcode ${assignedInvoiceBarcode.number}` : ""),
  );
}

async function verifyRetainedPriorityDelivery(fixture, retained) {
  const { deliveryId, routeId, invoiceId, containerId, selectedNumber, siblingNumber, priorSibling } = fixture;
  const label = "cleanup verified retained shared delivery history";
  if (!Number.isSafeInteger(deliveryId) || deliveryId <= 0) {
    fail(label, 0, "Could not confirm the delivery ID. Retained the route and invoice for inspection.");
    return;
  }
  const [delivery, route, invoice, catalog, ...references] = await Promise.all([
    get(`/deliveries/${deliveryId}`),
    get(`/vehicle-routes/${routeId}`),
    get(`/invoices/${invoiceId}`),
    request("POST", "/barcodes/search?page=1&limit=5&offset=0", {
      filters: [{ field: "number", operator: "eq", value: selectedNumber }],
    }),
    ...retained.filter(({ path }) => path.startsWith("/containers/") || path.startsWith("/employees/"))
      .map(({ path }) => request("GET", path)),
  ]);
  const selected = invoicePieceByNumber(invoice, selectedNumber);
  const sibling = invoicePieceByNumber(invoice, siblingNumber);
  const catalogPiece = rowsOf(catalog).find((row) => String(row.number) === selectedNumber);
  const completedOnSharedRoute = (piece) =>
    Number(piece?.status?.id) === 7 && String(piece?.route?.id) === String(routeId) &&
    Number(piece?.delivery?.id) === deliveryId;
  if (Number(delivery?.id) === deliveryId && String(delivery.dailyRouteId) === String(routeId) &&
      String(route?.id) === String(routeId) && Number(route.container?.id) === Number(containerId) &&
      String(invoice?.id) === String(invoiceId) && ok(catalog) && references.every(ok) &&
      completedOnSharedRoute(selected) && completedOnSharedRoute(catalogPiece) &&
      sibling && Number(sibling.status?.id) === priorSibling.statusId &&
      String(sibling.status?.name ?? "") === priorSibling.statusName &&
      String(sibling.route?.id ?? "") === String(priorSibling.routeId ?? "") &&
      String(sibling.delivery?.id ?? "") === String(priorSibling.deliveryId ?? "")) {
    pass(label, `delivery=${deliveryId} route=${routeId} invoice=${invoiceId}`);
  } else {
    fail(label, catalog.status, "Expected the linked records and completed label to remain readable and the sibling to be unchanged.");
  }
}

if (suite.opts.requireDelivery && !priorityDeliveryVerified) {
  fail("required invoice→delivery scenario", 0, "Need shared-trip completion, matching invoice/catalog readback and an unchanged sibling.");
}
suite.finish("Logistics flow simulation complete.");
