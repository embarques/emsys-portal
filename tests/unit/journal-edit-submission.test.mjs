import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { createPortalLoader } from "../../scripts/lib/portal-modules.mjs";

const require = createRequire(import.meta.url);
// Match the CommonJS context consumed by the transpiled feature hook.
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
const filename = "src/components/accounting/daily-income-transaction-form-workspace.tsx";
const source = ts.transpileModule(readFileSync(filename, "utf8"), {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function fixture({ updateError, updateResponse, journalOverrides = {}, canUpdate = true } = {}) {
  const calls = [], closed = [], notices = [];
  const journal = {
    id: "journal-1", incomeStatementId: 42, version: 7,
    transactionType: "EXPENSE", transactionAmount: 25, description: "Original",
    reconciliationStatus: "OUTSTANDING", clearanceStatus: "NOT_REQUIRED",
    allowedActions: { edit: true },
    ...journalOverrides,
  };
  const statement = { id: 42, status: "OPEN", currency: "USD", rate: 1, branch: { id: 2 } };
  const query = data => ({ data, isLoading: false, isError: false });
  const loadFeature = createPortalLoader({ apiClient: { put: async (url, body) => {
    calls.push({ url, body });
    if (updateError) throw updateError;
    return updateResponse ?? { success: true, data: journal };
  } } });
  const form = loadFeature("src/lib/accounting/daily-income/journal-form.ts");
  const api = loadFeature("src/lib/accounting/daily-income/api.ts");
  let wizard;
  const container = ({ children }) => children;
  const hooks = {
    useDailyIncomeJournal: () => query(journal),
    useIncomeStatementById: () => query(statement),
    useCurrentIncomeStatement: () => query(statement),
    useSessionDailyIncomeTransactions: () => [],
    useChartAccounts: () => query({ items: [] }),
    useAccountingPaymentMethods: () => query([]),
    useCreateDailyIncomeJournal: () => ({ isPending: false }),
    useUpdateDailyIncomeJournal: () => ({ isPending: false, mutateAsync: ({ id, statement, values, options }) => api.updateDailyIncomeJournal(id, statement, values, options) }),
  };
  const mocks = {
    "./journal-correction-dialog": { JournalCorrectionDialog: () => null },
    "@/components/accounting/open-employees-recovery-action": { canOpenEmployeesDirectory: () => false },
    "@/components/accounting/session-transactions-panel": { SessionTransactionsLayout: container },
    "@/components/accounting/add-transaction-wizard": { AddTransactionWizard: props => { wizard = props; return null; } },
    "@/components/forms/form-tab-shell": { FormTabShell: container },
    "@/components/app-shell/feedback-provider": { useFeedback: () => ({ notifySuccess: message => notices.push(message), notifyError: () => {} }) },
    "@/components/ui/button": { Button: container },
    "@/lib/errors": {
      formatFormMutationError: error => error?.message ?? String(error),
      useUserError: () => ({ toErrorMessage: error => error?.message ?? String(error) }),
    },
    "@/lib/accounting/daily-income/hooks": hooks,
    "@/lib/accounting/daily-income/journal-form": form,
    "@/lib/auth/hooks/use-auth": { useAuth: () => ({ hasPermission: () => canUpdate }) },
    "@/lib/employees/hooks/use-employees": { useEmployeePicker: () => query({ items: [] }) },
    "@/lib/invoices/hooks/use-invoices": { useInvoices: () => query({ items: [] }), useInvoice: () => query(undefined) },
    "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes": { useDailyRoutePicker: () => query({ items: [] }) },
    "@/lib/layout/hooks/use-workspace-tabs": { useWorkspaceTabs: () => ({ closeFormTabAndReturn: id => closed.push(id) }), useUpdateWorkspaceTabLabel: () => () => {} },
    "@/lib/i18n": { useTranslation: () => ({ t: key => key }) },
  };
  const editHook = { exports: {} };
  const editHookSource = ts.transpileModule(readFileSync("src/lib/accounting/daily-income/use-journal-edit.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function("require", "module", "exports", editHookSource)(name => {
    if (name === "./hooks") return hooks;
    if (name in mocks) return mocks[name];
    if (name.startsWith("./")) return loadFeature(`src/lib/accounting/daily-income/${name.slice(2)}.ts`);
    if (name.startsWith("@/")) return loadFeature(`src/${name.slice(2)}.ts`);
    return require(name);
  }, editHook, editHook.exports);
  mocks["@/lib/accounting/daily-income/use-journal-edit"] = editHook.exports;
  const loaded = { exports: {} };
  new Function("require", "module", "exports", source)(name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith("@/")) return loadFeature(`src/${name.slice(2)}.ts`);
    return require(name);
  }, loaded, loaded.exports);
  renderToStaticMarkup(React.createElement(QueryClientProvider, { client: new QueryClient() },
    React.createElement(loaded.exports.DailyIncomeTransactionFormWorkspace, { tabId: "edit-tab", mode: "edit", entityId: journal.id })));
  return { wizard, values: form.journalToFormValues(journal), calls, closed, notices };
}

test("desktop journal edits send the loaded version and retain explicit duplicate-payment consent", async () => {
  const { wizard, values, calls, closed } = fixture();
  await wizard.onSubmit({ ...values, description: "Corrected" }, { allowDuplicatePayment: true, expectedVersion: 99 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/journals/journal-1");
  assert.equal(calls[0].body.expectedVersion, 7);
  assert.equal(calls[0].body.description, "Corrected");
  assert.equal(calls[0].body.allowDuplicatePayment, true);
  assert.deepEqual(closed, ["edit-tab"]);
});

test("unchanged desktop journal saves close without sending an update", async () => {
  const { wizard, values, calls, closed, notices } = fixture();
  await wizard.onSubmit(values);
  assert.deepEqual(calls, []);
  assert.deepEqual(closed, ["edit-tab"]);
  assert.deepEqual(notices, ["common.form.noChanges"]);
});

test("a stale-version rejection preserves the editor and does not report a successful save", async () => {
  const conflict = Object.assign(new Error("Journal version changed"), { response: { status: 409, data: { message: "Journal version changed" } } });
  const { wizard, values, calls, closed, notices } = fixture({ updateError: conflict });
  await assert.rejects(wizard.onSubmit({ ...values, description: "Corrected" }), /Journal version changed/);
  assert.equal(calls[0].body.expectedVersion, 7);
  assert.deepEqual(closed, []);
  assert.deepEqual(notices, []);
});

test("unconfirmed or mismatched update acknowledgments keep the editor open", async () => {
  for (const updateResponse of [{ success: true }, { success: true, data: { id: "different-journal" } }]) {
    const { wizard, values, closed, notices } = fixture({ updateResponse });
    assert.ok(wizard);
    await assert.rejects(wizard.onSubmit({ ...values, description: "Corrected" }), /update could not be confirmed/);
    assert.deepEqual(closed, []);
    assert.deepEqual(notices, []);
  }
});

test("desktop editor denies incomplete lifecycle state and missing update permission", () => {
  for (const options of [{ canUpdate: false }, { journalOverrides: { reconciliationStatus: undefined } },
    { journalOverrides: { pendingChange: true } }, { journalOverrides: { version: 1.5 } }]) {
    const { wizard, calls } = fixture(options);
    assert.equal(wizard, undefined);
    assert.deepEqual(calls, []);
  }
});
