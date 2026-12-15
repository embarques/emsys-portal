import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

function loader(boundaries = {}) {
  const cache = new Map();
  function load(relative) {
    const filename = path.isAbsolute(relative) ? relative : path.join(root, relative);
    if (cache.has(filename)) return cache.get(filename).exports;
    const loaded = { exports: {} };
    cache.set(filename, loaded);
    const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    function localRequire(id) {
      if (id in boundaries) return boundaries[id];
      if (id.startsWith("@/") || id.startsWith(".")) {
        const file = id.startsWith("@/")
          ? path.join(root, "src", id.slice(2))
          : path.resolve(path.dirname(filename), id);
        const candidates = [`${file}.ts`, `${file}.tsx`, file];
        const match = candidates.find((candidate) => fs.existsSync(candidate));
        if (!match) throw new Error(`Unable to resolve ${id}`);
        return load(match);
      }
      return require(id);
    }
    new Function("require", "module", "exports", source)(localRequire, loaded, loaded.exports);
    return loaded.exports;
  }
  return load;
}

const display = loader()("src/lib/complaints/display.ts");

test("complainant label prefers customer name then free-text name", () => {
  assert.equal(
    display.complaintComplainantLabel({
      complainantCustomerName: "Ada",
      complainantName: "Ignored",
    }),
    "Ada"
  );
  assert.equal(
    display.complaintComplainantLabel({
      complainantName: "Walk-in",
    }),
    "Walk-in"
  );
});

test("open status helper treats only open as open", () => {
  assert.equal(display.complaintIsOpen({ status: "open" }), true);
  assert.equal(display.complaintIsOpen({ status: "closed" }), false);
});

test("locale catalogs share complaint validation and related keys", () => {
  const en = JSON.parse(fs.readFileSync(path.join(root, "src/locales/en/complaints.json"), "utf8"));
  const es = JSON.parse(fs.readFileSync(path.join(root, "src/locales/es/complaints.json"), "utf8"));
  for (const key of [
    ["form", "validation", "subjectRequired"],
    ["form", "validation", "resolutionRequired"],
    ["related", "new"],
    ["detail", "historyBlocked"],
  ]) {
    let enNode = en;
    let esNode = es;
    for (const part of key) {
      enNode = enNode[part];
      esNode = esNode[part];
    }
    assert.equal(typeof enNode, "string");
    assert.equal(typeof esNode, "string");
  }
});

test("the Complaints flag gates sidebar navigation, direct links and restored tabs", async (t) => {
  const key = "NEXT_PUBLIC_COMPLAINTS_ENABLED";
  const previous = process.env[key];
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });

  const unavailable = new Error("not found");
  const ComplaintsWorkspace = () => null;
  const { redirects } = require("../../next.config.js");
  function loadPortal() {
    return loader({
      "next/navigation": { notFound: () => { throw unavailable; } },
      "@/components/complaints/complaints-workspace": { ComplaintsWorkspace },
      "@/lib/layout/workspace-tab-limits": { getMaxWorkspaceTabs: () => 10 },
    });
  }

  const complaintsTab = { id: "complaints", label: "Complaints", href: "/complaints?view=12", number: 2 };
  const reportsTab = { id: "reports", label: "Reports", href: "/reports", number: 1 };
  function restoreTabs(load) {
    const { default: reduce, hydrateWorkspaceTabs } = load("src/lib/store/layout/tabs-slice.ts");
    return reduce(undefined, hydrateWorkspaceTabs({
      tabs: [reportsTab, complaintsTab],
      activeTabId: complaintsTab.id,
    }));
  }
  function sidebarHrefs(load) {
    return load("src/config/navigation.ts").navigation
      .flatMap((group) => group.items.map((item) => item.href));
  }

  delete process.env[key];
  const disabled = loadPortal();
  assert.ok(sidebarHrefs(disabled).includes("/reports"));
  assert.ok(!sidebarHrefs(disabled).includes("/complaints"));
  assert.deepEqual((await redirects()).find(({ source }) => source === "/complaints"), {
    source: "/complaints",
    destination: "/",
    permanent: false,
  });
  assert.throws(disabled("src/app/(dashboard)/complaints/page.tsx").default, (error) => error === unavailable);
  const restored = restoreTabs(disabled);
  assert.deepEqual(restored.tabs.map((tab) => tab.id), [reportsTab.id]);
  assert.equal(restored.activeTabId, reportsTab.id);

  process.env[key] = "true";
  const enabled = loadPortal();
  assert.ok(sidebarHrefs(enabled).includes("/complaints"));
  assert.ok(!(await redirects()).some(({ source }) => source === "/complaints"));
  assert.equal(enabled("src/app/(dashboard)/complaints/page.tsx").default().type, ComplaintsWorkspace);
  assert.equal(restoreTabs(enabled).activeTabId, complaintsTab.id);
});

test("disabled Complaints suppresses cached notification items and their loading state", () => {
  const seen = [];
  const load = loader({
    "react": { useMemo: (compute) => compute() },
    "@/lib/auth/hooks/use-auth": { useAuth: () => ({ hasPermission: () => true }) },
    "@/lib/complaints/feature": { isComplaintsEnabled: () => false },
    "@/lib/complaints/hooks/use-complaints": {
      useComplaintNotifications: (enabled) => {
        seen.push(enabled);
        return { data: [{ id: "complaint", notifiedAt: "2026-12-11" }], isLoading: true };
      },
    },
    "@/lib/user-activities/hooks/use-user-activities": {
      useUserActivities: () => ({
        data: { items: [{ activityId: "activity", severity: "rare", timestamp: "2026-12-11" }] },
        isLoading: false,
      }),
    },
    "@/lib/vehicles/hooks/use-vehicle-compliance-due": { useVehicleComplianceDue: () => ({ items: [] }) },
  });
  const { useTopbarNotifications } = load("src/lib/notifications/hooks/use-topbar-notifications.ts");
  const notifications = useTopbarNotifications();
  assert.deepEqual(seen, [false]);
  assert.deepEqual(notifications.items.map((item) => item.kind), ["rare-activity"]);
  assert.equal(notifications.isLoading, false);
});
