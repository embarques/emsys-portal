"use client";

import { useEffect, useMemo, useState } from "react";

import { AddTransactionWizard } from "@/components/accounting/add-transaction-wizard";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { canOpenEmployeesDirectory } from "@/components/accounting/open-employees-recovery-action";
import { isDuplicatePaymentWarning, type JournalWriteOptions } from "@/lib/accounting/daily-income/duplicate-payment";
import { normalizeDailyIncomeJournalError } from "@/lib/accounting/daily-income/journal-api-error";
import { DEFAULT_CHART_ACCOUNT_LIST_PARAMS } from "@/lib/accounting/chart-accounts/types";
import {
  useAccountingPaymentMethods,
  useChartAccounts,
  useCreateDailyIncomeJournal,
} from "@/lib/accounting/daily-income/hooks";
import { journalCreatedToastMessage } from "@/lib/accounting/daily-income/journal-form";
import type { TransactionEntryCategory } from "@/lib/accounting/daily-income/transaction-type-config";
import type {
  DailyIncomeJournalValues,
  DailyIncomeStatement,
} from "@/lib/accounting/daily-income/types";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { formatFormMutationError, useUserError } from "@/lib/errors";
import { useEmployeePicker } from "@/lib/employees/hooks/use-employees";
import { useInvoice, useInvoices } from "@/lib/invoices/hooks/use-invoices";
import type { Invoice } from "@/lib/invoices/types";
import { useDailyRoutePicker } from "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes";
import { useTranslation } from "@/lib/i18n";

/** Fast invoice entries that stay in a popup instead of a workspace tab. */
export const INVOICE_FAST_ENTRY_TYPES = [
  "PAYMENT",
  "INITIAL-PAYMENT",
  "SURCHARGE",
  "DISCOUNT",
] as const satisfies readonly TransactionEntryCategory[];

export type InvoiceFastEntryType = (typeof INVOICE_FAST_ENTRY_TYPES)[number];

export function isInvoiceFastEntryType(
  type: TransactionEntryCategory | null | undefined,
): type is InvoiceFastEntryType {
  return Boolean(type && (INVOICE_FAST_ENTRY_TYPES as readonly string[]).includes(type));
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Closeout the journal posts into (from ensure-open-closeout). */
  statement: DailyIncomeStatement | null;
  entryType: InvoiceFastEntryType | null;
  /** Prefills PAYMENT / SURCHARGE / DISCOUNT when opened from a selected invoice. */
  initialInvoice?: Invoice | null;
};

/**
 * Guided invoice payment / new invoice / surcharge / discount steps in a popup.
 * Same wizard as Daily Income tabs, hosted like loan workflows for fast entry.
 */
export function InvoiceTransactionWorkflowDialog({
  open,
  onOpenChange,
  statement,
  entryType,
  initialInvoice = null,
}: Props) {
  const { t } = useTranslation();
  const { toErrorMessage } = useUserError();
  const { notifySuccess, notifyError } = useFeedback();
  const { hasPermission } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [sessionKey, setSessionKey] = useState(0);
  /** Prefill synchronously from the host so the first paint already has the selected invoice. */
  const invoiceSeed =
    open && entryType && entryType !== "INITIAL-PAYMENT" ? initialInvoice : null;

  useEffect(() => {
    if (!open || !entryType) {
      setFormError(null);
      return;
    }
    setSessionKey((key) => key + 1);
    setFormError(null);
    // Host controls open/type/invoice; remount the wizard for each open session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entryType, initialInvoice?.invoiceId]);

  const branchCode = statement?.branch?.code;
  const branchId = statement?.branch?.id;
  const lookupsEnabled = open && Boolean(statement);

  const employeesQuery = useEmployeePicker(200, {
    active: true,
    branchCode,
    enabled: lookupsEnabled,
  });
  const employees = useMemo(
    () => (employeesQuery.data?.items ?? []).filter((employee) => employee.active),
    [employeesQuery.data?.items],
  );
  const dailyRoutesQuery = useDailyRoutePicker(200, {
    branchCode,
    branchId,
    enabled: lookupsEnabled,
  });
  const dailyRoutes = dailyRoutesQuery.data?.items ?? [];
  const invoicesQuery = useInvoices(
    { page: 1, limit: 200, sort: "number:desc" },
    { enabled: lookupsEnabled },
  );
  const seededInvoiceId = invoiceSeed?.invoiceId ?? null;
  const targetInvoiceQuery = useInvoice(seededInvoiceId, Boolean(lookupsEnabled && seededInvoiceId));
  const targetInvoice = targetInvoiceQuery.data ?? invoiceSeed;
  const entryInvoices = useMemo(() => {
    const invoices = invoicesQuery.data?.items ?? [];
    if (!targetInvoice || invoices.some((invoice) => invoice.invoiceId === targetInvoice.invoiceId)) {
      return invoices;
    }
    return [targetInvoice, ...invoices];
  }, [invoicesQuery.data?.items, targetInvoice]);
  const accountsQuery = useChartAccounts(
    { ...DEFAULT_CHART_ACCOUNT_LIST_PARAMS },
    lookupsEnabled,
  );
  const bankAccountsQuery = useChartAccounts(
    { ...DEFAULT_CHART_ACCOUNT_LIST_PARAMS, type: "BANK" },
    lookupsEnabled,
  );
  const paymentMethodsQuery = useAccountingPaymentMethods(lookupsEnabled);
  const entryLookups = [
    employeesQuery,
    dailyRoutesQuery,
    invoicesQuery,
    accountsQuery,
    bankAccountsQuery,
    paymentMethodsQuery,
    targetInvoiceQuery,
  ];
  const lookupLoading = entryLookups.some((query) => query.isLoading);
  const failedLookups = entryLookups.filter((query) => query.isError);
  const lookupError = failedLookups.length ? toErrorMessage(failedLookups[0].error) : null;
  const retryLookups = () => {
    for (const query of failedLookups) void query.refetch();
  };

  const createJournal = useCreateDailyIncomeJournal();
  const isSubmitting = createJournal.isPending;

  function closeWorkflow() {
    if (isSubmitting) return;
    setFormError(null);
    onOpenChange(false);
  }

  async function saveJournal(
    values: DailyIncomeJournalValues,
    options?: JournalWriteOptions,
  ): Promise<void> {
    if (!statement) {
      return Promise.reject(new Error(t("accounting.dailyIncome.errors.noCloseoutLoaded")));
    }
    setFormError(null);
    try {
      const journal = await createJournal.mutateAsync({ statement, values, options });
      if (values.clearPaymentOnSave && journal?.clearanceStatus !== "CLEARED") {
        notifyError(t("accounting.dailyIncome.toasts.paymentSavedClearanceUnconfirmed"));
      } else if (
        values.clearPaymentOnSave &&
        journal?.reconciliationStatus === "OUTSTANDING"
      ) {
        notifyError(t("accounting.dailyIncome.toasts.paymentClearedReconciliationPending"));
      } else {
        notifySuccess(
          journalCreatedToastMessage(
            {
              ...values,
              invoiceNumber: journal?.invoice?.number || values.invoiceNumber,
            },
            t,
          ),
        );
      }
      // Invoices directory: one payment / surcharge / discount, then dismiss.
      onOpenChange(false);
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

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeWorkflow();
      }}
    >
      <DialogContent
        className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 max-md:[&>button.absolute]:hidden sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-lg"
        onOpenAutoFocus={(event) => {
          // Wizard owns step focus. Default dialog focus would open the invoice SearchableSelect.
          event.preventDefault();
        }}
      >
        {open && entryType && statement ? (
          <AddTransactionWizard
            key={`${entryType}:${sessionKey}`}
            open={open}
            mode="add"
            appearance="phone"
            initialEntryType={entryType}
            initialInvoice={
              entryType === "INITIAL-PAYMENT" ? undefined : targetInvoice ?? undefined
            }
            // Invoices table/sheet: payment, surcharge, and discount close after one save.
            closeOnSave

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
            onCancel={closeWorkflow}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
