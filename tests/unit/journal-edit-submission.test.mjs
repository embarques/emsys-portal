import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { createPortalLoader } from "../../scripts/lib/portal-modules.mjs";

const require = createRequire(import.meta.url);
const filename = "src/components/accounting/daily-income-transaction-form-workspace.tsx";
const source = ts.transpileModule(readFileSync(filename, "utf8"), {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

test("a restored transaction edit tab shows void or reverse guidance and mounts no entry form", () => {
  const load = createPortalLoader({});
  const container = ({ children }) => children;
  const mocks = {
    "@/components/accounting/add-transaction-wizard": {
      AddTransactionWizard: () => assert.fail("Restored edit tab opened a transaction form"),
    },
    "@/components/accounting/session-transactions-panel": {},
    "@/components/accounting/open-employees-recovery-action": {},
    "@/components/forms/form-tab-shell": { FormTabShell: container },
    "@/components/app-shell/feedback-provider": {},
    "@/components/ui/button": { Button: container },
    "@/lib/errors": {},
    "@/lib/accounting/daily-income/hooks": {
      useCreateDailyIncomeJournal: () => assert.fail("Restored edit tab initialized a mutation"),
    },
    "@/lib/auth/hooks/use-auth": {},
    "@/lib/employees/hooks/use-employees": {},
    "@/lib/invoices/hooks/use-invoices": {},
    "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes": {},
    "@/lib/layout/hooks/use-workspace-tabs": { useWorkspaceTabs: () => ({ closeFormTabAndReturn() {} }) },
    "@/lib/i18n": { useTranslation: () => ({ t: key => key }) },
  };
  const loaded = { exports: {} };
  new Function("require", "module", "exports", source)(name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith("@/")) return load(`src/${name.slice(2)}.ts`);
    return require(name);
  }, loaded, loaded.exports);
  const markup = renderToStaticMarkup(React.createElement(loaded.exports.DailyIncomeTransactionFormWorkspace, {
    tabId: "edit-tab", mode: "edit", entityId: "journal-1",
  }));
  assert.match(markup, /accounting\.dailyIncome\.immutableDescription/);
});
