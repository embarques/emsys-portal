"use client";
import {JournalTransactionsTable} from "@/components/accounting/journal-transactions-table";


import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronUp, Lock, Plus, Printer } from "lucide-react";

import { TransactionCloseoutSetup } from "@/components/accounting/transaction-closeout-setup";
import { useStartTransaction } from "@/lib/accounting/daily-income/use-start-transaction";
import { AddTransactionWizard } from "@/components/accounting/add-transaction-wizard";
import { SelectTransactionTypeDialog } from "@/components/accounting/select-transaction-type-dialog";
import { DailyIncomePrintDialog, type DailyIncomePrintSelection } from "@/components/accounting/daily-income-print-dialog";
import { DailyIncomeTransactionViewSheet } from "@/components/accounting/daily-income-transaction-view-sheet";
import {
  transactionEntryTabGroup,
  transactionEntryTabLabel,
  type TransactionEntryCategory,
} from "@/lib/accounting/daily-income/transaction-type-config";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { PageHeader } from "@/components/app-shell/page-header";
import { StatCards, type StatCardItem } from "@/components/app-shell/stat-cards-carousel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CloseoutDateNavigation } from "@/components/accounting/closeout-date-navigation";
import { CloseoutRolloverDialog } from "@/components/accounting/closeout-rollover-dialog";
import {
  clampCloseoutViewDate,
  isViewingCurrentCloseoutDate,
  resolveCloseoutViewDate,
} from "@/lib/accounting/daily-income/closeout-view-date";
import { useCurrentUser } from "@/lib/users/hooks/use-users";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  useChartAccounts,
  useAccountingPaymentMethods,
  useCreateDailyIncomeJournal,
  useDailyIncomeJournal,
  useIncomeStatement,
  useCurrentIncomeStatement,
  useIncomeStatementSummaryTotals,
  useCloseoutCalendar,

} from "@/lib/accounting/daily-income/hooks";
import { journalToFormValues, areDailyIncomeJournalValuesEquivalent, journalCreatedToastMessage, transactionTypeLabel } from "@/lib/accounting/daily-income/journal-form";
import { JournalCorrectionDialog } from "./journal-correction-dialog";
import { useJournalEdit } from "@/lib/accounting/daily-income/use-journal-edit";
import { journalEditOperation } from "@/lib/accounting/daily-income/journal-editability";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { buildIncomeReportRequest, openIncomeReportUrl } from "@/lib/accounting/daily-income/print-income-report";
import { fetchIncomeStatement } from "@/lib/accounting/daily-income/api";
import type { DailyIncomeJournal, DailyIncomeJournalValues, DailyIncomeStatement } from "@/lib/accounting/daily-income/types";
import {
  dailyIncomeCurrencyDescription,
  formatDailyIncomeMoney,
  getDailyIncomeCurrencyIcon,
} from "@/lib/accounting/daily-income/display";
import { formatAccountingDate } from "@/lib/accounting/display";
import { isDuplicatePaymentWarning, type JournalWriteOptions } from "@/lib/accounting/daily-income/duplicate-payment";
import { normalizeDailyIncomeJournalError } from "@/lib/accounting/daily-income/journal-api-error";
import { canOpenEmployeesDirectory } from "@/components/accounting/open-employees-recovery-action";
import { normalizeApiError } from "@/lib/api/axios";
import { formatFormMutationError } from "@/lib/errors";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { useBranchPicker } from "@/lib/branches/hooks/use-branches";
import { useCanSelectAnyBranch } from "@/lib/branches/hooks/use-can-select-any-branch";
import {
  resolveUserBranchCode,
  sameBranchCode,
} from "@/lib/branches/user-branch";
import { useEmployeePicker } from "@/lib/employees/hooks/use-employees";
import { useInvoice, useInvoices } from "@/lib/invoices/hooks/use-invoices";
import { useDailyRoutePicker } from "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes";
import { useTranslation } from "@/lib/i18n";
import { useGenerateReport, useGenerateIncomeReport } from "@/lib/reports/hooks/use-reports";
import { timezoneDisplayName } from "@/lib/timezones";
import { cn } from "@/lib/utils";

import { buildPaymentReceiptRequest, } from "@/lib/accounting/daily-income/print-payment-receipt";

function isTotalCashSummaryLabel(label: string) {
  const normalized = label.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return normalized.includes("total") && (normalized.includes("efectivo") || normalized.includes("cash"));
}

function isDepositSummaryLabel(label: string) {
  const normalized = label.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return normalized.includes("deposit");
}

function isExpenseSummaryLabel(label: string) {
  const normalized = label.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return normalized.includes("gasto") || normalized.includes("expense");
}

function isDiscountSummaryLabel(label: string) {
  const normalized = label.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return normalized.includes("descuento") || normalized.includes("discount");
}

/** Keep deposits separate and put the primary daily-income totals first. */
function ensureDepositStatAndOrder(
  stats: StatCardItem[],
  options: { label: string; zeroValue: string },
): StatCardItem[] {
  const template = stats[0];
  let depositValue: string | undefined;
  let depositDescription = template?.description;
  let depositIcon = template?.icon;

  const hasDepositCard = stats.some((stat) => isDepositSummaryLabel(stat.label));

  const cleanedStats = stats.map((stat) => {
    if (isDepositSummaryLabel(stat.label)) {
      depositValue = stat.value;
      depositDescription = stat.description;
      depositIcon = stat.icon;
      return null;
    }

    if (!stat.details?.length) return stat;

    const remainingDetails = stat.details.filter((detail) => {
      if (!isDepositSummaryLabel(detail.label)) return true;
      depositValue = detail.value;
      depositDescription = stat.description;
      depositIcon = stat.icon;
      return false;
    });

    return {
      ...stat,
      details: remainingDetails.length > 0 ? remainingDetails : undefined,
    };
  }).filter((stat): stat is StatCardItem => stat != null);

  if (!hasDepositCard && depositValue == null && !template) {
    return stats;
  }

  const depositStat: StatCardItem = {
    label: options.label,
    value: depositValue ?? options.zeroValue,
    description: depositDescription,
    icon: depositIcon,
  };

  const isZelle = (label: string) => label.toLowerCase().includes("zelle");
  const zelleSource = stats.find((stat) => isZelle(stat.label)) ?? stats.flatMap((stat) =>
    (stat.details ?? []).filter((detail) => isZelle(detail.label)).map((detail) => ({ ...detail, description: stat.description, icon: stat.icon })),
  )[0];
  const zelleStat: StatCardItem = {
    label: "Zelle",
    value: zelleSource?.value ?? options.zeroValue,
    description: zelleSource?.description ?? template?.description,
    icon: zelleSource?.icon ?? template?.icon,
  };
  const remainingStats = cleanedStats.filter((stat) => !isZelle(stat.label)).map((stat) => {
    const details = stat.details?.filter((detail) => !isZelle(detail.label));
    return { ...stat, details: details?.length ? details : undefined };
  });

  const priority = (stat: StatCardItem) => {
    const label = stat.label.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
    if (isTotalCashSummaryLabel(stat.label)) return 0;
    if (label === "total ingresos" || label === "total income") return 1;
    if (isExpenseSummaryLabel(stat.label)) return 2;
    if (label === "otros ingresos" || label === "other income" || label === "other incomes") return 3;
    if (isDepositSummaryLabel(stat.label)) return 4;
    if (isZelle(stat.label)) return 5;
    return 6;
  };
  return [...remainingStats, depositStat, zelleStat].sort((left, right) => priority(left) - priority(right));
}

function promoteExpenseAndDiscountDetails(stats: StatCardItem[]) {
  const hasExpenseCard = stats.some((stat) => isExpenseSummaryLabel(stat.label));
  const hasDiscountCard = stats.some((stat) => isDiscountSummaryLabel(stat.label));
  const promoted: StatCardItem[] = [];

  const cleanedStats = stats.map((stat) => {
    if (!stat.details?.length) return stat;

    const remainingDetails = stat.details.filter((detail) => {
      const shouldPromoteExpense = !hasExpenseCard && isExpenseSummaryLabel(detail.label);
      const shouldPromoteDiscount = !hasDiscountCard && isDiscountSummaryLabel(detail.label);

      if (shouldPromoteExpense || shouldPromoteDiscount) {
        promoted.push({
          label: detail.label,
          value: detail.value,
          description: stat.description,
          icon: stat.icon,
        });
        return false;
      }

      return true;
    });

    return { ...stat, details: remainingDetails.length > 0 ? remainingDetails : undefined };
  });

  return [...cleanedStats, ...promoted];
}

function DailyIncomeMobileSummary({
  stats,
  loading,
  error,
}: {
  stats: StatCardItem[];
  loading: boolean;
  error?: string | null;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  if (error) {
    return <p className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>;
  }

  if (loading) {
    return <p className="rounded-2xl border bg-card px-4 py-5 text-sm text-muted-foreground">{t("accounting.dailyIncome.summary.loadingTotals")}</p>;
  }

  if (stats.length === 0) return null;

  const primary = stats[0];
  const secondary = stats.slice(1);

  return (
    <section className="overflow-hidden rounded-3xl border bg-card text-foreground shadow-sm">
      <button
        type="button"
        className="flex w-full items-start justify-between gap-4 px-5 py-5 text-left"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium text-muted-foreground">{primary.label}</span>
          <span className="mt-2 block text-4xl font-bold tracking-normal">{primary.value}</span>
          {primary.description ? <span className="mt-1 block text-xs text-muted-foreground">{primary.description}</span> : null}
        </span>
        <ChevronUp className={cn("mt-1 size-5 shrink-0 transition-transform", !expanded && "rotate-180")} />
      </button>
      {expanded && secondary.length > 0 ? (
        <div className="border-t px-5 py-2">
          {secondary.map((item) => (
            <div key={item.label} className="flex items-center justify-between gap-4 border-b py-3 last:border-b-0">
              <span className="min-w-0 text-base text-muted-foreground">{item.label}</span>
              <span className="shrink-0 text-lg font-semibold tabular-nums">{item.value}</span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function DailyIncomeWorkspace() {
  const currentUser = useCurrentUser();
  const { hasPermission } = useAuth();
  const { canSelectAnyBranch, permissionsReady } = useCanSelectAnyBranch();
  const { t, locale } = useTranslation();
  const feedback = useFeedback();
  const { openFormTab, isDesktopTabs } = useWorkspaceTabs();
  const [branchCode, setBranchCode] = useState("");
  const [requestedBranchId, setRequestedBranchId] = useState<number | null>(null);
  const [selectedDate, setDate] = useState("");
  const [statementDialog, setStatementDialog] = useState(false);
  const [printDialog, setPrintDialog] = useState(false);
  const [transactionDialog, setTransactionDialog] = useState(false);
  const [typeDialogOpen, setTypeDialogOpen] = useState(false);
  const [pendingAddStatement, setPendingAddStatement] = useState<DailyIncomeStatement | null>(null);
  const [pendingEntryType, setPendingEntryType] = useState<TransactionEntryCategory | null>(null);
  const [editingJournal, setEditingJournal] = useState<DailyIncomeJournal | null>(null);
  const [viewJournal, setViewJournal] = useState<DailyIncomeJournal | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [openCreateOnLoad, setOpenCreateOnLoad] = useState(false);
  const [requestedEntryType, setRequestedEntryType] = useState<TransactionEntryCategory | null>(null);
  const [transactionTargetInvoiceId, setTransactionTargetInvoiceId] = useState<string | null>(null);

  const branchesQuery = useBranchPicker(200);
  const branches = useMemo(() => branchesQuery.data?.items ?? [], [branchesQuery.data?.items]);
  const userBranchCode = resolveUserBranchCode(currentUser.data?.branch, branches);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedDate = params.get("date")?.slice(0, 10);
    const branchId = Number(params.get("branchId"));
    if (requestedDate) setDate(requestedDate);
    if (Number.isInteger(branchId) && branchId > 0) setRequestedBranchId(branchId);
    if (params.get("create") === "1") setOpenCreateOnLoad(true);
    const entryType = params.get("transactionEntryType");
    if (entryType === "PAYMENT" || entryType === "DISCOUNT" || entryType === "SURCHARGE") {
      setRequestedEntryType(entryType);
      setTransactionTargetInvoiceId(params.get("invoiceId"));
    }
  }, []);
  useEffect(() => {
    if (!permissionsReady) return;

    if (!canSelectAnyBranch) {
      if (userBranchCode && branchCode !== userBranchCode) setBranchCode(userBranchCode);
      return;
    }

    if (branchCode || (!requestedBranchId && currentUser.isLoading)) return;
    const requestedBranch = branches.find((branch) => branch.id === requestedBranchId);
    const nextBranchCode = requestedBranch?.code ?? userBranchCode ?? branches[0]?.code;
    if (nextBranchCode) setBranchCode(nextBranchCode);
  }, [
    branchCode,
    branches,
    canSelectAnyBranch,
    permissionsReady,
    requestedBranchId,
    userBranchCode,
    currentUser.isLoading,
  ]);
  const selectedBranch = branches.find((branch) => sameBranchCode(branch.code, branchCode));
  const branchOptions = useMemo(() => {
    if (!canSelectAnyBranch) {
      const match =
        branches.find((branch) => sameBranchCode(branch.code, userBranchCode)) ??
        (userBranchCode
          ? {
              id: currentUser.data?.branch?.id ?? 0,
              code: userBranchCode,
              name: currentUser.data?.branch?.name ?? userBranchCode,
            }
          : null);
      return match
        ? [
            {
              value: match.code,
              label: `${match.code} — ${match.name}`,
              keywords: [match.code, match.name ?? ""],
            },
          ]
        : [];
    }

    return branches.map((branch) => ({
      value: branch.code,
      label: `${branch.code} — ${branch.name}`,
      keywords: [branch.code, branch.name],
    }));
  }, [branches, canSelectAnyBranch, currentUser.data?.branch?.id, currentUser.data?.branch?.name, userBranchCode]);

  function handleBranchChange(next: string) {
    if (!canSelectAnyBranch) return;
    setBranchCode(next);
  }
  const calendar = useCloseoutCalendar(selectedBranch?.id ?? 0);
  const serverToday = calendar.data?.today ?? "";
  // Writable period for Add / Edit — may still be a prior open closeout until rollover.
  const currentStatementQuery = useCurrentIncomeStatement(selectedBranch?.id ?? 0);
  const transactionStatement = currentStatementQuery.data ?? null;
  // Browse the server business date on entry (Active / Closed / none). Do not land on a
  // stale open closeout from a previous day just because `/current` still returns it.
  const date = resolveCloseoutViewDate(selectedDate, serverToday);
  const statementQuery = useIncomeStatement(selectedBranch?.id ?? 0, date);
  const statement = statementQuery.data ?? null;
  const statementTimezone = statement?.timezone ?? calendar.data?.serverTimezone;
  const awaitingServerToday = !selectedDate && !serverToday && (calendar.isLoading || calendar.isFetching);
  useEffect(() => {
    if (!serverToday || !selectedDate) return;
    const clamped = clampCloseoutViewDate(selectedDate, serverToday);
    if (clamped !== selectedDate) setDate(clamped === serverToday ? "" : clamped);
  }, [selectedDate, serverToday]);
  useEffect(() => {
    if (!openCreateOnLoad) return;
    if (statementQuery.isLoading) return;
    if (!branchCode) return;
    if (!statement) setStatementDialog(true);
    setOpenCreateOnLoad(false);
  }, [branchCode, openCreateOnLoad, statement, statementQuery.isLoading]);
  const summaryTotalsQuery = useIncomeStatementSummaryTotals(statement?.id ?? 0);

  const employeesQuery = useEmployeePicker(200, {
    active: true,
    branchCode: branchCode.trim() || undefined,
  });
  const employees = useMemo(
    () => (employeesQuery.data?.items ?? []).filter((employee) => employee.active),
    [employeesQuery.data?.items],
  );
  const dailyRoutesQuery = useDailyRoutePicker(200, {
    branchCode: branchCode.trim() || undefined,
  });
  const dailyRoutes = dailyRoutesQuery.data?.items ?? [];
  // Payment entry can search any invoice (paid or unpaid); the form blocks paid-off invoices.
  const invoicesQuery = useInvoices({
    page: 1,
    limit: 200,
    sort: "number:desc",
  });
  const targetInvoiceQuery = useInvoice(
    transactionTargetInvoiceId,
    Boolean(transactionTargetInvoiceId),
  );
  const targetInvoice = targetInvoiceQuery.data ?? null;
  const entryInvoices = useMemo(() => {
    const invoices = invoicesQuery.data?.items ?? [];
    if (!targetInvoice || invoices.some((invoice) => invoice.invoiceId === targetInvoice.invoiceId)) {
      return invoices;
    }
    return [targetInvoice, ...invoices];
  }, [invoicesQuery.data?.items, targetInvoice]);
  const accountsQuery = useChartAccounts({ page: 1, limit: 500 }, transactionDialog);
  const bankAccountsQuery = useChartAccounts({ page: 1, limit: 500, type: "BANK" }, transactionDialog);
  const paymentMethodsQuery = useAccountingPaymentMethods(transactionDialog);
  const entryLookups = [employeesQuery, dailyRoutesQuery, invoicesQuery, accountsQuery, bankAccountsQuery, paymentMethodsQuery, targetInvoiceQuery];
  const lookupLoading = entryLookups.some((query) => query.isLoading);
  const failedLookups = entryLookups.filter((query) => query.isError);
  const lookupError = failedLookups.length ? normalizeApiError(failedLookups[0].error).message : null;
  const retryLookups = () => { for (const query of failedLookups) void query.refetch(); };

  const editingJournalQuery = useDailyIncomeJournal(
    transactionDialog && editingJournal ? editingJournal.id : null,
  );
  const journalForForm = editingJournalQuery.data ?? editingJournal;
  const editInitialValues = useMemo(
    () => (journalForForm ? journalToFormValues(journalForForm) : undefined),
    [journalForForm],
  );

  const createJournal = useCreateDailyIncomeJournal();
  const editWorkflow = useJournalEdit();
  const generateIncomeReportMutation = useGenerateIncomeReport();
  const generateReceiptMutation = useGenerateReport();
  const startTransaction = useStartTransaction(selectedBranch, openAddTransactionForm);
  const displayCurrency = statement?.currency || "USD";
  const canUpdateJournals = hasPermission(PERMISSIONS.journalsUpdate.name, PERMISSIONS.journalsUpdate.resourceType);
  const canEditJournal = (journal: DailyIncomeJournal) =>
    journalEditOperation(journal, transactionStatement) === "correct" || (canUpdateJournals && journalEditOperation(journal, transactionStatement) === "edit");

  useEffect(() => {
    if (!requestedEntryType || !transactionStatement || targetInvoiceQuery.isLoading) return;
    setPendingEntryType(requestedEntryType);
    setEditingJournal(null);
    setFormError(null);
    setTransactionDialog(true);
    setRequestedEntryType(null);
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }, [
    requestedEntryType,
    targetInvoice,
    targetInvoiceQuery.isLoading,
    transactionStatement,
    transactionTargetInvoiceId,
  ]);

  const stats = useMemo((): StatCardItem[] => {
    const summary = summaryTotalsQuery.data;
    if (!summary) return [];

    const icon = getDailyIncomeCurrencyIcon(summary.currency);
    const description = dailyIncomeCurrencyDescription(summary.currency, summary.rate, t);
    const formatAmount = (value: number) => formatDailyIncomeMoney(value, summary.currency);

    const nextStats = promoteExpenseAndDiscountDetails(summary.totals.map((total) => ({
      label: total.header,
      value: summaryTotalsQuery.isFetching && !summaryTotalsQuery.isLoading ? "…" : formatAmount(total.value),
      description,
      icon,
      details: total.details?.map((detail) => ({
        label: detail.header,
        value: formatAmount(detail.value),
      })),
    })));

    const ordered = ensureDepositStatAndOrder(nextStats, {
      label: t("accounting.dailyIncome.summary.totalDeposited"),
      zeroValue: formatAmount(0),
    });
    if (summary.bankSettlement) {
      for (const [key, cents] of [
        ["bankPending", summary.bankSettlement.pendingCents],
        ["bankCleared", summary.bankSettlement.clearedCents],
      ] as const) {
        ordered.push({ label: t(`accounting.dailyIncome.summary.${key}`),
          value: summaryTotalsQuery.isFetching && !summaryTotalsQuery.isLoading ? "…" : formatAmount(cents / 100),
          description: t("accounting.dailyIncome.summary.bankSettlementHint"), icon });
      }
    }
    return ordered;
  }, [summaryTotalsQuery.data, summaryTotalsQuery.isFetching, summaryTotalsQuery.isLoading, t]);


  function saveJournal(values: DailyIncomeJournalValues, options?: JournalWriteOptions): Promise<void> {
    const saveStatement = transactionStatement;
    if (!saveStatement) return Promise.reject(new Error(t("accounting.dailyIncome.errors.noCloseoutLoaded")));
    setFormError(null);
    if (
      journalForForm &&
      areDailyIncomeJournalValuesEquivalent(values, journalToFormValues(journalForForm))
    ) {
      feedback.notifySuccess(t("common.form.noChanges"));
      setTransactionDialog(false);
      setEditingJournal(null);
      return Promise.resolve();
    }
    return (editingJournal
      ? editWorkflow.save({ journal: journalForForm ?? editingJournal, statement: saveStatement, values, options, canUpdate: canUpdateJournals })
      : createJournal.mutateAsync({ statement: saveStatement, values, options })
    )
      .then(async (journal) => {
        if (editingJournal) {
          if (!journal) return;
          feedback.notifySuccess(t("accounting.dailyIncome.toasts.transactionUpdated"));
          setTransactionDialog(false);
          setEditingJournal(null);
          return;
        }

        if (journal?.incomeStatementId && journal.incomeStatementId !== saveStatement.id) {
          const [current] = await Promise.all([calendar.refetch(), currentStatementQuery.refetch()]);
          if (current.data?.current?.id === journal.incomeStatementId) setDate("");
        }
        if (values.clearPaymentOnSave && journal?.clearanceStatus !== "CLEARED") {
          feedback.notifyError(t("accounting.dailyIncome.toasts.paymentSavedClearanceUnconfirmed"));
        } else if (values.clearPaymentOnSave && journal?.reconciliationStatus === "OUTSTANDING") {
          feedback.notifyError(t("accounting.dailyIncome.toasts.paymentClearedReconciliationPending"));
        } else {
          feedback.notifySuccess(journalCreatedToastMessage({ ...values, invoiceNumber: journal?.invoice?.number || values.invoiceNumber }, t));
        }
      })
      .catch((error) => {
        if (isDuplicatePaymentWarning(error) && !options?.allowDuplicatePayment) throw error;
        setFormError(
          formatFormMutationError(error, t, {
            formatConflict: (err) =>
              normalizeDailyIncomeJournalError(err, {
                canManageEmployees: canOpenEmployeesDirectory(hasPermission),
              }),
          }),
        );
        return Promise.reject(error);
      });
  }
  async function handlePrintReport(selection: DailyIncomePrintSelection) {
    const printDate = selection.date.slice(0, 10);
    if (!printDate) {
      feedback.notifyError(t("accounting.dailyIncome.errors.noCloseoutLoaded"));
      return;
    }

    const branchId = selectedBranch?.id ?? 0;
    if (!branchId) {
      feedback.notifyError(t("accounting.dailyIncome.errors.noCloseoutLoaded"));
      return;
    }

    try {
      const printStatement =
        statement && statement.date.slice(0, 10) === printDate
          ? statement
          : await fetchIncomeStatement(branchId, printDate);

      if (!printStatement) {
        feedback.notifyError(t("accounting.dailyIncome.errors.closeoutNotFound"));
        return;
      }

      const report = await generateIncomeReportMutation.mutateAsync(
        buildIncomeReportRequest(printStatement.id, {
          employeeId: selection.employeeId,
        }),
      );
      openIncomeReportUrl(report.url);
      setPrintDialog(false);
      feedback.notifySuccess(t("accounting.dailyIncome.toasts.reportReady"));
    } catch (error) {
      feedback.notifyError(normalizeApiError(error).message);
    }
  }

  async function printReceipt(journal: DailyIncomeJournal) {
    if (generateReceiptMutation.isPending) return;
    try {
      const receipt = await generateReceiptMutation.mutateAsync(buildPaymentReceiptRequest(journal));
      openIncomeReportUrl(receipt.url);
      feedback.notifySuccess(t("accounting.dailyIncome.toasts.reportReady"));
    } catch (error) {
      feedback.notifyError(normalizeApiError(error).message);
    }
  }

  function openAddTransactionForm(nextStatement: DailyIncomeStatement) {
    setDate("");
    setPendingAddStatement(nextStatement);
    setPendingEntryType(null);
    setTypeDialogOpen(true);
  }

  function openAddTransactionForType(type: TransactionEntryCategory) {
    const nextStatement = pendingAddStatement ?? transactionStatement;
    if (!nextStatement) return;
    setPendingAddStatement(null);
    const label = transactionEntryTabLabel(type, t);
    if (isDesktopTabs) {
      openFormTab({
        feature: "daily-income-transactions",
        baseHref: "/accounting/daily-income",
        mode: "add",
        entityId: String(nextStatement.id),
        transactionEntryType: type,
        transactionTabGroup: transactionEntryTabGroup(type),
        label,
      });
      return;
    }
    setPendingEntryType(type);
    setEditingJournal(null);
    setFormError(null);
    setTransactionDialog(true);
  }

  function openEditTransactionForm(row: DailyIncomeJournal) {
    setViewJournal(null);
    if (isDesktopTabs) {
      openFormTab({
        feature: "daily-income-transactions",
        baseHref: "/accounting/daily-income",
        mode: "edit",
        entityId: row.id,
        label: t("accounting.dailyIncome.tabs.editType", { type: transactionTypeLabel(row.transactionType, t) }),
      });
      return;
    }
    setEditingJournal(row);
    setFormError(null);
    setTransactionDialog(true);
  }

  const viewingToday = isViewingCurrentCloseoutDate(selectedDate, serverToday);
  const selectViewDate = (next: string) => {
    if (!next || (serverToday && next === serverToday)) {
      setDate("");
      return;
    }
    setDate(clampCloseoutViewDate(next, serverToday));
  };
  const addTransactionButton = (className?: string) => (
    <Button
      className={className}
      onClick={() => void startTransaction.start()}
      disabled={!startTransaction.canStart || startTransaction.isPending}
      title={t("accounting.dailyIncome.actions.addTransactionTodayHint")}
    >
      <Plus className="size-4" />{t("accounting.dailyIncome.actions.addTransaction")}
    </Button>
  );

  const canCreateCloseout =
    !calendar.data?.current &&
    hasPermission("canCreateIncomeStatement", "income_statement") &&
    selectedBranch?.id === currentUser.data?.branch?.id;
  const emptyCloseoutDescription = t(
    canCreateCloseout
      ? viewingToday
        ? "accounting.dailyIncome.emptyCloseout.descriptionCanCreate"
        : "accounting.dailyIncome.emptyCloseout.descriptionOtherDate"
      : "accounting.dailyIncome.emptyCloseout.descriptionUnavailable",
  );
  const lockedCloseoutBanner = !viewingToday ? (
    <div
      role="status"
      className="mb-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
    >
      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{t("accounting.dailyIncome.lockedCloseout.title")}</p>
        <p className="text-amber-900/80 dark:text-amber-100/80">{t("accounting.dailyIncome.lockedCloseout.description")}</p>
      </div>
    </div>
  ) : null;

  return <div className="overflow-x-hidden">
    {startTransaction.error && !startTransaction.setupOpen && <p role="alert" className="mb-4 text-sm text-destructive">{startTransaction.error}</p>}
    {startTransaction.setupOpen && <TransactionCloseoutSetup pending={startTransaction.isPending} error={startTransaction.error} onSubmit={(values) => void startTransaction.start(values)} onCancel={startTransaction.cancel} />}
    {lockedCloseoutBanner}
    <div className="space-y-5 md:hidden">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-4xl font-bold tracking-normal">{t("accounting.dailyIncome.title")}</h1>
            <div className="mt-2 flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
              <CalendarDays className="size-4 shrink-0" />
              <span className="truncate">{formatAccountingDate(date)}</span>
              {selectedBranch ? <span className="truncate">- {selectedBranch.code}</span> : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <Badge
              className={cn(
                "mt-1 rounded-full px-3 py-1 text-xs font-semibold",
                !viewingToday && statement
                  ? "border-transparent bg-amber-100 text-amber-800"
                  : statement?.status === "OPEN"
                    ? "border-transparent bg-emerald-100 text-emerald-700"
                    : statement
                      ? "border-transparent bg-slate-100 text-slate-700"
                      : "border-transparent bg-amber-100 text-amber-700",
              )}
            >
              {statement
                ? !viewingToday
                  ? t("accounting.dailyIncome.status.viewOnly")
                  : statement.status === "OPEN"
                    ? t("accounting.dailyIncome.status.open")
                    : t("accounting.dailyIncome.status.closed")
                : t("accounting.dailyIncome.filters.noCloseout")}
            </Badge>
            {statement ? (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-9 rounded-full bg-card"
                  onClick={() => setPrintDialog(true)}
                  disabled={generateIncomeReportMutation.isPending}
                  aria-label={t("accounting.dailyIncome.actions.printReport")}
                  title={t("accounting.dailyIncome.actions.printReport")}
                >
                  <Printer className="size-4" />
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="grid gap-3">
          <div className="space-y-2">
            <Label htmlFor="daily-branch-mobile">{t("accounting.dailyIncome.filters.branch")}</Label>
            <SearchableSelect
              id="daily-branch-mobile"
              className="min-h-12 rounded-xl border-border bg-card text-base"
              value={branchCode}
              onValueChange={handleBranchChange}
              options={branchOptions}
              disabled={!canSelectAnyBranch}
              placeholder={t("accounting.dailyIncome.filters.selectBranch")}
              searchPlaceholder={t("accounting.dailyIncome.filters.searchBranches")}
              mobileSheet
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="daily-date-mobile">{t("accounting.dailyIncome.filters.date")}</Label>
            <CloseoutDateNavigation id="daily-date-mobile" date={date} today={serverToday || date} onChange={selectViewDate} />
          </div>
        </div>
      </div>

      {statement ? (
        <DailyIncomeMobileSummary
          stats={stats}
          loading={summaryTotalsQuery.isLoading}
          error={summaryTotalsQuery.isError ? normalizeApiError(summaryTotalsQuery.error).message : null}
        />
      ) : null}

    </div>

    <div className="hidden md:block">
    <PageHeader title={t("accounting.dailyIncome.title")} description={t("accounting.dailyIncome.description")} actions={<>
      {statement ? (
        <Button
          variant="outline"
          onClick={() => setPrintDialog(true)}
          disabled={generateIncomeReportMutation.isPending}
        >
          <Printer className="h-4 w-4" />
          {t("accounting.dailyIncome.actions.printReport")}
        </Button>
      ) : null}
      {canCreateCloseout ? <Button onClick={() => setStatementDialog(true)} disabled={!serverToday}><Plus className="h-4 w-4" />{t("accounting.dailyIncome.actions.createCloseout")}</Button> : null}
      {addTransactionButton()}
    </>} />

    {statement ? (
      summaryTotalsQuery.isError ? (
        <p className="mb-6 text-sm text-destructive">{normalizeApiError(summaryTotalsQuery.error).message}</p>
      ) : summaryTotalsQuery.isLoading ? (
        <p className="mb-6 text-sm text-muted-foreground">{t("accounting.dailyIncome.summary.loadingTotals")}</p>
      ) : stats.length > 0 ? (
        <StatCards items={stats} className="mb-6" />
      ) : null
    ) : null}

    <Card className="mb-6 gap-0 py-0">
      <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-3 py-3">
        <div className="flex w-fit items-center gap-2">
          <Label htmlFor="daily-date" className="sr-only">{t("accounting.dailyIncome.filters.date")}</Label>
          <CloseoutDateNavigation id="daily-date" date={date} today={serverToday || date} onChange={selectViewDate} />
        </div>
        <div className="flex w-fit items-center gap-2">
          {statement ? (
            <div className="flex items-center gap-2 whitespace-nowrap">
              <Badge
                className={cn(
                  "gap-1.5 rounded-full font-medium",
                  !viewingToday
                    ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
                    : statement.status === "OPEN"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"
                      : "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300",
                )}
              >
                <span className={cn("size-1.5 rounded-full", !viewingToday ? "bg-amber-500" : statement.status === "OPEN" ? "bg-emerald-500" : "bg-slate-400")} aria-hidden />
                {t(
                  !viewingToday
                    ? "accounting.dailyIncome.status.viewOnly"
                    : statement.status === "OPEN"
                      ? "accounting.dailyIncome.status.open"
                      : "accounting.dailyIncome.status.closed",
                )}
              </Badge>
              <span className="text-sm text-muted-foreground" title={statementTimezone ? timezoneDisplayName(statementTimezone, locale, "long") || statementTimezone : undefined}>
                {[
                  t("accounting.dailyIncome.status.closeoutNumber", { id: String(statement.id).padStart(5, "0") }),
                  statement.date.slice(0, 10) !== date ? formatAccountingDate(statement.date) : null,
                  statementTimezone ? timezoneDisplayName(statementTimezone, locale) || statementTimezone : null,
                ].filter(Boolean).join(" · ")}
              </span>
            </div>
          ) : (
            <Badge className="rounded-full border-amber-200 bg-amber-50 font-medium text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
              {t("accounting.dailyIncome.filters.noCloseout")}
            </Badge>
          )}
        </div>
        <div className="ml-auto flex w-fit items-center gap-2">
          <Label htmlFor="daily-branch">{t("accounting.dailyIncome.filters.branch")}</Label>
          <SearchableSelect
            id="daily-branch"
            className="w-auto"
            truncateSelection={false}
            value={branchCode}
            onValueChange={handleBranchChange}
            options={branchOptions}
            disabled={!canSelectAnyBranch}
            placeholder={t("accounting.dailyIncome.filters.selectBranch")}
            searchPlaceholder={t("accounting.dailyIncome.filters.searchBranches")}
          />
        </div>
      </CardContent>
    </Card>

    </div>

    {!statement ? (
      <Card className="mt-6 gap-0 md:mt-0">
        <CardContent className="flex flex-col items-center justify-center px-6 py-14 text-center sm:py-16">
          {statementQuery.isLoading || awaitingServerToday ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t("accounting.dailyIncome.emptyCloseout.loading")}
            </p>
          ) : (
            <>
              <div
                className="mb-4 flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                aria-hidden
              >
                <CalendarDays className="size-6" />
              </div>
              <h2 className="text-lg font-semibold tracking-tight">
                {t("accounting.dailyIncome.emptyCloseout.title")}
              </h2>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">{emptyCloseoutDescription}</p>
              <div className="mt-6 flex w-full max-w-sm flex-col gap-2 sm:max-w-none sm:flex-row sm:flex-wrap sm:items-center sm:justify-center">
                {canCreateCloseout ? (
                  <Button
                    className="h-11 w-full sm:h-9 sm:w-auto"
                    onClick={() => setStatementDialog(true)}
                    disabled={!serverToday}
                  >
                    <Plus className="size-4" />
                    {t("accounting.dailyIncome.actions.createCloseout")}
                  </Button>
                ) : null}
                {startTransaction.canStart ? (
                  <Button
                    variant={canCreateCloseout ? "outline" : "default"}
                    className="h-11 w-full sm:h-9 sm:w-auto"
                    onClick={() => void startTransaction.start()}
                    disabled={startTransaction.isPending}
                  >
                    <Plus className="size-4" />
                    {t("accounting.dailyIncome.actions.addTransaction")}
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    ) : (
      <JournalTransactionsTable
        key={`${currentUser.data?.id}:${statement.id}`}
        incomeStatementId={statement.id}
        headerActions={addTransactionButton("md:hidden")}
        isPrintingReceipt={generateReceiptMutation.isPending}
        onView={setViewJournal}
        onEdit={openEditTransactionForm}
        canEditRow={canEditJournal}
        onPrintReceipt={(journal) => void printReceipt(journal)}
      />
    )}

    {statementDialog ? <CloseoutRolloverDialog open={statementDialog} onOpenChange={setStatementDialog} onReady={async created=>{setBranchCode(created.branch?.code??branchCode);selectViewDate(created.date.slice(0, 10));await calendar.refetch();}} /> : null}
    <DailyIncomePrintDialog
      open={printDialog}
      onOpenChange={setPrintDialog}
      date={date}
      employees={employees}
      isPending={generateIncomeReportMutation.isPending}
      onConfirm={handlePrintReport}
    />
    <JournalCorrectionDialog workflow={editWorkflow} />
    <SelectTransactionTypeDialog
      open={typeDialogOpen}
      onOpenChange={(open) => {
        setTypeDialogOpen(open);
        if (!open) setPendingAddStatement(null);
      }}
      onSelect={openAddTransactionForType}
    />
    <Dialog open={transactionDialog} onOpenChange={(open) => { if (editWorkflow.isPending) return; setTransactionDialog(open); if (!open) { setEditingJournal(null); setPendingEntryType(null); setTransactionTargetInvoiceId(null); setFormError(null); } }}><DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 max-md:[&>button.absolute]:hidden sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-lg">{editingJournal && editInitialValues ? <AddTransactionWizard open={transactionDialog} mode="edit" appearance="phone" initialValues={editInitialValues} paymentClearanceStatus={journalForForm?.clearanceStatus} employees={employees} dailyRoutes={dailyRoutes} statementDate={transactionStatement?.date ?? date} statementBranchId={transactionStatement?.branch?.id ?? selectedBranch?.id} statementBranchCode={transactionStatement?.branch?.code ?? branchCode} accounts={accountsQuery.data?.items ?? []} bankAccounts={bankAccountsQuery.data?.items ?? []} invoices={entryInvoices} paymentMethods={paymentMethodsQuery.data ?? []} lookupLoading={lookupLoading} lookupError={lookupError} onRetryLookups={retryLookups} isSubmitting={createJournal.isPending || editWorkflow.isPending} error={formError} onSubmit={saveJournal} onCancel={() => setTransactionDialog(false)} /> : <AddTransactionWizard open={transactionDialog} mode="add" appearance="phone" initialEntryType={pendingEntryType ?? undefined} initialInvoice={targetInvoice ?? undefined} employees={employees} dailyRoutes={dailyRoutes} statementDate={transactionStatement?.date ?? date} statementBranchId={transactionStatement?.branch?.id ?? selectedBranch?.id} statementBranchCode={transactionStatement?.branch?.code ?? branchCode} accounts={accountsQuery.data?.items ?? []} bankAccounts={bankAccountsQuery.data?.items ?? []} invoices={entryInvoices} paymentMethods={paymentMethodsQuery.data ?? []} lookupLoading={lookupLoading} lookupError={lookupError} onRetryLookups={retryLookups} isSubmitting={createJournal.isPending || editWorkflow.isPending} error={formError} onSubmit={saveJournal} onCancel={() => setTransactionDialog(false)} />}</DialogContent></Dialog>
    <DailyIncomeTransactionViewSheet
      journal={viewJournal}
      currency={displayCurrency}
      open={Boolean(viewJournal)}
      onOpenChange={(open) => {
        if (!open) setViewJournal(null);
      }}
      onEdit={openEditTransactionForm}
      onPrintReceipt={(journal) => void printReceipt(journal)}
      isPrintingReceipt={generateReceiptMutation.isPending}
      canEdit={viewJournal ? canEditJournal(viewJournal) : false}
    />
  </div>;
}
