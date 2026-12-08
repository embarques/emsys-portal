/**
 * Mock CRUD payloads for the wipeable simulator.
 *
 * Each resource supports:
 *   buildCreate(sample, { fill: "minimal" | "full", ... })
 *   buildUpdate(createdBody, { intent: "unique" | "duplicate", targetSample, ... })
 *
 * Create order is dependency-safe.
 */

import {
  compact,
  editToDuplicate,
  editUnique,
  fullUniqueFromSample,
  mockCode,
  mockEmail,
  slimRef,
  stripForWrite,
  uniquifyClone,
  withMockTag,
} from "./lookalike-clone.mjs";

function tagFor(stamp, index, kind) {
  return `${String(stamp).slice(-8)}${kind}${index}`;
}

function employeeRef(employee) {
  if (!employee) return null;
  const id = Number(employee.id);
  if (!Number.isFinite(id) || id <= 0) return null;
  return { id, name: String(employee.name ?? employee.fullName ?? id) };
}

function normalizeBranch(branch) {
  if (!branch || typeof branch !== "object") return { id: 1, code: "NY", name: "USA" };
  return {
    id: branch.id ?? 1,
    code: branch.code ?? "NY",
    name: branch.name ?? "Branch",
  };
}

async function firstRows(ctx, path, limit = 20) {
  if (!ctx.request) return [];
  const res = await ctx.request("GET", `${path}?page=1&limit=${limit}&offset=0`);
  if (ctx.ok && !ctx.ok(res)) return [];
  return ctx.rowsOf ? ctx.rowsOf(res) : Array.isArray(res.json?.data) ? res.json.data : [];
}

/** Resolve a full branch ref (id + code + name) — several APIs require all three. */
async function resolveBranch(ctx, sampleBranch) {
  const branches = await firstRows(ctx, "/branches", 20);
  const match =
    sampleBranch?.id != null
      ? branches.find((row) => String(row.id) === String(sampleBranch.id))
      : null;
  const branch = match ?? branches[0] ?? sampleBranch;
  if (!branch?.id) throw new Error("need a branch");
  return normalizeBranch({
    id: branch.id,
    code: branch.code ?? sampleBranch?.code,
    name: branch.name ?? sampleBranch?.name,
  });
}

function namedCatalog(id, label, portalRoute, path, aliases = []) {
  return {
    id,
    aliases,
    label,
    portalRoute,
    path,
    group: "catalog",
    listQuery: "?page=1&limit=10&sort=name:asc",
    buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      if (ctx.fill === "full" && sample) {
        return fullUniqueFromSample(sample, { tag });
      }
      return compact({
        name: `MOCK ${label} ${tag}`,
        active: true,
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return editToDuplicate(createdBody, ctx.targetSample, {
          tag: tagFor(ctx.stamp, ctx.index, "D"),
        });
      }
      return {
        name: createdBody.name,
        active: true,
        notes: undefined,
      };
    },
  };
}

/** Ordered for dependency-safe create. */
export const LOOKALIKE_RESOURCES = [
  {
    id: "branches",
    label: "Branches",
    portalRoute: "/branches",
    path: "/branches",
    listQuery: "?page=1&limit=10",
    buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      if (ctx.fill === "full" && sample) return fullUniqueFromSample(sample, { tag });
      return compact({
        name: `MOCK Branch ${tag}`,
        code: mockCode("BR", tag, "C"),
        active: true,
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return editToDuplicate(createdBody, ctx.targetSample, { tag: tagFor(ctx.stamp, 1, "D") });
      }
      return editUnique(createdBody, { tag: tagFor(ctx.stamp, 1, "U") });
    },
  },
  {
    id: "roles",
    label: "Roles",
    portalRoute: "/roles",
    path: "/roles",
    listQuery: "?page=1&limit=10",
    buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      if (ctx.fill === "full" && sample) return fullUniqueFromSample(sample, { tag });
      return compact({ name: `MOCK Role ${tag}`, active: true });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return editToDuplicate(createdBody, ctx.targetSample, { tag: tagFor(ctx.stamp, 1, "D") });
      }
      return { ...createdBody, active: true, name: createdBody.name };
    },
  },
  namedCatalog("barcode-statuses", "Barcode statuses", "/barcode-statuses", "/barcode-statuses"),
  {
    id: "invoice-policies",
    label: "Invoice policies",
    portalRoute: "/invoice-policies",
    path: "/invoice-policies",
    listQuery: "?page=1&limit=10&sort=sortOrder:asc,title:asc",
    buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      if (ctx.fill === "full" && sample) {
        return compact({
          title: withMockTag(sample.title ?? "Policy", tag),
          body: sample.body ?? `MOCK policy body ${tag}`,
          sortOrder: Number(sample.sortOrder) || 0,
          active: sample.active !== false,
        });
      }
      return compact({
        title: `MOCK Policy ${tag}`,
        body: `MOCK invoice policy body ${tag}`,
        sortOrder: 99,
        active: true,
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return compact({
          title: ctx.targetSample.title ?? createdBody.title,
          body: ctx.targetSample.body ?? createdBody.body,
          sortOrder: Number(ctx.targetSample.sortOrder) || createdBody.sortOrder || 0,
          active: ctx.targetSample.active !== false,
        });
      }
      return compact({
        title: createdBody.title,
        body: `${createdBody.body ?? ""} (unique-edit)`,
        sortOrder: Number(createdBody.sortOrder) || 0,
        active: true,
      });
    },
  },
  namedCatalog(
    "employee-titles",
    "Employee titles",
    "/employee-titles",
    "/employee-titles",
    ["employee"],
  ),
  {
    id: "items",
    label: "Items",
    portalRoute: "/items",
    path: "/invoice-descriptions",
    listQuery: "?page=1&limit=10&sort=name:asc",
    buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      if (ctx.fill === "full" && sample) return fullUniqueFromSample(sample, { tag });
      return compact({ name: `MOCK Item ${tag}`, price: 1 });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return editToDuplicate(createdBody, ctx.targetSample, { tag: tagFor(ctx.stamp, 1, "D") });
      }
      return editUnique(createdBody, { tag: tagFor(ctx.stamp, 1, "U") });
    },
  },
  {
    id: "customers",
    label: "Customers",
    portalRoute: "/customers",
    path: "/customers",
    listQuery: "?page=1&offset=0&limit=10&sort=name:asc",
    requiresVersion: true,
    async buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      const branch = await resolveBranch(ctx, sample?.branch);

      if (ctx.fill === "full" && sample) {
        const full = fullUniqueFromSample(sample, { tag });
        full.branch = branch;
        return full;
      }

      return compact({
        name: `MOCK Customer ${tag}`,
        customerType: 1,
        phone1: "555-0100",
        phones: [{ number: "555-0100", type: "mobile", isPrimary: true }],
        active: true,
        branch,
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        const dup = editToDuplicate(createdBody, ctx.targetSample, {
          tag: tagFor(ctx.stamp, 1, "D"),
        });
        delete dup.customerType;
        return dup;
      }
      const next = editUnique(createdBody, { tag: tagFor(ctx.stamp, 1, "U") });
      delete next.customerType;
      return next;
    },
  },
  {
    id: "employees",
    label: "Employees",
    portalRoute: "/employees",
    path: "/employees",
    listQuery: "?page=1&limit=10&sort=name:asc",
    async buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      const branch = await resolveBranch(ctx, sample?.branch);

      if (ctx.fill === "full" && sample) {
        const full = fullUniqueFromSample(sample, { tag });
        full.branch = branch;
        return full;
      }

      return compact({
        name: `MOCK Employee ${tag}`,
        phone1: "555-2000",
        active: true,
        branch,
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return editToDuplicate(createdBody, ctx.targetSample, { tag: tagFor(ctx.stamp, 1, "D") });
      }
      return editUnique(createdBody, { tag: tagFor(ctx.stamp, 1, "U") });
    },
  },
  {
    id: "users",
    label: "Users",
    portalRoute: "/users",
    path: "/users",
    listQuery: "?page=1&limit=10&sort=name:asc",
    async buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      const roles = await firstRows(ctx, "/roles", 1);
      const branches = await firstRows(ctx, "/branches", 1);
      const role = slimRef(sample?.role) ?? slimRef(roles[0]);
      const branch = slimRef(sample?.branch) ?? slimRef(branches[0]);
      if (!role?.id) throw new Error("need a role to create users");
      if (!branch?.id) throw new Error("need a branch to create users");

      const uid =
        ctx.userUid && ctx.fill === "minimal" && ctx.index === 1
          ? ctx.userUid
          : `mock-uid-${tag}`;

      if (ctx.fill === "full" && sample) {
        const full = fullUniqueFromSample(sample, { tag });
        return compact({
          ...full,
          uid: `mock-uid-${tag}`,
          email: mockEmail(sample.email ?? "user@example.invalid", tag),
          name: withMockTag(sample.name ?? "User", tag),
          active: false,
          role,
          branch,
          startTime: sample.startTime ?? "",
          endTime: sample.endTime ?? "",
        });
      }

      return compact({
        uid,
        email: `mock-user-${tag}@example.invalid`,
        name: `MOCK User ${tag}`,
        active: false,
        role,
        branch,
        startTime: "",
        endTime: "",
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return editToDuplicate(createdBody, ctx.targetSample, { tag: tagFor(ctx.stamp, 1, "D") });
      }
      return {
        ...createdBody,
        active: false,
        name: withMockTag(createdBody.name ?? "User", tagFor(ctx.stamp, 1, "U")),
        // keep email/uid unique
        email: createdBody.email,
        uid: createdBody.uid,
      };
    },
  },
  {
    id: "vehicles",
    label: "Vehicles",
    portalRoute: "/vehicles",
    path: "/vehicles",
    listQuery: "?page=1&limit=10",
    async buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      const branch = await resolveBranch(ctx, sample?.branch);
      if (ctx.fill === "full" && sample) {
        const full = fullUniqueFromSample(sample, { tag });
        full.branch = branch;
        return full;
      }
      return compact({
        name: `MOCK Vehicle ${tag}`,
        vin: mockCode("VIN", tag, "VIN"),
        year: 2022,
        fuelType: "diesel",
        active: true,
        branch,
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return editToDuplicate(createdBody, ctx.targetSample, { tag: tagFor(ctx.stamp, 1, "D") });
      }
      return editUnique(createdBody, { tag: tagFor(ctx.stamp, 1, "U") });
    },
  },
  {
    id: "containers",
    label: "Containers",
    portalRoute: "/containers",
    path: "/containers",
    listQuery: "?page=1&limit=10",
    buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      if (ctx.fill === "full" && sample) return fullUniqueFromSample(sample, { tag });
      return compact({
        name: `MOCK Container ${tag}`,
        booking: mockCode("BK", tag, "BK"),
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return editToDuplicate(createdBody, ctx.targetSample, { tag: tagFor(ctx.stamp, 1, "D") });
      }
      return editUnique(createdBody, { tag: tagFor(ctx.stamp, 1, "U") });
    },
  },
  {
    id: "predefined-routes",
    label: "Predefined routes",
    portalRoute: "/predefined-routes",
    path: "/predefined-routes",
    listQuery: "?page=1&limit=10",
    buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      // API shape is `{ name, content }` where content is comma-separated cities/ZIPs.
      if (ctx.fill === "full" && sample) {
        return compact({
          name: withMockTag(sample.name ?? "Predefined", tag),
          content: sample.content || "10001,10002",
        });
      }
      return compact({
        name: `MOCK Predefined ${tag}`,
        content: sample?.content || "10001, Bronx, Manhattan",
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return compact({
          name: ctx.targetSample.name ?? createdBody.name,
          content: ctx.targetSample.content ?? createdBody.content,
        });
      }
      return compact({
        name: createdBody.name,
        content: `${createdBody.content || "10001"}, UniqueEdit`,
      });
    },
  },
  {
    id: "route-crews",
    label: "Route crews",
    portalRoute: "/routes",
    path: "/routes",
    listQuery: "?page=1&offset=0&limit=10&sort=createdAt:desc",
    async buildCreate(sample, ctx) {
      const employees = await firstRows(ctx, "/employees", 40);
      const refs = employees.map(employeeRef).filter(Boolean);
      const branch = await resolveBranch(
        ctx,
        sample?.branch ?? (refs[0] ? employees[0]?.branch : undefined),
      );
      // API requires 2–100 employees on a crew (single employee uses a different field).
      // Stamp-based offset avoids 409 "crew already exists for these employees" on re-runs.
      const offset =
        (Number(String(ctx.stamp).slice(-4)) +
          (ctx.fill === "full" ? 11 : 0) +
          (ctx.index - 1) * 3) %
        Math.max(1, refs.length - 1);
      const set = [];
      for (let i = 0; i < refs.length && set.length < 2; i += 1) {
        const candidate = refs[(offset + i) % refs.length];
        if (!set.some((row) => row.id === candidate.id)) set.push(candidate);
      }
      if (set.length < 2) throw new Error("need at least 2 distinct employees for a route crew");

      return compact({
        active: true,
        branch,
        employees: set,
      });
    },
    buildUpdate(createdBody, ctx) {
      const normalizeEmployees = (list) =>
        (Array.isArray(list) ? list : [])
          .map(employeeRef)
          .filter(Boolean);

      if (ctx.intent === "duplicate" && ctx.targetSample) {
        const employees = normalizeEmployees(ctx.targetSample.employees);
        if (employees.length < 2) {
          throw new Error("target crew lacks 2 employees for duplicate edit");
        }
        return compact({
          active: true,
          branch: normalizeBranch(ctx.targetSample.branch ?? createdBody.branch),
          employees,
          ...(ctx.targetSample.name ? { name: ctx.targetSample.name } : {}),
        });
      }
      return compact({
        active: true,
        branch: createdBody.branch,
        employees: normalizeEmployees(createdBody.employees),
        ...(createdBody.name ? { name: createdBody.name } : {}),
      });
    },
  },
  {
    id: "daily-routes",
    label: "Daily routes",
    portalRoute: "/daily-routes",
    path: "/vehicle-routes",
    listQuery: "?page=1&offset=0&limit=10&sort=date:desc",
    async buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      const crews = await firstRows(ctx, "/routes", 10);
      const vehicles = await firstRows(ctx, "/vehicles", 5);
      const containers = await firstRows(ctx, "/containers", 1);
      const crew = crews[0];
      const vehicle = vehicles[0] ?? sample?.vehicle;
      if (!crew?.id) throw new Error("need a route crew for daily routes");
      if (!vehicle?.id) throw new Error("need a vehicle for daily routes");

      const crewEmployees = (crew.employees ?? []).map(employeeRef).filter(Boolean);
      if (!crewEmployees.length) throw new Error("crew has no employees");
      const driver = crewEmployees[0];
      const supervisor = crewEmployees[1] ?? driver;
      // Unique far-future date from stamp so re-runs do not 409 on same crew/vehicle.
      const dayNum = (Number(String(ctx.stamp).slice(-4)) + ctx.index * 3 + (ctx.fill === "full" ? 17 : 0)) % 28 + 1;
      const monthNum = ((Number(String(ctx.stamp).slice(-6, -4)) || 1) % 12) + 1;
      const date = `2099-${String(monthNum).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}T00:00:00Z`;
      const branch = await resolveBranch(ctx, crew.branch ?? sample?.branch);

      const minimal = {
        routeType: "pickup",
        active: true,
        name: `MOCK Daily ${tag}`,
        branch,
        date,
        route: { id: String(crew.id), name: String(crew.name ?? crew.id) },
        vehicle: { id: String(vehicle.id), name: String(vehicle.name ?? vehicle.id) },
        employees: crewEmployees.map((emp, position) => ({
          id: emp.id,
          name: emp.name,
          role: position === 0 ? "driver" : position === 1 ? "supervisor" : "helper",
        })),
        driver: { id: driver.id, name: driver.name },
        supervisor: { id: supervisor.id, name: supervisor.name },
      };

      // Full delivery only when a container is available (API requires it).
      if (ctx.fill === "full" && sample?.routeType === "delivery") {
        const container = slimRef(sample.container) ?? slimRef(containers[0]);
        if (!container?.id) {
          return compact({ ...minimal, name: withMockTag(sample.name ?? "Daily", tag) });
        }
        return compact({
          ...minimal,
          routeType: "delivery",
          container,
          name: withMockTag(sample.name ?? "Daily", tag),
        });
      }
      if (ctx.fill === "full" && sample) {
        return compact({ ...minimal, name: withMockTag(sample.name ?? "Daily", tag) });
      }
      return compact(minimal);
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        // Keep our valid crew roles; only collide on name/date identity.
        return compact({
          ...createdBody,
          name: ctx.targetSample.name ?? createdBody.name,
          date: ctx.targetSample.date ?? createdBody.date,
        });
      }
      return {
        ...createdBody,
        name: withMockTag(createdBody.name ?? "Daily", tagFor(ctx.stamp, 1, "U")),
        active: true,
      };
    },
  },
  {
    id: "appointments",
    label: "Appointments",
    portalRoute: "/appointments",
    path: "/pickups",
    listQuery: "?page=1&limit=10",
    async buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      const branches = await firstRows(ctx, "/branches", 1);
      const branch = slimRef(sample?.branch) ?? slimRef(branches[0]) ?? { id: 1, code: "NY" };

      const sender = {
        name: `MOCK Sender ${tag}`,
        customerType: 1,
        phone1: "555-3000",
      };
      const receiver = {
        name: `MOCK Receiver ${tag}`,
        customerType: 2,
        phone1: "555-4000",
      };

      if (ctx.fill === "full" && sample) {
        const base = stripForWrite(sample);
        return compact({
          date: base.date ?? new Date().toISOString().slice(0, 10),
          branch,
          sender: uniquifyClone(
            {
              name: base.sender?.name ?? sender.name,
              customerType: base.sender?.customerType ?? 1,
              phone1: base.sender?.phone1 ?? "555-3000",
              address: base.sender?.address ? stripForWrite(base.sender.address) : undefined,
            },
            { tag: `${tag}S` },
          ),
          receiver: uniquifyClone(
            {
              name: base.receiver?.name ?? base.receivers?.[0]?.name ?? receiver.name,
              customerType: 2,
              phone1: base.receiver?.phone1 ?? "555-4000",
              address: base.receiver?.address ? stripForWrite(base.receiver.address) : undefined,
            },
            { tag: `${tag}R` },
          ),
          purpose: withMockTag(base.purpose ?? "Appointment", tag),
          notes: base.notes ? withMockTag(base.notes, tag, { mode: "prefix" }) : `MOCK full ${tag}`,
        });
      }

      return compact({
        date: new Date().toISOString().slice(0, 10),
        branch,
        sender,
        receiver,
        purpose: `MOCK Appointment ${tag}`,
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        // Appointments rarely unique-constrain purpose; still overlay target fields.
        return editToDuplicate(createdBody, ctx.targetSample, { tag: tagFor(ctx.stamp, 1, "D") });
      }
      return editUnique(createdBody, { tag: tagFor(ctx.stamp, 1, "U") });
    },
  },
  {
    id: "barcodes",
    label: "Barcodes",
    portalRoute: "/barcodes",
    path: "/barcodes",
    listQuery: "?page=1&limit=10",
    async buildCreate(sample, ctx) {
      const tag = tagFor(ctx.stamp, ctx.index, ctx.kind ?? "M");
      const containers = await firstRows(ctx, "/containers", 1);
      const statuses = await firstRows(ctx, "/barcode-statuses", 10);
      const status =
        slimRef(sample?.status) ??
        slimRef(statuses.find((row) => String(row?.name ?? "").toUpperCase() === "ALM-NY")) ??
        slimRef(statuses[0]);
      const container = slimRef(sample?.container) ?? slimRef(containers[0]);

      if (ctx.fill === "full" && sample) {
        return compact({
          number: mockCode(sample.number ?? "BC", tag, "BC"),
          status: status ?? slimRef(sample.status),
          container: container ?? slimRef(sample.container),
          route: slimRef(sample.route),
        });
      }

      return compact({
        number: mockCode("BC", tag, "BC"),
        ...(status ? { status } : {}),
        ...(container ? { container } : {}),
      });
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return editToDuplicate(createdBody, ctx.targetSample, { tag: tagFor(ctx.stamp, 1, "D") });
      }
      return {
        number: createdBody.number,
        status: createdBody.status,
        container: createdBody.container,
        notes: `MOCK unique-edit ${tagFor(ctx.stamp, 1, "U")}`,
      };
    },
  },
  {
    id: "invoices",
    label: "Invoices",
    portalRoute: "/invoices",
    path: "/invoices",
    listQuery: "?page=1&limit=5",
    requiresVersion: true,
    /** Own-number + system-generated creates (portal autoGenerateNumber). */
    createNumberModes: ["manual", "system"],
    async buildCreate(sample, ctx) {
      const systemNumber = ctx.numberMode === "system";
      const kind = `${ctx.kind ?? "M"}${systemNumber ? "G" : ""}`;
      const tag = tagFor(ctx.stamp, ctx.index, kind);
      const containers = await firstRows(ctx, "/containers", 1);
      const employees = await firstRows(ctx, "/employees", 1);
      const container = slimRef(sample?.container) ?? slimRef(containers[0]);
      const employee = slimRef(sample?.employee) ?? slimRef(employees[0]);
      const branch = await resolveBranch(ctx, sample?.branch);
      if (!container?.id) throw new Error("need a container for invoices");

      const minimal = {
        ...(systemNumber ? { autoGenerateNumber: true } : { number: mockCode("INV", tag, "INV") }),
        date: new Date().toISOString().slice(0, 10),
        branch,
        cost: 100,
        payment: 0,
        balance: 100,
        discount: 0,
        surcharge: 0,
        paidStatus: "UNPAID",
        employee,
        container,
        sender: { name: `MOCK Sender ${tag}`, customerType: 1, phone1: "555-1000" },
        receiver: { name: `MOCK Receiver ${tag}`, customerType: 2, phone1: "555-2000" },
        invoiceDetails: [{ name: "Mock line", quantity: 1, labels: 1, price: 100, total: 100 }],
      };

      if (ctx.fill === "full" && sample) {
        const base = stripForWrite(sample);
        return compact({
          ...minimal,
          cost: base.cost ?? 100,
          payment: base.payment ?? 0,
          balance: base.balance ?? 100,
          discount: base.discount ?? 0,
          surcharge: base.surcharge ?? 0,
          paidStatus: base.paidStatus ?? "UNPAID",
          invoiceDetails:
            Array.isArray(base.invoiceDetails) && base.invoiceDetails.length
              ? base.invoiceDetails.map((line) => stripForWrite(line))
              : minimal.invoiceDetails,
          sender: uniquifyClone(
            {
              name: base.sender?.name ?? minimal.sender.name,
              customerType: 1,
              phone1: base.sender?.phone1 ?? "555-1000",
            },
            { tag: `${tag}S` },
          ),
          receiver: uniquifyClone(
            {
              name: base.receiver?.name ?? minimal.receiver.name,
              customerType: 2,
              phone1: base.receiver?.phone1 ?? "555-2000",
            },
            { tag: `${tag}R` },
          ),
        });
      }

      return compact(minimal);
    },
    buildUpdate(createdBody, ctx) {
      if (ctx.intent === "duplicate" && ctx.targetSample) {
        return editToDuplicate(createdBody, ctx.targetSample, { tag: tagFor(ctx.stamp, 1, "D") });
      }
      return {
        id: createdBody.id,
        number: createdBody.number,
        cost: Number(createdBody.cost ?? 100) + 1,
        payment: createdBody.payment ?? 0,
        balance: createdBody.balance ?? 100,
        isVoid: false,
        sender: createdBody.sender,
        container: createdBody.container,
      };
    },
  },
];

export function listLookalikeResources() {
  return LOOKALIKE_RESOURCES.map((resource) => ({
    id: resource.id,
    aliases: resource.aliases ?? [],
    label: resource.label,
    portalRoute: resource.portalRoute,
    path: resource.path,
  }));
}

export function selectLookalikeResources({ only = [], skip = [] } = {}) {
  const onlySet = new Set(only);
  const skipSet = new Set(skip);
  return LOOKALIKE_RESOURCES.filter((resource) => {
    const ids = [resource.id, ...(resource.aliases ?? [])];
    if (ids.some((id) => skipSet.has(id))) return false;
    if (!onlySet.size) return true;
    return ids.some((id) => onlySet.has(id));
  });
}
