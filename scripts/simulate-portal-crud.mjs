#!/usr/bin/env node
/**
 * Populate a wipeable mock DB with portal directory mock data.
 *
 * For every selected entity:
 *   1. CREATE minimal-field row(s)
 *   2. CREATE fully-populated row(s) (cloned from an existing sample when available)
 *   3. For invoices: also CREATE minimal/full with system-generated numbers
 *      (autoGenerateNumber) and confirm list/readback of the assigned number
 *   4. EDIT one created row without becoming a duplicate (unique edit)
 *   5. EDIT another created row to adopt an existing row's unique fields
 *      (duplicate edit — 409/conflict is recorded as expected when the API rejects it)
 *
 * Resources (dependency order):
 *   branches, roles, barcode-statuses, invoice-policies, employee-titles,
 *   items, customers, employees, users, vehicles, containers, predefined-routes,
 *   route-crews, daily-routes, appointments, barcodes, invoices
 *
 * Created rows are deleted by default. Pass `--keep` to leave this run's rows.
 *
 * Usage:
 *   EMSYS_TOKEN='<jwt>' npm run simulate:crud
 *   EMSYS_TOKEN='<jwt>' npm run simulate:crud -- --only customers,invoices
 *   EMSYS_TOKEN='<jwt>' npm run simulate:crud -- --copies 1 --user-uid '<uid>'
 *   EMSYS_TOKEN='<jwt>' npm run simulate:crud -- --keep
 */

import { createApiSuite } from "./lib/api-suite.mjs";
import {
  listLookalikeResources,
  selectLookalikeResources,
} from "./lib/lookalike-resources.mjs";

function parseCsv(value) {
  return String(value ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

if (process.argv.includes("--list")) {
  console.log("Resource id | portal route | API path | aliases");
  for (const resource of listLookalikeResources()) {
    const aliases = resource.aliases?.length ? resource.aliases.join(",") : "—";
    console.log(
      `${resource.id.padEnd(22)} ${resource.portalRoute.padEnd(24)} ${resource.path.padEnd(28)} ${aliases}`,
    );
  }
  process.exit(0);
}

const suite = createApiSuite({
  title: "Portal mock data simulator (minimal + full + unique/duplicate edits)",
  usage: `  --copies <n>              Minimal and full creates each (default: 1)
  --only <ids>              Comma-separated resource ids
  --skip <ids>              Exclude resource ids
  --user-uid <uid>          Firebase uid for first minimal user create
  --keep                    Keep rows created by this run (default: delete them)
  --list                    Print resource ids and exit
`,
  options: {
    copies: { env: "EMSYS_SIM_COPIES", flag: "--copies", takesValue: true },
    only: { env: "EMSYS_SIM_ONLY", flag: "--only", takesValue: true },
    skip: { env: "EMSYS_SIM_SKIP", flag: "--skip", takesValue: true },
    userUid: { env: "EMSYS_TEST_USER_UID", flag: "--user-uid", takesValue: true },
    keep: { env: "EMSYS_SIM_KEEP", flag: "--keep" },
  },
});

const copies = Math.max(1, Number(suite.opts.copies || process.env.EMSYS_SIM_COPIES || 1) || 1);
const only = parseCsv(suite.opts.only);
const skip = parseCsv(suite.opts.skip);
const resources = selectLookalikeResources({ only, skip });

suite.banner([
  `Creates:  ${copies} minimal + ${copies} full per resource`,
  `Numbers:  invoices also create system-generated (autoGenerateNumber) variants`,
  `Edits:    1 unique (no duplicate) + 1 duplicate-intent per resource`,
  `Cleanup:  ${suite.opts.keep ? "keep created rows" : "yes (delete created — default)"}`,
  `User uid: ${suite.opts.userUid || "(synthetic mock-uid-*)"}`,
  `Resources:${resources.map((resource) => resource.id).join(", ") || "(none)"}`,
]);

if (!resources.length) {
  console.error("No resources selected. Use --list to see ids.");
  process.exit(1);
}

const created = [];

function cloneCtx(extra = {}) {
  return {
    stamp: suite.stamp,
    request: suite.request,
    ok: suite.ok,
    rowsOf: suite.rowsOf,
    userUid: suite.opts.userUid || "",
    ...extra,
  };
}

async function readFull(path, id) {
  if (id == null) return null;
  const res = await suite.request("GET", `${path}/${id}`);
  if (!suite.ok(res)) return null;
  const data = res.json?.data;
  return data && typeof data === "object" && !Array.isArray(data) ? data : null;
}

async function listSamples(resource) {
  const listPath = `${resource.path}${resource.listQuery ?? "?page=1&limit=10"}`;
  const list = await suite.listOrExit(listPath, `LIST ${resource.path}`);
  const rows = suite.rowsOf(list);
  const samples = [];
  for (const row of rows.slice(0, 5)) {
    const id = row?.id ?? row?._id;
    const full = (await readFull(resource.path, id)) ?? row;
    if (full) samples.push(full);
  }
  return samples;
}

function ifMatchHeaders(version) {
  if (typeof version === "string" && /^v1:[0-9a-f]{64}$/i.test(version)) {
    return { "If-Match": `"${version}"` };
  }
  return undefined;
}

async function hydrateCreated(resource, id, body) {
  const full = await readFull(resource.path, id);
  return {
    resource,
    id,
    body: full
      ? {
          ...body,
          // Keep write-friendly fields; portal updates often round-trip live GET data.
          ...(full.name != null ? { name: full.name } : {}),
          ...(full.number != null ? { number: full.number } : {}),
          ...(full.title != null ? { title: full.title } : {}),
          ...(full.version != null ? { version: full.version } : {}),
        }
      : body,
    version: full?.version,
    fill: undefined,
  };
}

async function assertSystemInvoiceNumber(resource, entry) {
  const live = await readFull(resource.path, entry.id);
  const number = String(live?.number ?? "").trim();
  const source = String(live?.numberSource ?? "").trim().toLowerCase();
  if (!number) {
    suite.fail(`system number for ${entry.id}`, 0, "GET missing assigned invoice number");
    return;
  }
  suite.pass(
    `system number for ${entry.id}`,
    `number=${number} source=${source || "—"}`,
  );
  if (source && source !== "system") {
    suite.note(`${resource.id}: expected numberSource=system, got ${source}`);
  }
  entry.body = { ...entry.body, number, ...(live?.numberSource != null ? { numberSource: live.numberSource } : {}) };

  const listed = await suite.request("POST", `${resource.path}/search?page=1&limit=10&offset=0`, {
    filters: [{ field: "number", operator: "eq", value: number }],
  });
  const rows = suite.rowsOf(listed);
  const hit = rows.find((row) => String(row?.number ?? "") === number || String(row?.id) === String(entry.id));
  if (suite.ok(listed) && hit) {
    suite.pass(`LIST invoices by system number`, number);
  } else if (suite.ok(listed)) {
    suite.fail(`LIST invoices by system number`, 0, `no row for ${number}`);
  } else {
    suite.fail(`LIST invoices by system number`, listed.status, suite.errDetail(listed));
  }
}

async function createFrom(resource, sample, { index, fill, kind, numberMode = "manual" }) {
  const modeLabel = numberMode === "system" ? "system" : "own";
  let body;
  try {
    body = await resource.buildCreate(sample, cloneCtx({ index, fill, kind, numberMode }));
  } catch (error) {
    suite.note(`${resource.id}: skip ${fill}/${modeLabel} #${index} — ${error.message}`);
    return null;
  }

  const create = await suite.request("POST", resource.path, body);
  const id = suite.extractId(create);
  if (suite.ok(create) && id != null) {
    suite.pass(`POST ${resource.path} (${fill}/${modeLabel} #${index})`, `id=${id}`);
    const entry = await hydrateCreated(resource, id, body);
    entry.fill = fill;
    entry.numberMode = numberMode;
    if (resource.requiresVersion && !entry.version) {
      suite.note(`${resource.id}: created without version — edits may 428`);
    } else if (entry.version) {
      suite.pass(`version for ${id}`, entry.version.slice(0, 12) + "…");
    }
    if (numberMode === "system" && resource.id === "invoices") {
      await assertSystemInvoiceNumber(resource, entry);
    }
    created.push(entry);
    return entry;
  }

  suite.fail(
    `POST ${resource.path} (${fill}/${modeLabel} #${index})`,
    create.status,
    suite.errDetail(create),
  );
  return null;
}

async function updateFrom(resource, entry, { intent, targetSample, index = 1 }) {
  let body;
  try {
    body = await resource.buildUpdate(entry.body, cloneCtx({ intent, targetSample, index }));
  } catch (error) {
    suite.note(`${resource.id}: skip ${intent} edit — ${error.message}`);
    return;
  }
  if (entry.id != null) body = { ...body, id: entry.id };

  // Refresh version right before write when the resource is optimistic-locked.
  if (resource.requiresVersion || entry.version) {
    const live = await readFull(resource.path, entry.id);
    if (live?.version) entry.version = live.version;
  }

  const headers = ifMatchHeaders(entry.version);
  if ((resource.requiresVersion || entry.version) && !headers) {
    suite.note(`${resource.id}: skip ${intent} edit — VERSION_REQUIRED (no If-Match available)`);
    return;
  }

  const update = await suite.request("PUT", `${resource.path}/${entry.id}`, body, headers);
  const detail = suite.errDetail(update);

  if (intent === "duplicate") {
    if (suite.ok(update)) {
      suite.pass(
        `PUT ${resource.path}/${entry.id} (duplicate edit accepted)`,
        "row now shares unique fields with sample",
      );
      entry.body = body;
      const live = await readFull(resource.path, entry.id);
      if (live?.version) entry.version = live.version;
      return;
    }
    if (
      update.status === 409 ||
      update.status === 428 ||
      /duplicate|already|exists|same|conflict|VERSION_REQUIRED/i.test(detail)
    ) {
      suite.pass(
        `PUT ${resource.path}/${entry.id} (duplicate edit rejected)`,
        detail || String(update.status),
      );
      return;
    }
    suite.fail(`PUT ${resource.path}/${entry.id} (duplicate edit)`, update.status, detail);
    return;
  }

  if (suite.check(`PUT ${resource.path}/${entry.id} (unique edit)`, update)) {
    entry.body = body;
    const live = await readFull(resource.path, entry.id);
    if (live?.version) entry.version = live.version;
  }
}

async function runResource(resource) {
  console.log(`\n=== ${resource.label} (${resource.portalRoute} → ${resource.path}) ===`);
  const samples = await listSamples(resource);
  const primary = samples[0] ?? null;
  const secondary = samples[1] ?? samples[0] ?? null;

  if (primary) {
    suite.pass(
      `sample A`,
      `id=${primary.id ?? primary._id ?? "?"} name=${primary.name ?? primary.number ?? primary.code ?? "—"}`,
    );
  } else {
    suite.note(`${resource.id}: no existing samples — using hard-coded minimum/full builders`);
  }
  if (secondary && secondary !== primary) {
    suite.pass(
      `sample B`,
      `id=${secondary.id ?? secondary._id ?? "?"} name=${secondary.name ?? secondary.number ?? secondary.code ?? "—"}`,
    );
  }

  if (!resource.buildCreate) {
    suite.note(`${resource.id}: no create builder`);
    return;
  }

  const made = [];
  const numberModes = Array.isArray(resource.createNumberModes) && resource.createNumberModes.length
    ? resource.createNumberModes
    : ["manual"];

  for (const numberMode of numberModes) {
    for (let index = 1; index <= copies; index += 1) {
      const row = await createFrom(resource, primary, {
        index,
        fill: "minimal",
        kind: "M",
        numberMode,
      });
      if (row) made.push(row);
    }

    for (let index = 1; index <= copies; index += 1) {
      const row = await createFrom(resource, primary, {
        index,
        fill: "full",
        kind: "F",
        numberMode,
      });
      if (row) made.push(row);
    }
  }

  if (!made.length) {
    suite.note(`${resource.id}: nothing created — edits skipped`);
    return;
  }

  if (!resource.buildUpdate) {
    suite.note(`${resource.id}: no update builder`);
    return;
  }

  // Unique edit on the first created row (stay non-duplicate).
  await updateFrom(resource, made[0], { intent: "unique" });

  // Duplicate edit on a second created row (or the same if only one), targeting sample A.
  const dupTarget = secondary ?? primary;
  const dupEntry = made[1] ?? made[0];
  if (!dupTarget) {
    suite.note(`${resource.id}: no existing sample to duplicate against — skip duplicate edit`);
    return;
  }
  await updateFrom(resource, dupEntry, { intent: "duplicate", targetSample: dupTarget });
}

for (const resource of resources) {
  await runResource(resource);
}

if (!suite.opts.keep && created.length) {
  console.log("\n=== Cleanup (this run only) ===");
  for (const entry of [...created].reverse()) {
    let headers;
    if (entry.resource.requiresVersion || entry.version) {
      const live = await readFull(entry.resource.path, entry.id);
      if (live?.version) entry.version = live.version;
      headers = ifMatchHeaders(entry.version);
      if (!headers) {
        suite.note(
          `skip DELETE ${entry.resource.path}/${entry.id} — VERSION_REQUIRED (no If-Match)`,
        );
        continue;
      }
    }
    const del = await suite.request(
      "DELETE",
      `${entry.resource.path}/${entry.id}`,
      undefined,
      headers,
    );
    suite.check(`DELETE ${entry.resource.path}/${entry.id}`, del);
  }
} else if (created.length) {
  suite.note(`Kept ${created.length} created row(s) (--keep).`);
}

suite.finish("Minimal/full create + unique/duplicate edit simulation complete.");
