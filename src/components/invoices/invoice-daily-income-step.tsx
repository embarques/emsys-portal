"use client";

import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";

import { TransactionCloseoutSetup } from "@/components/accounting/transaction-closeout-setup";
import { InvoicePaymentTransactionForm } from "@/components/invoices/invoice-payment-transaction-form";
import type { InvoicePaymentDraft } from "@/lib/invoices/invoice-daily-income-context";
import { Button } from "@/components/ui/button";
import { SwitchField } from "@/components/ui/switch-field";
import { useIsMobileViewport } from "@/hooks/use-is-mobile-viewport";
import {
  useDailyIncomeInvoiceRegistration,
  useCloseoutCalendar,
  useCurrentIncomeStatement,
} from "@/lib/accounting/daily-income/hooks";
import type { TransactionBranch } from "@/lib/accounting/daily-income/start-transaction";
import { useEnsureOpenCloseout } from "@/lib/accounting/daily-income/use-start-transaction";
import type {
  DailyIncomeJournal,
  DailyIncomeStatement,
} from "@/lib/accounting/daily-income/types";
import { normalizeApiError } from "@/lib/api/axios";
import { useBranch } from "@/lib/branches/hooks/use-branches";
import { type InvoiceDailyIncomeContext } from "@/lib/invoices/invoice-daily-income-context";
import { formatInvoiceMoney } from "@/lib/invoices/display";
import type { InvoiceFormValues } from "@/lib/invoices/types";
import { useTranslation } from "@/lib/i18n";
import { useCurrentUser } from "@/lib/users/hooks/use-users";
import { cn } from "@/lib/utils";

type Props = {
  paymentDraftRef: MutableRefObject<InvoicePaymentDraft | null>;
  values: InvoiceFormValues;
  onContextChange: (context: InvoiceDailyIncomeContext) => void;
  /** Payment posted or skipped ($0): continue to the next wizard step with this context. */
  onContinue?: (context: InvoiceDailyIncomeContext) => void;
  /** Set while the inline payment form is shown; the wizard Next button calls it. */
  paymentSubmitRef: MutableRefObject<(() => Promise<void>) | null>;
};

export function InvoiceDailyIncomeStep({
  paymentDraftRef,
  values,
  onContextChange,
  onContinue,
  paymentSubmitRef,
}: Props) {
  const { t } = useTranslation();
  const isMobileLayout = useIsMobileViewport();

  const [localRegistration, setLocalRegistration] = useState<DailyIncomeJournal | null>(null);
  const [localStatement, setLocalStatement] = useState<DailyIncomeStatement | null>(null);
  const [skipPayment, setSkipPayment] = useState(true);
  const [, setEnsureUiTick] = useState(0);
  const currentUserQuery = useCurrentUser();
  const branchId = currentUserQuery.data?.branch.id ?? 0;
  const branchQuery = useBranch(branchId > 0 ? branchId : null);
  const closeoutCalendar = useCloseoutCalendar(branchId);
  const currentDate = closeoutCalendar.data?.today ?? "";
  const registrationQuery = useDailyIncomeInvoiceRegistration(values.invoiceNumber);
  const registration = registrationQuery.data ?? localRegistration;
  const statementQuery = useCurrentIncomeStatement(branchId);
  const statement = localStatement ?? statementQuery.data ?? null;

  const branch = useMemo<TransactionBranch | undefined>(() => {
    // Wait for branch detail so RD/DR/DO currency setup can run before create.
    if (branchId <= 0 || !branchQuery.data?.code) return undefined;
    return {
      id: branchId,
      code: branchQuery.data.code,
      name:
        branchQuery.data.name ||
        currentUserQuery.data?.branch.name ||
        branchQuery.data.code,
    };
  }, [branchId, branchQuery.data, currentUserQuery.data?.branch.name]);

  const readyScopeRef = useRef("");
  const branchScope = `${branchId}:${branch?.code ?? ""}:${currentDate}`;
  readyScopeRef.current = branchScope;

  const ensure = useEnsureOpenCloseout(branch, (created) => {
    // Ensure hook already drops cross-branch completions; still ignore wrong branch ids.
    if (created.status !== "OPEN") return;
    if (created.branch?.id != null && branchId > 0 && created.branch.id !== branchId) return;
    setLocalStatement(created);
  });
  const { canStart, canCreate, isPending, setupOpen, error: ensureError, start, cancel } = ensure;
  const attemptedScope = useRef("");

  useEffect(() => {
    setLocalRegistration((current) =>
      current?.invoice?.number === values.invoiceNumber ? current : null,
    );
  }, [values.invoiceNumber]);

  useEffect(() => {
    // Invalidate in-flight UI state when the ensure target changes.
    attemptedScope.current = "";
    setLocalStatement(null);
  }, [branchScope]);

  const statementOpen = statement?.status === "OPEN";
  const associatedStatementId = statementOpen && statement ? statement.id : null;
  const statementSettled =
    !statementQuery.isLoading && !statementQuery.isFetching && !branchQuery.isLoading;

  // Auto-open only when missing/closed — never create when already OPEN.
  // Keep the checking state before the first attempt and while pending/RD setup;
  // after cancel or error, fall through to Refresh instead of spinning forever.
  const ensuring = Boolean(
    branchId &&
      currentDate &&
      !registration &&
      !statementOpen &&
      canStart &&
      !ensureError &&
      (isPending || setupOpen || !statementSettled || attemptedScope.current !== branchScope),
  );

  useEffect(() => {
    if (attemptedScope.current && attemptedScope.current !== branchScope) {
      attemptedScope.current = "";
    }
    // Wait until current closeout query settles so we never race a create against
    // an in-flight fetch that would have returned OPEN.
    if (registration || !branch || !currentDate || !statementSettled) return;
    if (statementOpen || statementQuery.data?.status === "OPEN") return;
    if (isPending || setupOpen || !canStart || ensureError) return;
    if (attemptedScope.current === branchScope) return;
    attemptedScope.current = branchScope;
    void start();
  }, [
    registration,
    branch,
    branchScope,
    currentDate,
    statementSettled,
    statementOpen,
    statementQuery.data?.status,
    canStart,
    isPending,
    setupOpen,
    ensureError,
    start,
  ]);

  useEffect(() => {
    // New invoices often have no number yet (auto-generate), so the registration
    // query stays disabled and never reaches isSuccess. Still sync skip + open
    // Cuadre id so Next validation matches what the step UI already shows.
    const hasInvoiceNumber = Boolean(values.invoiceNumber.trim());
    if (hasInvoiceNumber && !registrationQuery.isSuccess && !localRegistration) return;

    if (registration) {
      onContextChange({
        registration,
        incomeStatementId: registration.incomeStatementId || associatedStatementId,
        paymentSkipped: registration.amount === 0,
      });
      return;
    }

    onContextChange({
      registration: null,
      incomeStatementId: associatedStatementId,
      paymentSkipped: true,
    });
  }, [
    associatedStatementId,
    localRegistration,
    onContextChange,
    registration,
    registrationQuery.isSuccess,
    values.invoiceNumber,
  ]);

  const applyRegistration = useCallback(
    async (journal: DailyIncomeJournal) => {
      setLocalRegistration(journal);
      onContextChange({
        registration: journal,
        incomeStatementId: journal.incomeStatementId || associatedStatementId,
        paymentSkipped: journal.amount === 0,
      });
      if (values.invoiceNumber.trim()) {
        await registrationQuery.refetch();
      }
    },
    [associatedStatementId, onContextChange, registrationQuery, values.invoiceNumber],
  );

  const isLoading =
    currentUserQuery.isLoading ||
    branchQuery.isLoading ||
    registrationQuery.isLoading ||
    (!registration && statementQuery.isLoading) ||
    ensuring;
  const queryError =
    currentUserQuery.error ??
    registrationQuery.error ??
    (!registration ? statementQuery.error : null);

  async function handlePaymentPosted(journal: DailyIncomeJournal) {
    await applyRegistration(journal);
    onContinue?.({
      registration: journal,
      incomeStatementId: journal.incomeStatementId || associatedStatementId,
      paymentSkipped: journal.amount === 0,
    });
  }

  function skipPaymentAndContinue() {
    const context: InvoiceDailyIncomeContext = {
      registration: null,
      incomeStatementId: associatedStatementId,
      paymentSkipped: true,
    };
    onContextChange(context);
    onContinue?.(context);
  }

  async function refreshStatus() {
    const refreshScope = branchScope;
    attemptedScope.current = "";
    setEnsureUiTick((tick) => tick + 1);
    const [, statementResult] = await Promise.all([
      registrationQuery.refetch(),
      statementQuery.refetch(),
    ]);
    // Ignore refresh results if the user switched branch/date mid-flight.
    if (readyScopeRef.current !== refreshScope) return;
    if (statementResult.data?.status === "OPEN") {
      setLocalStatement(statementResult.data);
      return;
    }
    if (!canStart) return;
    attemptedScope.current = "";
    setEnsureUiTick((tick) => tick + 1);
    void start();
  }

  const paymentForm = statement && statementOpen ? (
    <div className="space-y-3" data-invoice-wizard-focus="daily-income">
      <SwitchField
        id="invoice-skip-payment"
        label={t("invoices.wizard.dailyIncome.skipPayment")}
        description={t(
          skipPayment
            ? "invoices.wizard.dailyIncome.skipPaymentHint"
            : "invoices.wizard.dailyIncome.unpaidContinueHint",
        )}
        checked={skipPayment}
        onCheckedChange={setSkipPayment}
      />
      <InvoicePaymentTransactionForm
        draftRef={paymentDraftRef}
        statement={statement}
        invoice={values}
        onRegistered={handlePaymentPosted}
        onSkip={skipPaymentAndContinue}
        submitRef={paymentSubmitRef}
        skipPayment={skipPayment}
      />
    </div>
  ) : null;

  const setupDialog = setupOpen ? (
    <TransactionCloseoutSetup
      pending={isPending}
      error={ensureError}
      onSubmit={(setup) => void start(setup)}
      onCancel={() => {
        cancel();
        // Force a re-render so `ensuring` drops after cancel (attempted scope is a ref).
        setEnsureUiTick((tick) => tick + 1);
      }}
    />
  ) : null;

  const ensureFailure = !registration && !statementOpen && !ensuring && !setupOpen ? (
    <div
      className={cn(
        "rounded-xl border border-amber-300 bg-amber-50/70 p-4 dark:border-amber-900 dark:bg-amber-950/30",
        !isMobileLayout && "rounded-lg",
      )}
    >
      <div className="space-y-2">
        <p className="font-semibold text-amber-950 dark:text-amber-100">
          {t("invoices.wizard.dailyIncome.noOpenTitle")}
        </p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {ensureError ||
            (!canCreate
              ? t("accounting.dailyIncome.start.noCreatePermission")
              : !canStart
                ? t("accounting.dailyIncome.start.noPermission")
                : t("invoices.wizard.dailyIncome.closedStatementOptional"))}
        </p>
      </div>
      <div className="mt-4 flex gap-2">
        <Button
          type="button"
          variant="outline"
          className={isMobileLayout ? "h-11 rounded-xl" : undefined}
          onClick={() => void refreshStatus()}
          disabled={statementQuery.isFetching || registrationQuery.isFetching || isPending}
          data-invoice-wizard-focus="daily-income"
          aria-label={t("invoices.wizard.dailyIncome.refresh")}
        >
          <RefreshCw
            className={cn(
              "size-4",
              (statementQuery.isFetching || registrationQuery.isFetching || isPending) && "animate-spin",
            )}
          />
          {t("invoices.wizard.dailyIncome.refresh")}
        </Button>
      </div>
    </div>
  ) : null;

  if (isLoading) {
    return (
      <div className={cn("space-y-5", !isMobileLayout && "p-4 sm:p-6")}>
        <div className="flex min-h-52 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {t("invoices.wizard.dailyIncome.checking")}
        </div>
        {setupDialog}
      </div>
    );
  }

  if (isMobileLayout) {
    if (queryError) {
      return (
        <div className="space-y-5">
          <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
              <div className="space-y-1">
                <p className="font-semibold text-destructive">
                  {t("invoices.wizard.dailyIncome.unableToCheck")}
                </p>
                <p className="text-sm text-muted-foreground">
                  {normalizeApiError(queryError).message}
                </p>
              </div>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-xl"
            onClick={() => void refreshStatus()}
            aria-label={t("invoices.wizard.dailyIncome.refresh")}
          >
            <RefreshCw className="size-4" />
            {t("invoices.wizard.dailyIncome.refresh")}
          </Button>
          {setupDialog}
        </div>
      );
    }

    if (registration) {
      return (
        <div className="space-y-5">
          <div className="rounded-xl border bg-card p-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-foreground">
                  {t("invoices.wizard.dailyIncome.entryFound")}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {t("invoices.wizard.dailyIncome.incomeStatement", {
                    id: registration.incomeStatementId,
                  })}
                  {" · "}
                  {registration.date || t("invoices.wizard.dailyIncome.previouslyRegistered")}
                  {" · "}
                  {t("invoices.wizard.dailyIncome.paymentRecorded", {
                    amount: formatInvoiceMoney(registration.amount),
                  })}
                  {registration.paymentMethod?.name ? ` · ${registration.paymentMethod.name}` : ""}
                </p>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => registrationQuery.refetch()}>
                <RefreshCw className="size-4" />
              </Button>
            </div>
          </div>
          {setupDialog}
        </div>
      );
    }

    return (
      <div className="space-y-5">
        {statementOpen ? paymentForm : ensureFailure}
        {setupDialog}
      </div>
    );
  }

  return (
    <div className="space-y-5 p-4 sm:p-6">
      {queryError ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div className="space-y-1">
              <p className="font-semibold text-destructive">
                {t("invoices.wizard.dailyIncome.unableToCheck")}
              </p>
              <p className="text-sm text-muted-foreground">
                {normalizeApiError(queryError).message}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {!queryError && registration ? (
        <>
          <div className="rounded-lg border border-emerald-300 bg-emerald-50/70 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-emerald-900 dark:text-emerald-100">
                  {t("invoices.wizard.dailyIncome.entryFound")}
                </p>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                  <span>
                    {t("invoices.wizard.dailyIncome.incomeStatement", {
                      id: registration.incomeStatementId,
                    })}
                  </span>
                  <span>
                    {registration.date || t("invoices.wizard.dailyIncome.previouslyRegistered")}
                  </span>
                  {registration.invoice?.cost != null && Number.isFinite(registration.invoice.cost) ? (
                    <span>
                      {t("invoices.wizard.dailyIncome.invoiceCostRegistered", {
                        amount: formatInvoiceMoney(registration.invoice.cost),
                      })}
                    </span>
                  ) : null}
                  <span>
                    {t("invoices.wizard.dailyIncome.paymentRecorded", {
                      amount: formatInvoiceMoney(registration.amount),
                    })}
                  </span>
                  {registration.paymentMethod?.name ? (
                    <span>{registration.paymentMethod.name}</span>
                  ) : null}
                  {registration.refNumber ? (
                    <span>
                      {t("invoices.wizard.dailyIncome.reference", { ref: registration.refNumber })}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="grid flex-1 gap-5 sm:grid-cols-3">
                {registration.invoice?.cost != null && Number.isFinite(registration.invoice.cost) ? (
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {t("invoices.wizard.summary.registeredCost")}
                    </p>
                    <p className="mt-1 text-xl font-semibold">
                      {formatInvoiceMoney(registration.invoice.cost)}
                    </p>
                  </div>
                ) : null}
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {t("invoices.wizard.dailyIncome.amount")}
                  </p>
                  <p className="mt-1 text-xl font-semibold">
                    {formatInvoiceMoney(registration.amount)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {t("invoices.wizard.dailyIncome.paymentMethod")}
                  </p>
                  <p className="mt-1 text-sm font-medium">
                    {registration.paymentMethod?.name ||
                      t("invoices.wizard.dailyIncome.noPaymentMethod")}
                  </p>
                </div>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => registrationQuery.refetch()}>
                <RefreshCw className="size-4" />
                {t("invoices.wizard.dailyIncome.refresh")}
              </Button>
            </div>
          </div>
        </>
      ) : null}

      {!queryError && !registration ? (
        <div className="space-y-4">
          {statementOpen && statement ? paymentForm : ensureFailure}
        </div>
      ) : null}

      {setupDialog}
    </div>
  );
}
