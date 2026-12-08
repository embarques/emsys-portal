/**
 * Helpers for building minimum/full mock payloads and unique vs duplicate edits.
 * Intended for wipeable non-production databases.
 */

/** Server / audit keys that must not be resent on create. */
const STRIP_KEYS = new Set([
  "id",
  "_id",
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
  "deletedAt",
  "deletedBy",
  "version",
  "etag",
  "accountBalance",
  "balance",
  "oldID",
  "legacyId",
]);

/** Nested objects that are usually display-only embeds — keep shallow refs. */
const REF_KEYS = new Set([
  "branch",
  "role",
  "container",
  "employee",
  "vehicle",
  "employeeGroup",
  "route",
  "status",
  "sender",
  "receiver",
  "user",
  "driver",
  "supervisor",
]);

/** Fields that commonly define uniqueness / duplicate identity. */
export const UNIQUE_FIELD_KEYS = [
  "name",
  "code",
  "number",
  "email",
  "uid",
  "vin",
  "licensePlate",
  "IDNumber",
  "booking",
  "containerNumber",
  "sealNumber",
  "vehicleId",
  "routeAssignmentId",
  "employeeGroupId",
  "date",
];

export function deepClone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

/** Keep `{ id, code?, name? }` style refs; drop heavier nested graphs. */
export function slimRef(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const out = {};
  if (value.id != null) out.id = value.id;
  if (value._id != null && out.id == null) out.id = value._id;
  if (value.code != null) out.code = value.code;
  if (value.name != null) out.name = value.name;
  if (value.userName != null) out.userName = value.userName;
  if (value.fullName != null) out.fullName = value.fullName;
  if (value.containerNumber != null) out.containerNumber = value.containerNumber;
  return Object.keys(out).length ? out : undefined;
}

/**
 * Strip identity/audit fields and slim common relation embeds so a GET sample
 * can be POSTed / PUT as a write payload.
 */
export function stripForWrite(record, { keepId = false } = {}) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return {};
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    if (STRIP_KEYS.has(key) && !(keepId && (key === "id" || key === "_id"))) continue;
    if (value == null) continue;
    if (REF_KEYS.has(key)) {
      if (Array.isArray(value)) {
        const refs = value.map(slimRef).filter(Boolean);
        if (refs.length) out[key] = refs;
      } else {
        const ref = slimRef(value);
        if (ref) out[key] = ref;
      }
      continue;
    }
    if (Array.isArray(value)) {
      out[key] = value.map((entry) =>
        entry && typeof entry === "object" ? stripForWrite(entry) : entry,
      );
      continue;
    }
    if (typeof value === "object") {
      out[key] = stripForWrite(value);
      continue;
    }
    out[key] = value;
  }
  if (keepId && record.id != null) out.id = record.id;
  return out;
}

/** Drop undefined / empty-string optional keys so "minimal" payloads stay lean. */
export function compact(body) {
  const out = {};
  for (const [key, value] of Object.entries(body ?? {})) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

export function withMockTag(value, tag, { mode = "suffix" } = {}) {
  const base = String(value ?? "").trim();
  if (!base) return `MOCK ${tag}`;
  if (mode === "prefix") return `MOCK ${tag} ${base}`.slice(0, 120);
  if (base.includes(String(tag))) return base;
  return `${base} [MOCK ${tag}]`.slice(0, 120);
}

export function mockEmail(sampleEmail, tag) {
  const raw = String(sampleEmail ?? "").trim();
  if (!raw.includes("@")) return `mock-${tag}@example.invalid`;
  const [local, domain] = raw.split("@");
  return `${local}+mock${tag}@${domain}`.slice(0, 120);
}

export function mockCode(sample, tag, prefix = "MK") {
  const base = String(sample ?? "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 8);
  return `${prefix}${tag}${base}`.slice(0, 24);
}

/** Make unique identity fields distinct for create / unique-edit. */
export function uniquifyClone(body, { tag } = {}) {
  const next = deepClone(body);
  if (typeof next.name === "string") next.name = withMockTag(next.name, tag);
  if (typeof next.fullName === "string") next.fullName = withMockTag(next.fullName, tag);
  if (typeof next.userName === "string") next.userName = `mock${tag}${next.userName}`.slice(0, 40);
  if (typeof next.email === "string") next.email = mockEmail(next.email, tag);
  if (typeof next.IDNumber === "string") next.IDNumber = mockCode(next.IDNumber, tag, "ID");
  if (typeof next.number === "string") next.number = mockCode(next.number, tag, "N");
  if (typeof next.code === "string") next.code = mockCode(next.code, tag, "C");
  if (typeof next.vin === "string") next.vin = mockCode(next.vin, tag, "VIN");
  if (typeof next.licensePlate === "string") next.licensePlate = mockCode(next.licensePlate, tag, "LP");
  if (typeof next.vehicleId === "string") next.vehicleId = mockCode(next.vehicleId, tag, "VH");
  if (typeof next.booking === "string") next.booking = mockCode(next.booking, tag, "BK");
  if (typeof next.containerNumber === "string") next.containerNumber = mockCode(next.containerNumber, tag, "CN");
  if (typeof next.sealNumber === "string") next.sealNumber = mockCode(next.sealNumber, tag, "SL");
  if (typeof next.routeAssignmentId === "string") next.routeAssignmentId = mockCode(next.routeAssignmentId, tag, "RA");
  if (typeof next.employeeGroupId === "string") next.employeeGroupId = mockCode(next.employeeGroupId, tag, "EG");
  if (typeof next.uid === "string") next.uid = `mockuid${tag}`;
  if (typeof next.purpose === "string") next.purpose = withMockTag(next.purpose, tag);
  if (typeof next.notes === "string") next.notes = withMockTag(next.notes, tag, { mode: "prefix" });
  return next;
}

/**
 * Unique edit: change non-identity presentation fields, keep unique keys.
 * Always succeeds as a non-duplicate update when the API allows the field set.
 */
export function editUnique(body, { tag } = {}) {
  const next = deepClone(body);
  if (typeof next.notes === "string" || next.notes === undefined) {
    next.notes = `MOCK unique-edit ${tag}`;
  }
  if (typeof next.purpose === "string") next.purpose = withMockTag(next.purpose, `U${tag}`);
  if (typeof next.price === "number") next.price = Number((Number(next.price) + 0.11).toFixed(2));
  if (typeof next.cost === "number") next.cost = Number((Number(next.cost) + 1).toFixed(2));
  if (typeof next.year === "number" && next.year > 0) next.year = next.year + 1;
  if (typeof next.fuelType === "string" && next.fuelType) {
    next.fuelType = next.fuelType === "diesel" ? "gas" : "diesel";
  }
  if (typeof next.phone1 === "string") next.phone1 = "555-0199";
  if (typeof next.active === "boolean") next.active = true;
  if (typeof next.title === "string") next.title = withMockTag(next.title || "Title", `U${tag}`);
  if (typeof next.department === "string") {
    next.department = withMockTag(next.department || "Dept", `U${tag}`);
  }
  return next;
}

/**
 * Duplicate edit: copy unique identity fields from an existing target onto this
 * record so the update collides (or becomes a true duplicate if the API allows).
 */
export function editToDuplicate(body, targetSample, { tag } = {}) {
  const target = stripForWrite(targetSample);
  const next = deepClone(body);
  for (const key of UNIQUE_FIELD_KEYS) {
    if (target[key] != null && target[key] !== "") next[key] = deepClone(target[key]);
  }
  // Route crews duplicate on branch + employee set.
  if (Array.isArray(target.employees)) next.employees = deepClone(target.employees);
  if (target.branch) next.branch = slimRef(target.branch) ?? next.branch;
  if (tag) next.notes = `MOCK duplicate-edit ${tag}`;
  return next;
}

/** Full clone from sample, then uniquify identity fields. */
export function fullUniqueFromSample(sample, { tag } = {}) {
  return uniquifyClone(stripForWrite(sample), { tag });
}
