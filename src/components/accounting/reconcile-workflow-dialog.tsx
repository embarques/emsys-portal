"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { X } from "lucide-react";

import {
  GuidedEntryFooter,
  GuidedStepHeading,
} from "@/components/accounting/guided-entry-chrome";
import { TransactionWizardStepper } from "@/components/accounting/transaction-wizard-stepper";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  buildTransactionAssigneeOptions,
  resolveDailyRouteSupervisor,
} from "@/lib/accounting/daily-income/assignee";
import {
  buildReconcileFilterRows,
  chartAccountSearchName,
  postingAccountNamesForType,
  RECONCILE_DATE_MODES,
  RECONCILE_MODE_OPTIONS,
  RECONCILE_PAYMENT_METHODS,
  type ReconcileDateMode,
  type ReconcilePaymentMethod,
  type ReconcileWorkflowMode,
} from "@/lib/accounting/daily-income/reconcile-workflow";
import {
  CHART_ACCOUNT_TYPES,
  type ChartAccount,
  type ChartAccountType,
} from "@/lib/accounting/chart-accounts/types";
import { useEmployeePicker } from "@/lib/employees/hooks/use-employees";
import { useTranslation } from "@/lib/i18n";
import { buildActiveRouteAssignmentOptions } from "@/lib/pickup-delivery-routes/display";
import { useDailyRoutePicker } from "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes";
import type { TableFilterRowState } from "@/lib/table/filter-builder";
import { cn } from "@/lib/utils";

type WorkflowStep = "select" | "criteria";

type Props = {
  open: boolean;
  chartAccounts: readonly ChartAccount[];
  onOpenChange: (open: boolean) => void;
  onApply: (rows: TableFilterRowState[]) => void;
};

/**
 * Guided reconcile filter: pick a narrowing mode, then enter criteria — same dialog shell
 * and stepper pattern as add-transaction / loan workflows.
 */
export function ReconcileWorkflowDialog({
  open,
  chartAccounts,
  onOpenChange,
  onApply,
}: Props) {
  const { t } = useTranslation();
  const formId = useId();
  const pickerId = useId();
  const [pickerKey, setPickerKey] = useState(0);
  const [step, setStep] = useState<WorkflowStep>("select");
  const [mode, setMode] = useState<ReconcileWorkflowMode | null>(null);
  const [employeeId, setEmployeeId] = useState("");
  const [routeId, setRouteId] = useState("");
  const [dateMode, setDateMode] = useState<ReconcileDateMode>("specific");
  const [date, setDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [accountId, setAccountId] = useState("");
  const [accountType, setAccountType] = useState("");
  const [error, setError] = useState<string | null>(null);

  const employeesQuery = useEmployeePicker(200, { enabled: open && mode === "supervisor" });
  const routesQuery = useDailyRoutePicker(200, { enabled: open && mode === "dailyRoute" });

  const employees = useMemo(
    () => (employeesQuery.data?.items ?? []).filter((employee) => employee.active),
    [employeesQuery.data?.items],
  );
  const dailyRoutes = routesQuery.data?.items ?? [];

  useEffect(() => {
    if (!open) return;
    setStep("select");
    setMode(null);
    setPickerKey((key) => key + 1);
    resetCriteria();
  }, [open]);

  function resetCriteria() {
    setEmployeeId("");
    setRouteId("");
    setDateMode("specific");
    setDate("");
    setStartDate("");
    setEndDate("");
    setPaymentMethod("");
    setAccountId("");
    setAccountType("");
    setError(null);
  }

  const employeeOptions = useMemo(() => buildTransactionAssigneeOptions(employees), [employees]);
  const routeOptions = useMemo(
    () =>
      buildActiveRouteAssignmentOptions(dailyRoutes, t).map((option) => ({
        value: option.value,
        label: option.label,
        keywords: (option as { keywords?: string[] }).keywords,
      })),
    [dailyRoutes, t],
  );
  const paymentMethodOptions = useMemo(
    () =>
      RECONCILE_PAYMENT_METHODS.map((value) => ({
        value,
        label: t(`accounting.journalReconciliation.workflow.paymentMethods.${value}`),
      })),
    [t],
  );
  const accountOptions = useMemo(
    () =>
      [...chartAccounts]
        .filter((account) => !account.nonPosting)
        .sort((left, right) =>
          (left.displayName || left.name).localeCompare(right.displayName || right.name),
        )
        .map((account) => ({
          value: String(account.id),
          label: account.displayName || account.name,
          keywords: [account.displayName, account.name, account.type].filter(Boolean) as string[],
        })),
    [chartAccounts],
  );
  const accountTypeOptions = useMemo(
    () =>
      CHART_ACCOUNT_TYPES.map((option) => ({
        value: option.value,
        label: t(`accounting.chartOfAccounts.types.${option.value}`),
      })),
    [t],
  );
  const dateModeOptions = useMemo(
    () =>
      RECONCILE_DATE_MODES.map((value) => ({
        value,
        label: t(`accounting.journalReconciliation.workflow.dateModes.${value}`),
      })),
    [t],
  );

  const modeLabel = mode
    ? t(`accounting.journalReconciliation.workflow.modes.${mode}.label`)
    : t("accounting.journalReconciliation.workflow.steps.selectMode");
  const stepperLabels = [
    modeLabel,
    t("accounting.journalReconciliation.workflow.steps.criteria"),
  ];
  const stepNumber = step === "select" ? 1 : 2;

  // Keep the dialog chrome copy stable so the shell does not reflow between steps.
  const title = t("accounting.journalReconciliation.workflow.typeSelector.title");
  const description = t("accounting.journalReconciliation.workflow.typeSelector.description");

  function closeWorkflow() {
    onOpenChange(false);
  }

  function selectMode(next: ReconcileWorkflowMode) {
    setMode(next);
    resetCriteria();
    setStep("criteria");
  }

  function backToSelect() {
    setStep("select");
    setMode(null);
    resetCriteria();
  }

  function submitCriteria() {
    setError(null);
    if (!mode) return;

    if (mode === "supervisor") {
      const id = Number(employeeId);
      if (!Number.isFinite(id) || id <= 0) {
        setError(t("accounting.journalReconciliation.workflow.validation.supervisorRequired"));
        return;
      }
      onApply(buildReconcileFilterRows({ mode: "supervisor", employeeId: id }));
      closeWorkflow();
      return;
    }

    if (mode === "dailyRoute") {
      const route = dailyRoutes.find((item) => item.id === routeId);
      if (!route) {
        setError(t("accounting.journalReconciliation.workflow.validation.dailyRouteRequired"));
        return;
      }
      const supervisor = resolveDailyRouteSupervisor(route);
      if (!supervisor) {
        setError(t("accounting.journalReconciliation.workflow.validation.dailyRouteSupervisor"));
        return;
      }
      onApply(buildReconcileFilterRows({ mode: "dailyRoute", supervisorId: supervisor.id }));
      closeWorkflow();
      return;
    }

    if (mode === "paymentMethod") {
      if (!RECONCILE_PAYMENT_METHODS.includes(paymentMethod as ReconcilePaymentMethod)) {
        setError(t("accounting.journalReconciliation.workflow.validation.paymentMethodRequired"));
        return;
      }
      onApply(
        buildReconcileFilterRows({
          mode: "paymentMethod",
          paymentMethod: paymentMethod as ReconcilePaymentMethod,
        }),
      );
      closeWorkflow();
      return;
    }

    if (mode === "accountName") {
      const account = chartAccounts.find((item) => String(item.id) === accountId);
      const name = account ? chartAccountSearchName(account) : "";
      if (!name) {
        setError(t("accounting.journalReconciliation.workflow.validation.accountNameRequired"));
        return;
      }
      onApply(buildReconcileFilterRows({ mode: "accountName", accountName: name }));
      closeWorkflow();
      return;
    }

    if (mode === "accountType") {
      if (!accountType) {
        setError(t("accounting.journalReconciliation.workflow.validation.accountTypeRequired"));
        return;
      }
      const names = postingAccountNamesForType(chartAccounts, accountType as ChartAccountType);
      if (names.length === 0) {
        setError(t("accounting.journalReconciliation.workflow.validation.accountTypeEmpty"));
        return;
      }
      onApply(buildReconcileFilterRows({ mode: "accountType", accountNames: names }));
      closeWorkflow();
      return;
    }

    if (mode === "date") {
      if (dateMode === "range") {
        if (!startDate || !endDate) {
          setError(t("accounting.journalReconciliation.workflow.validation.dateRangeRequired"));
          return;
        }
        if (startDate > endDate) {
          setError(t("accounting.journalReconciliation.workflow.validation.dateRangeOrder"));
          return;
        }
        onApply(
          buildReconcileFilterRows({
            mode: "date",
            dateMode: "range",
            startDate,
            endDate,
          }),
        );
        closeWorkflow();
        return;
      }
      if (!date) {
        setError(t("accounting.journalReconciliation.workflow.validation.dateRequired"));
        return;
      }
      onApply(buildReconcileFilterRows({ mode: "date", dateMode, date }));
      closeWorkflow();
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeWorkflow();
      }}
    >
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 max-md:[&>button.absolute]:hidden sm:h-[min(90vh,52rem)] sm:max-h-[90vh] sm:w-full sm:max-w-5xl sm:rounded-lg">
        <DialogHeader className="relative shrink-0 border-b border-border px-5 py-4 pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute right-4 top-4 md:hidden"
            aria-label={t("common.actions.close")}
            onClick={closeWorkflow}
          >
            <X className="size-4" />
          </Button>
        </DialogHeader>

        <div className="shrink-0 border-b bg-card px-5 py-4">
          <TransactionWizardStepper
            step={stepNumber}
            labels={stepperLabels}
            disabled={false}
            onSelectStep={(next) => {
              if (next === 1) {
                backToSelect();
                return;
              }
              if (mode) setStep("criteria");
            }}
          />
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto bg-muted/35 p-4 sm:overflow-hidden sm:p-6 lg:p-8">
            {step === "select" ? (
              <div className="space-y-5">
                <GuidedStepHeading
                  title={t("accounting.journalReconciliation.workflow.steps.selectMode")}
                  hint={t("accounting.journalReconciliation.workflow.typeSelector.description")}
                  focusKey={pickerKey}
                />
                <ul key={pickerKey} className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                  {RECONCILE_MODE_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const labelId = `${pickerId}-${option.id}-label`;
                    const hintId = `${pickerId}-${option.id}-hint`;
                    return (
                      <li key={option.id}>
                        <button
                          type="button"
                          aria-labelledby={labelId}
                          aria-describedby={hintId}
                          onClick={() => selectMode(option.id)}
                          className="flex h-full w-full cursor-pointer flex-col items-start gap-3 rounded-xl border border-border bg-card p-4 text-left shadow-sm outline-none transition-[color,background-color,border-color,box-shadow,transform] focus-visible:ring-2 focus-visible:ring-ring enabled:hover:border-foreground/20 enabled:hover:bg-accent/40 enabled:hover:shadow-md enabled:active:scale-[0.98] enabled:active:shadow-sm"
                        >
                          <span
                            className={cn(
                              "flex size-10 shrink-0 items-center justify-center rounded-lg dark:bg-muted",
                              option.iconBackgroundClassName,
                            )}
                          >
                            <Icon className={cn("size-5", option.iconClassName)} aria-hidden="true" />
                          </span>
                          <span className="space-y-1">
                            <span id={labelId} className="block text-sm font-semibold">
                              {t(`accounting.journalReconciliation.workflow.modes.${option.id}.label`)}
                            </span>
                            <span id={hintId} className="block text-xs leading-relaxed text-muted-foreground">
                              {t(
                                `accounting.journalReconciliation.workflow.modes.${option.id}.description`,
                              )}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : mode ? (
              <form
                id={formId}
                className="space-y-5"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitCriteria();
                }}
              >
                <GuidedStepHeading
                  title={t(`accounting.journalReconciliation.workflow.criteria.${mode}.title`)}
                  hint={t(
                    `accounting.journalReconciliation.workflow.criteria.${mode}.description`,
                  )}
                  focusKey={mode}
                  onBack={backToSelect}
                />

                <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
                  {mode === "supervisor" ? (
                    <div className="space-y-2">
                      <Label htmlFor="reconcile-supervisor">
                        {t("accounting.journalReconciliation.workflow.fields.supervisor")}
                      </Label>
                      <SearchableSelect
                        id="reconcile-supervisor"
                        options={employeeOptions}
                        value={employeeId}
                        onValueChange={setEmployeeId}
                        loading={employeesQuery.isFetching}
                        placeholder={t(
                          "accounting.journalReconciliation.workflow.placeholders.supervisor",
                        )}
                        searchPlaceholder={t(
                          "accounting.journalReconciliation.workflow.placeholders.searchSupervisor",
                        )}
                        emptyMessage={t("common.ui.noResults")}
                      />
                    </div>
                  ) : null}

                  {mode === "dailyRoute" ? (
                    <div className="space-y-2">
                      <Label htmlFor="reconcile-daily-route">
                        {t("accounting.journalReconciliation.workflow.fields.dailyRoute")}
                      </Label>
                      <SearchableSelect
                        id="reconcile-daily-route"
                        options={routeOptions}
                        value={routeId}
                        onValueChange={setRouteId}
                        loading={routesQuery.isFetching}
                        placeholder={t(
                          "accounting.journalReconciliation.workflow.placeholders.dailyRoute",
                        )}
                        searchPlaceholder={t(
                          "accounting.dailyIncome.form.placeholders.selectRoute",
                        )}
                        emptyMessage={t("common.ui.noResults")}
                      />
                    </div>
                  ) : null}

                  {mode === "date" ? (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="reconcile-date-mode">
                          {t("accounting.journalReconciliation.workflow.fields.dateMode")}
                        </Label>
                        <SearchableSelect
                          id="reconcile-date-mode"
                          options={dateModeOptions}
                          value={dateMode}
                          onValueChange={(value) => setDateMode(value as ReconcileDateMode)}
                          placeholder={t(
                            "accounting.journalReconciliation.workflow.placeholders.dateMode",
                          )}
                          searchPlaceholder={t("common.ui.selectPlaceholder")}
                          emptyMessage={t("common.ui.noResults")}
                        />
                      </div>
                      {dateMode === "range" ? (
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="space-y-2">
                            <Label htmlFor="reconcile-start-date">
                              {t("accounting.journalReconciliation.workflow.fields.startDate")}
                            </Label>
                            <DateInput
                              id="reconcile-start-date"
                              value={startDate}
                              onChange={(event) => setStartDate(event.target.value)}
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="reconcile-end-date">
                              {t("accounting.journalReconciliation.workflow.fields.endDate")}
                            </Label>
                            <DateInput
                              id="reconcile-end-date"
                              value={endDate}
                              onChange={(event) => setEndDate(event.target.value)}
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <Label htmlFor="reconcile-date">
                            {t("accounting.journalReconciliation.workflow.fields.date")}
                          </Label>
                          <DateInput
                            id="reconcile-date"
                            value={date}
                            onChange={(event) => setDate(event.target.value)}
                          />
                        </div>
                      )}
                    </div>
                  ) : null}

                  {mode === "paymentMethod" ? (
                    <div className="space-y-2">
                      <Label htmlFor="reconcile-payment-method">
                        {t("accounting.journalReconciliation.workflow.fields.paymentMethod")}
                      </Label>
                      <SearchableSelect
                        id="reconcile-payment-method"
                        options={paymentMethodOptions}
                        value={paymentMethod}
                        onValueChange={setPaymentMethod}
                        placeholder={t(
                          "accounting.journalReconciliation.workflow.placeholders.paymentMethod",
                        )}
                        searchPlaceholder={t("common.ui.selectPlaceholder")}
                        emptyMessage={t("common.ui.noResults")}
                      />
                    </div>
                  ) : null}

                  {mode === "accountName" ? (
                    <div className="space-y-2">
                      <Label htmlFor="reconcile-account-name">
                        {t("accounting.journalReconciliation.workflow.fields.accountName")}
                      </Label>
                      <SearchableSelect
                        id="reconcile-account-name"
                        options={accountOptions}
                        value={accountId}
                        onValueChange={setAccountId}
                        placeholder={t(
                          "accounting.journalReconciliation.workflow.placeholders.accountName",
                        )}
                        searchPlaceholder={t("common.ui.selectPlaceholder")}
                        emptyMessage={t("common.ui.noResults")}
                      />
                    </div>
                  ) : null}

                  {mode === "accountType" ? (
                    <div className="space-y-2">
                      <Label htmlFor="reconcile-account-type">
                        {t("accounting.journalReconciliation.workflow.fields.accountType")}
                      </Label>
                      <SearchableSelect
                        id="reconcile-account-type"
                        options={accountTypeOptions}
                        value={accountType}
                        onValueChange={setAccountType}
                        placeholder={t(
                          "accounting.journalReconciliation.workflow.placeholders.accountType",
                        )}
                        searchPlaceholder={t("common.ui.selectPlaceholder")}
                        emptyMessage={t("common.ui.noResults")}
                      />
                    </div>
                  ) : null}
                </div>
              </form>
            ) : null}
          </div>
        </div>

        <GuidedEntryFooter
          busy={false}
          onPrevious={step === "criteria" ? backToSelect : undefined}
          onCancel={closeWorkflow}
          submitLabel={step === "criteria" ? t("common.actions.apply") : undefined}
          final={step === "criteria"}
          formId={step === "criteria" ? formId : undefined}
          error={step === "criteria" ? error : null}
        />
      </DialogContent>
    </Dialog>
  );
}
