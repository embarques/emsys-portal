"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";

import { SessionTransactionsLayout } from "@/components/accounting/session-transactions-panel";
import { AddTransactionWizard } from "@/components/accounting/add-transaction-wizard";
import { FormTabShell } from "@/components/forms/form-tab-shell";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { Button } from "@/components/ui/button";
import { isDuplicatePaymentWarning, type JournalWriteOptions } from "@/lib/accounting/daily-income/duplicate-payment";
import { normalizeDailyIncomeJournalError } from "@/lib/accounting/daily-income/journal-api-error";
import { canOpenEmployeesDirectory } from "@/components/accounting/open-employees-recovery-action";
import { formatFormMutationError, useUserError } from "@/lib/errors";
import { DEFAULT_CHART_ACCOUNT_LIST_PARAMS } from "@/lib/accounting/chart-accounts/types";
import {
  useAccountingPaymentMethods,
  useSessionDailyIncomeTransactions,
  useChartAccounts,
  useCreateDailyIncomeJournal,
  useIncomeStatementById,
  useCurrentIncomeStatement,
} from "@/lib/accounting/daily-income/hooks";
import { journalCreatedToastMessage } from "@/lib/accounting/daily-income/journal-form";
import {
  transactionEntryCategoryCopy,
  transactionEntryTabLabel,
  type TransactionEntryCategory,
} from "@/lib/accounting/daily-income/transaction-type-config";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import type { DailyIncomeJournalValues } from "@/lib/accounting/daily-income/types";
import { useEmployeePicker } from "@/lib/employees/hooks/use-employees";
import { useInvoice, useInvoices } from "@/lib/invoices/hooks/use-invoices";
import { useDailyRoutePicker } from "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes";
import {
  useUpdateWorkspaceTabLabel,
  useWorkspaceTabs,
} from "@/lib/layout/hooks/use-workspace-tabs";
import type { WorkspaceFormHostProps } from "@/lib/layout/workspace-form-registry";
import { useTranslation } from "@/lib/i18n";

export function DailyIncomeTransactionFormWorkspace(props: WorkspaceFormHostProps) {
  return props.mode === "edit"
    ? <RetiredTransactionEditor tabId={props.tabId} />
    : <DailyIncomeTransactionEntry {...props} />;
}

function RetiredTransactionEditor({ tabId }: { tabId: string }) {
  const { t } = useTranslation();
  const { closeFormTabAndReturn } = useWorkspaceTabs();
  return (
    <FormTabShell title={t("accounting.dailyIncome.immutableTitle")}>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-16 text-center">
        <p role="status" className="text-sm text-muted-foreground">{t("accounting.dailyIncome.immutableDescription")}</p>
        <Button variant="outline" onClick={() => closeFormTabAndReturn(tabId)}>
          {t("common.actions.close")}
        </Button>
      </div>
    </FormTabShell>
  );
}

function DailyIncomeTransactionEntry({
  tabId,
  entityId,
  transactionEntryType,
  transactionInvoiceId,
  formNonce,
}: WorkspaceFormHostProps) {
  const { t } = useTranslation();
  const { toErrorMessage } = useUserError();
  const transactionSessionId = useId();
  const [summaryContainer, setSummaryContainer] = useState<HTMLDivElement | null>(null);
  const [entryActive, setEntryActive] = useState(false);
  const [selectedEntryType, setSelectedEntryType] = useState<TransactionEntryCategory | null>(null);
  const { notifySuccess, notifyError } = useFeedback();
  const { hasPermission } = useAuth();
  const { closeFormTabAndReturn } = useWorkspaceTabs();
  const updateTabLabel = useUpdateWorkspaceTabLabel();
  const [formError, setFormError] = useState<string | null>(null);

  const addStatementId = entityId ? Number(entityId) : 0;
  const [recordingStatementId, setRecordingStatementId] = useState(0);
  const statementId = recordingStatementId || addStatementId;
  const statementQuery = useIncomeStatementById(statementId > 0 ? statementId : null);
  const currentStatementQuery = useCurrentIncomeStatement(statementQuery.data?.branch?.id ?? 0);
  const sessionTransactions = useSessionDailyIncomeTransactions(currentStatementQuery.data?.id ?? statementId, transactionSessionId);

  const employeesQuery = useEmployeePicker(200, {
    active: true,
    branchCode: statementQuery.data?.branch?.code,
  });
  const employees = useMemo(
    () => (employeesQuery.data?.items ?? []).filter((employee) => employee.active),
    [employeesQuery.data?.items],
  );
  const dailyRoutesQuery = useDailyRoutePicker(200, {
    branchCode: statementQuery.data?.branch?.code,
    branchId: statementQuery.data?.branch?.id,
  });
  const dailyRoutes = dailyRoutesQuery.data?.items ?? [];
  // Payment entry can search any invoice (paid or unpaid); the form blocks paid-off invoices.
  const invoicesQuery = useInvoices({
    page: 1,
    limit: 200,
    sort: "number:desc",
  });
  const targetInvoiceQuery = useInvoice(
    transactionInvoiceId ?? null,
    Boolean(transactionInvoiceId),
  );
  const targetInvoice = targetInvoiceQuery.data ?? null;
  const entryInvoices = useMemo(() => {
    const invoices = invoicesQuery.data?.items ?? [];
    if (!targetInvoice || invoices.some((invoice) => invoice.invoiceId === targetInvoice.invoiceId)) {
      return invoices;
    }
    return [targetInvoice, ...invoices];
  }, [invoicesQuery.data?.items, targetInvoice]);
  const accountsQuery = useChartAccounts({ ...DEFAULT_CHART_ACCOUNT_LIST_PARAMS }, true);
  const bankAccountsQuery = useChartAccounts(
    { ...DEFAULT_CHART_ACCOUNT_LIST_PARAMS, type: "BANK" },
    true,
  );
  const paymentMethodsQuery = useAccountingPaymentMethods(true);
  const entryLookups = [employeesQuery, dailyRoutesQuery, invoicesQuery, accountsQuery, bankAccountsQuery, paymentMethodsQuery, targetInvoiceQuery];
  const lookupLoading = entryLookups.some((query) => query.isLoading);
  const failedLookups = entryLookups.filter((query) => query.isError);
  const lookupError = failedLookups.length ? toErrorMessage(failedLookups[0].error) : null;
  const retryLookups = () => { for (const query of failedLookups) void query.refetch(); };

  const createJournal = useCreateDailyIncomeJournal(transactionSessionId);

  const statement = currentStatementQuery.data ?? null;
  const initialEntryType = transactionEntryType as TransactionEntryCategory | undefined;
  const activeEntryType = selectedEntryType ?? initialEntryType;
  const entryCopy = activeEntryType ? transactionEntryCategoryCopy(activeEntryType, t) : null;
  const isSubmitting = createJournal.isPending;

  useEffect(() => {
    // Re-clicking the same tab group restarts with a new entry type / nonce.
    setSelectedEntryType(null);
    setEntryActive(false);
    setFormError(null);
  }, [transactionEntryType, formNonce]);

  useEffect(() => {
    if (!initialEntryType) return;
    // Keep the coarse group title on the nav tab (Invoice / Register Income / Expenses / …).
    updateTabLabel(tabId, transactionEntryTabLabel(initialEntryType, t));
  }, [initialEntryType, tabId, t, updateTabLabel]);

  async function saveJournal(values: DailyIncomeJournalValues, options?: JournalWriteOptions): Promise<void> {
    if (!statement) return Promise.reject(new Error(t("accounting.dailyIncome.errors.noCloseoutLoaded")));
    setFormError(null);

    try {
      const journal = await createJournal.mutateAsync({ statement, values, options });
      if (journal?.incomeStatementId) setRecordingStatementId(journal.incomeStatementId);
      if (values.clearPaymentOnSave && journal?.clearanceStatus !== "CLEARED") {
        notifyError(t("accounting.dailyIncome.toasts.paymentSavedClearanceUnconfirmed"));
      } else if (values.clearPaymentOnSave && journal?.reconciliationStatus === "OUTSTANDING") {
        notifyError(t("accounting.dailyIncome.toasts.paymentClearedReconciliationPending"));
      } else {
        notifySuccess(journalCreatedToastMessage({ ...values, invoiceNumber: journal?.invoice?.number || values.invoiceNumber }, t));
      }
    } catch (error) {
      if (isDuplicatePaymentWarning(error) && !options?.allowDuplicatePayment) throw error;
      setFormError(
        formatFormMutationError(error, t, {
          formatConflict: (mutationError) =>
            normalizeDailyIncomeJournalError(mutationError, {
              canManageEmployees: canOpenEmployeesDirectory(hasPermission),
            }),
        }),
      );
      return Promise.reject(error);
    }
  }

  if (statementQuery.isLoading || currentStatementQuery.isLoading) {
    return (
      <FormTabShell title={t("accounting.dailyIncome.wizard.addTitle")}>
        <div role="status" className="flex flex-1 items-center justify-center gap-2 px-5 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {t("accounting.dailyIncome.loading.closeout")}
        </div>
      </FormTabShell>
    );
  }

  if (!statement) {
    const message = statementQuery.isError || currentStatementQuery.isError
      ? toErrorMessage(statementQuery.error ?? currentStatementQuery.error)
      : t("accounting.dailyIncome.errors.closeoutNotFound");
    return (
      <FormTabShell title={t("accounting.dailyIncome.wizard.addTitle")}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-16 text-center">
          <p role="alert" className="text-sm text-destructive">{message}</p>
          {statementQuery.isError || currentStatementQuery.isError ? <Button variant="outline" disabled={statementQuery.isFetching || currentStatementQuery.isFetching} onClick={() => {
            if (statementQuery.isError) void statementQuery.refetch();
            if (currentStatementQuery.isError) void currentStatementQuery.refetch();
          }}>{t("common.actions.retry")}</Button> : null}
          <Button variant="outline" onClick={() => closeFormTabAndReturn(tabId)}>
            {t("common.actions.close")}
          </Button>
        </div>
      </FormTabShell>
    );
  }

  const wizard = (
    <FormTabShell
      compactHeader
      title={entryCopy?.label ?? t("accounting.dailyIncome.wizard.addTitle")}
      description={
        entryCopy?.description ??
        t("accounting.dailyIncome.tabs.closeoutLabel", {
          id: String(statement.id).padStart(5, "0"),
          date: statement.date,
        })
      }
      actions={!entryActive ? (
        <Button type="button" variant="ghost" size="icon" aria-label={t("common.actions.close")} disabled={isSubmitting} onClick={() => closeFormTabAndReturn(tabId)}>
          <X className="size-4" />
        </Button>
      ) : undefined}
      className="min-w-0"
    >
      <AddTransactionWizard
        key={`${initialEntryType ?? "add"}-${formNonce ?? 0}`}
        presentation="tab"
        open
        mode="add"
        initialEntryType={initialEntryType}
        initialInvoice={targetInvoice ?? undefined}
        summaryContainer={summaryContainer}
        summaryCurrency={statement.currency}
        onEntryActiveChange={setEntryActive}
        onSelectedEntryTypeChange={setSelectedEntryType}
        employees={employees}
        dailyRoutes={dailyRoutes}
        statementDate={statement.date}
        statementBranchId={statement.branch?.id}
        statementBranchCode={statement.branch?.code}
        accounts={accountsQuery.data?.items ?? []}
        bankAccounts={bankAccountsQuery.data?.items ?? []}
        invoices={entryInvoices}
        paymentMethods={paymentMethodsQuery.data ?? []}
        lookupLoading={lookupLoading}
        lookupError={lookupError}
        onRetryLookups={retryLookups}
        isSubmitting={isSubmitting}
        error={formError}
        onSubmit={saveJournal}
        onCancel={() => closeFormTabAndReturn(tabId)}
      />
    </FormTabShell>
  );
  return <SessionTransactionsLayout summaryRef={setSummaryContainer} entries={sessionTransactions} currency={statement.currency}>{wizard}</SessionTransactionsLayout>;
}
