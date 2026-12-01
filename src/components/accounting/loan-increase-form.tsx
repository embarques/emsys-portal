"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Banknote, Landmark, ReceiptText, User } from "lucide-react";
import { JournalSummaryLine } from "@/components/accounting/loan-journal-summary-line";
import { LoanEmployeeField } from "@/components/accounting/loan-employee-field";
import { LoanQuickLoanButtons } from "@/components/accounting/loan-quick-loan-buttons";
import { BalanceTile } from "@/components/accounting/record-loan-payment-dialog";
import { CurrentTransactionSummary } from "@/components/accounting/transaction-review";
import { FieldLabelRow } from "@/components/forms/field-label-row";
import { FormBody, FormFooter, FormSection } from "@/components/forms/form-shell";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getInlineSelectOptions, QUICK_SELECT_OPTIONS_LIMIT, SearchableSelect } from "@/components/ui/searchable-select";
import { useFormEnterNavigation } from "@/hooks/use-form-enter-navigation";
import { useEmployeeActiveLoans } from "@/lib/accounting/loans/hooks";
import { formatLoanDate, formatLoanMoney } from "@/lib/accounting/loans/display";
import { createLoanDecreaseSchema, createLoanIncreaseSchema } from "@/lib/accounting/loans/schemas";
import type { Loan, LoanIncreaseValues } from "@/lib/accounting/loans/types";
import type { ChartAccount } from "@/lib/accounting/chart-accounts/types";
import { formatFormMutationError } from "@/lib/errors";
import { useTranslation } from "@/lib/i18n";
import { useLoanEntrySteps } from "@/lib/accounting/loans/use-loan-entry-steps";
import { LoanEntryStepFooter, LoanEntryStepHeading, LoanEntryStepNavigation } from "@/components/accounting/loan-entry-step-navigation";
import type { GuidedTypeStep } from "@/components/accounting/guided-entry-chrome";
import { Button } from "@/components/ui/button";

type Props = {
  employees?: Array<{ id: number; name: string }>;
  /** Defaults the employee branch picker (statement / loan branch). */
  initialBranchCode?: string;
  assetAccounts: ChartAccount[];
  /** Prefills employee and loan when opened from a selected loan. */
  initialLoan?: Loan | null;
  /** Principal increase or non-cash forgiveness using the shared guided form. */
  mode?: "increase" | "decrease";
  pending: boolean;
  onSubmit: (values: LoanIncreaseValues) => Promise<void>;
  onCancel: () => void;
  summaryContainer?: HTMLElement | null;
  guided?: boolean;
  typeStep?: GuidedTypeStep;
};

const textareaClassName =
  "flex min-h-24 w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50";

function accountLabel(account?: { displayName?: string; name: string }) {
  return account ? account.displayName ?? account.name : "";
}

/** Adds an amount to an employee's existing active loan (debit loan account, credit source asset). */
export function LoanIncreaseForm({ employees = [], initialBranchCode, assetAccounts, initialLoan = null, mode = "increase", pending, onSubmit, onCancel, summaryContainer, guided = false, typeStep }: Props) {
  const { t } = useTranslation();
  const formNamespace = mode === "decrease" ? "decreaseForm" : "increaseForm";
  const text = (key: string, values?: Record<string, string | number>) => t(`accounting.loans.${formNamespace}.${key}`, values);
  const handleEnterNavigation = useFormEnterNavigation();
  const submitting = useRef(false);
  const openBalanceRef = useRef<number | undefined>(initialLoan ? Math.max(0, initialLoan.balance) : undefined);
  const form = useForm<LoanIncreaseValues>({
    resolver: async (values, context, options) => {
      const schema =
        mode === "decrease"
          ? createLoanDecreaseSchema(t, openBalanceRef.current)
          : createLoanIncreaseSchema(t);
      return zodResolver(schema)(values, context, options);
    },
    defaultValues: {
      employeeId: initialLoan?.employee.id ?? 0,
      employeeName: initialLoan?.employee.name,
      loanId: initialLoan?.id ?? "",
      sourceAccountId: 0,
      amount: 0,
      transactionDate: new Date().toISOString().slice(0, 10),
      referenceNumber: "",
      description: "",
    },
  });
  const { register, setValue, watch, formState: { errors } } = form;
  const busy = pending || form.formState.isSubmitting;
  const loanLocked = Boolean(initialLoan?.id);
  const flow = useLoanEntrySteps(form, loanLocked ? ["loanId"] : ["employeeId", "loanId"], guided);
  const stageClass = (stage: number) => guided && flow.step !== stage ? "hidden" : undefined;
  const values = watch();
  const amount = Number(values.amount) || 0;
  useEffect(() => {
    if (guided && loanLocked) flow.setStep(2);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lock only on open
  }, [guided, loanLocked]);
  const loansQuery = useEmployeeActiveLoans(values.employeeId);
  const loans = (loansQuery.data?.items ?? []).filter(loan => mode !== "decrease" || loan.balance > 0);
  const selectedLoan =
    loans.find((loan) => loan.id === values.loanId) ??
    (values.loanId && initialLoan?.id === values.loanId ? initialLoan : undefined);
  const openBalance = selectedLoan ? Math.max(0, selectedLoan.balance) : undefined;
  openBalanceRef.current = openBalance;
  const loanAccountName = accountLabel(selectedLoan?.loanAccount);
  const noActiveLoans = values.employeeId > 0 && loansQuery.isSuccess && loans.length === 0;

  const inlineOptionsLimit = guided ? QUICK_SELECT_OPTIONS_LIMIT : undefined;
  const loanOptions = loans.map((loan) => ({
    value: loan.id,
    label: loan.description || t("accounting.loans.fallbackDescription"),
    keywords: [loan.description, loan.referenceNumber],
  }));
  const loanPlaceholder = values.employeeId ? text("selectLoan") : text("selectEmployeeFirst");
  const loanInline = getInlineSelectOptions({ inlineOptionsLimit, options: loanOptions, value: values.loanId, placeholder: loanPlaceholder }) !== null;

  const sourceAccountOptions = assetAccounts.map((account) => ({ value: String(account.id), label: accountLabel(account), keywords: [account.name, account.displayName ?? ""] }));
  const sourceAccountInline = getInlineSelectOptions({ inlineOptionsLimit, options: sourceAccountOptions, value: values.sourceAccountId ? String(values.sourceAccountId) : "", placeholder: text("selectSourceAccount") }) !== null;

  const fieldError = (name: keyof LoanIncreaseValues) =>
    errors[name] ? <p role="alert" className="text-sm text-destructive">{errors[name]?.message}</p> : null;
  const requiredLabel = (id: string, label: string) => (
    <Label htmlFor={id}>{label}<span className="text-destructive"> *</span></Label>
  );

  const submit = form.handleSubmit(async (submitted) => {
    if (submitting.current || pending) return;
    submitting.current = true;
    form.clearErrors("root.server");
    try {
      await onSubmit(submitted);
    } catch (error) {
      form.setError("root.server", { message: formatFormMutationError(error, t) });
    } finally {
      submitting.current = false;
    }
  });

  const debitAccount = mode === "decrease" ? text("lossAccountName") : loanAccountName;
  const creditAccount = mode === "decrease" ? loanAccountName : values.sourceAccountName;
  const balanceAfter = selectedLoan
    ? mode === "decrease"
      ? Math.max(0, selectedLoan.balance - amount)
      : selectedLoan.balance + amount
    : 0;
  const principalAfter = selectedLoan
    ? mode === "decrease"
      ? Math.max(0, selectedLoan.principalAmount - amount)
      : selectedLoan.principalAmount + amount
    : 0;
  const journalSummary = (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">{text("journalDebit")}</p>
        <JournalSummaryLine account={debitAccount} amount={amount} />
      </div>
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">{text("journalCredit")}</p>
        <JournalSummaryLine account={creditAccount} amount={amount} />
      </div>
    </div>
  );

  return (
    <form className="flex min-h-0 flex-1 flex-col" noValidate onKeyDown={handleEnterNavigation} onSubmit={(event) => flow.advance(event, submit)}>
      {guided ? <LoanEntryStepNavigation kind={mode} step={flow.step} onStepChange={flow.setStep} busy={busy} typeStep={typeStep} /> : null}
      <FormBody workflow className={guided ? "lg:p-8" : undefined} isBusy={busy}>
        {guided ? <LoanEntryStepHeading kind={mode} step={flow.step} appearance={typeStep?.appearance} /> : null}
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <FormSection className={stageClass(1)} variant="card" icon={User} title={text("sections.loan")} description={loanLocked ? text("loanLockedHint") : text("loanHint")}>
            {loanLocked ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">{text("employee")}</p>
                  <p className="text-sm font-medium">{values.employeeName || initialLoan?.employee.name || t("common.empty.dash")}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">{text("loan")}</p>
                  <p className="text-sm font-medium">{selectedLoan?.description || initialLoan?.description || t("accounting.loans.fallbackDescription")}</p>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <LoanEmployeeField
                  id="loan-increase-employee"
                  label={text("employee")}
                  employees={employees}
                  initialBranchCode={initialBranchCode}
                  value={values.employeeId || undefined}
                  valueName={values.employeeName}
                  error={errors.employeeId?.message}
                  guided={guided}
                  placeholder={text("selectEmployee")}
                  searchPlaceholder={text("searchEmployees")}
                  onChange={(employee) => {
                    setValue("employeeId", employee?.id ?? 0, { shouldValidate: true });
                    setValue("employeeName", employee?.name ?? "");
                    setValue("loanId", "");
                  }}
                />
                <div className="space-y-2">
                  <FieldLabelRow
                    showClear={Boolean(values.loanId) && loanInline}
                    onClear={() => {
                      setValue("loanId", "", { shouldValidate: true });
                      window.requestAnimationFrame(() => document.getElementById("loan-increase-loan")?.focus());
                    }}
                  >
                    {requiredLabel("loan-increase-loan", text("loan"))}
                  </FieldLabelRow>
                  <SearchableSelect
                    inlineOptionsLimit={inlineOptionsLimit}
                    clearable={false}
                    id="loan-increase-loan"
                    aria-label={text("loan")}
                    aria-invalid={Boolean(errors.loanId)}
                    value={values.loanId}
                    onValueChange={(next) => {
                      const loan = loans.find((item) => item.id === next);
                      setValue("loanId", next, { shouldValidate: true });
                      if (loan) {
                        setValue("employeeId", loan.employee.id, { shouldValidate: true });
                        setValue("employeeName", loan.employee.name);
                      }
                    }}
                    options={loans.map((loan) => ({
                      value: loan.id,
                      label: loan.description || t("accounting.loans.fallbackDescription"),
                      description: text("loanOptionDescription", {
                        opened: formatLoanDate(loan.openedAt) || t("common.empty.dash"),
                        balance: formatLoanMoney(loan.balance),
                      }),
                      keywords: [loan.description, loan.referenceNumber],
                    }))}
                    placeholder={loanPlaceholder}
                    searchPlaceholder={text("searchLoans")}
                    emptyMessage={text("noActiveLoans")}
                    loading={values.employeeId > 0 && loansQuery.isPending}
                    disabled={!values.employeeId}
                    mobileSheet
                  />
                  {values.employeeId > 0 && loans.length > 0 ? (
                    <LoanQuickLoanButtons
                      loans={loans}
                      disabled={busy}
                      onSelect={(loan) => {
                        setValue("loanId", loan.id, { shouldValidate: true });
                        setValue("employeeId", loan.employee.id, { shouldValidate: true });
                        setValue("employeeName", loan.employee.name);
                      }}
                    />
                  ) : null}
                  {fieldError("loanId")}
                </div>
              </div>
            )}
          </FormSection>

          {selectedLoan && mode !== "decrease" ? (
            <FormSection className={guided && flow.step === 1 ? "hidden" : undefined} variant="card" icon={Landmark} title={text("sections.balance")}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <BalanceTile label={text("originalAmount")} value={selectedLoan.principalAmount} />
                <BalanceTile label={text("principalAfter")} value={principalAfter} />
                <BalanceTile label={text("currentBalance")} value={selectedLoan.balance} />
                <BalanceTile label={text("balanceAfter")} value={balanceAfter} emphasis />
              </div>
            </FormSection>
          ) : null}

          <FormSection className={stageClass(2)} variant="card" icon={ReceiptText} title={text("sections.amount")}>
            {mode === "decrease" ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  {requiredLabel("loan-increase-date", text("date"))}
                  <DateInput
                    id="loan-increase-date"
                    aria-invalid={Boolean(errors.transactionDate)}
                    className="h-10 min-h-10 rounded-lg border-2 border-foreground/60 shadow-none max-md:min-h-12 max-md:rounded-xl max-md:border max-md:border-input max-md:shadow-xs"
                    {...register("transactionDate")}
                  />
                  {fieldError("transactionDate")}
                </div>

                {selectedLoan ? (
                  <div
                    className="flex flex-col gap-3 rounded-xl border border-border bg-muted/35 p-3 sm:flex-row sm:items-stretch sm:gap-2"
                    role="group"
                    aria-label={text("principalEquationAria")}
                  >
                    <div className="min-w-0 flex-1 rounded-lg border border-orange-500/30 bg-orange-500/10 p-3 dark:border-orange-400/30 dark:bg-orange-400/10">
                      <p className="text-xs font-medium text-orange-800 dark:text-orange-300">
                        {text("originalAmount")}
                      </p>
                      <p className="mt-1 text-lg font-semibold tabular-nums text-orange-700 dark:text-orange-400 md:text-2xl">
                        {formatLoanMoney(selectedLoan.principalAmount)}
                      </p>
                    </div>
                    <div
                      aria-hidden="true"
                      className="flex shrink-0 items-center justify-center px-1 text-2xl font-semibold text-muted-foreground sm:self-center"
                    >
                      −
                    </div>
                    <div className="min-w-0 flex-[1.2] rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 dark:border-rose-400/30 dark:bg-rose-400/10">
                      <div className="[&>label]:text-xs [&>label]:font-medium [&>label]:text-rose-800 dark:[&>label]:text-rose-300">
                        {requiredLabel("loan-increase-amount", text("amount"))}
                      </div>
                      <Input
                        id="loan-increase-amount"
                        type="number"
                        inputMode="decimal"
                        aria-describedby="loan-decrease-amount-help"
                        min="0.01"
                        max={openBalance != null ? openBalance : undefined}
                        step="0.01"
                        aria-invalid={Boolean(errors.amount)}
                        className="mt-1 h-10 border-rose-500/40 bg-background text-lg font-semibold tabular-nums text-rose-700 shadow-none dark:text-rose-300 md:text-xl [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        {...register("amount", { setValueAs: (value) => (value === "" ? undefined : Number(value)) })}
                      />
                      {fieldError("amount")}
                    </div>
                    <div
                      aria-hidden="true"
                      className="flex shrink-0 items-center justify-center px-1 text-2xl font-semibold text-muted-foreground sm:self-center"
                    >
                      =
                    </div>
                    <div className="min-w-0 flex-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 dark:border-emerald-400/30 dark:bg-emerald-400/10">
                      <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                        {text("principalAfter")}
                      </p>
                      <p className="mt-1 text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 md:text-2xl">
                        {formatLoanMoney(principalAfter)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {requiredLabel("loan-increase-amount", text("amount"))}
                    <Input
                      id="loan-increase-amount"
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="0.01"
                      aria-invalid={Boolean(errors.amount)}
                      {...register("amount", { setValueAs: (value) => (value === "" ? undefined : Number(value)) })}
                    />
                    {fieldError("amount")}
                  </div>
                )}

                {selectedLoan ? (
                  <div
                    className="flex flex-col gap-3 rounded-xl border border-border bg-muted/20 p-3 sm:flex-row sm:items-stretch sm:gap-2"
                    role="group"
                    aria-label={text("balanceEquationAria")}
                  >
                    <div className="min-w-0 flex-1 rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 dark:border-sky-400/30 dark:bg-sky-400/10">
                      <p className="text-xs font-medium text-sky-800 dark:text-sky-300">
                        {text("currentBalance")}
                      </p>
                      <p className="mt-1 text-lg font-semibold tabular-nums text-sky-700 dark:text-sky-400">
                        {formatLoanMoney(selectedLoan.balance)}
                      </p>
                    </div>
                    <div
                      aria-hidden="true"
                      className="flex shrink-0 items-center justify-center px-1 text-xl font-semibold text-muted-foreground sm:self-center"
                    >
                      −
                    </div>
                    <div className="min-w-0 flex-[1.2] rounded-lg border border-rose-500/20 bg-rose-500/5 p-3 dark:border-rose-400/20 dark:bg-rose-400/5">
                      <p className="text-xs font-medium text-rose-800/80 dark:text-rose-300/80">
                        {text("amount")}
                      </p>
                      <p className="mt-1 text-lg font-semibold tabular-nums text-rose-700 dark:text-rose-300">
                        {formatLoanMoney(amount)}
                      </p>
                    </div>
                    <div
                      aria-hidden="true"
                      className="flex shrink-0 items-center justify-center px-1 text-xl font-semibold text-muted-foreground sm:self-center"
                    >
                      =
                    </div>
                    <div className="min-w-0 flex-1 rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 dark:border-blue-400/30 dark:bg-blue-400/10">
                      <p className="text-xs font-medium text-blue-800 dark:text-blue-300">
                        {text("balanceAfter")}
                      </p>
                      <p className="mt-1 text-lg font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                        {formatLoanMoney(balanceAfter)}
                      </p>
                    </div>
                  </div>
                ) : null}

                {openBalance != null ? (
                  <p id="loan-decrease-amount-help" className="text-xs text-muted-foreground">
                    {text("maxDecrease", { amount: formatLoanMoney(openBalance) })}
                  </p>
                ) : null}

                <div className="space-y-1 rounded-lg border border-border/80 bg-muted/20 p-3">
                  <p className="text-sm font-medium">{text("lossAccountLabel")}</p>
                  <p className="text-sm">{text("lossAccountName")}</p>
                  <p className="text-xs text-muted-foreground">{text("noMoneyMovement")}</p>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <FieldLabelRow
                    showClear={Boolean(values.sourceAccountId) && sourceAccountInline}
                    onClear={() => {
                      setValue("sourceAccountId", 0, { shouldValidate: true });
                      setValue("sourceAccountName", "");
                      setValue("sourceAccountType", undefined);
                      window.requestAnimationFrame(() => document.getElementById("loan-increase-source-account")?.focus());
                    }}
                  >
                    {requiredLabel("loan-increase-source-account", text("sourceAccount"))}
                  </FieldLabelRow>
                  <SearchableSelect
                    inlineOptionsLimit={inlineOptionsLimit}
                    clearable={false}
                    id="loan-increase-source-account"
                    aria-label={text("sourceAccount")}
                    aria-invalid={Boolean(errors.sourceAccountId)}
                    value={values.sourceAccountId ? String(values.sourceAccountId) : ""}
                    onValueChange={(next) => {
                      const account = assetAccounts.find((item) => item.id === Number(next));
                      setValue("sourceAccountId", account?.id ?? 0, { shouldValidate: true });
                      setValue("sourceAccountName", accountLabel(account));
                      setValue("sourceAccountType", account?.type);
                    }}
                    options={sourceAccountOptions}
                    placeholder={text("selectSourceAccount")}
                    searchPlaceholder={text("searchAssetAccounts")}
                    mobileSheet
                  />
                  {fieldError("sourceAccountId")}
                </div>
                <div className="space-y-2">
                  {requiredLabel("loan-increase-amount", text("amount"))}
                  <Input
                    id="loan-increase-amount"
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="0.01"
                    aria-invalid={Boolean(errors.amount)}
                    {...register("amount", { setValueAs: (value) => (value === "" ? undefined : Number(value)) })}
                  />
                  {fieldError("amount")}
                </div>
                <div className="space-y-2">
                  {requiredLabel("loan-increase-date", text("date"))}
                  <DateInput id="loan-increase-date" aria-invalid={Boolean(errors.transactionDate)} {...register("transactionDate")} />
                  {fieldError("transactionDate")}
                </div>
              </div>
            )}
          </FormSection>

          {guided && flow.step === 3 ? <FormSection className={summaryContainer ? "xl:hidden" : undefined} variant="card" title={t("accounting.dailyIncome.wizard.quickFlow.review")} action={<Button type="button" variant="ghost" onClick={() => flow.setStep(2)}>{t("common.actions.edit")}</Button>}>
            <dl className="grid gap-4 sm:grid-cols-2">{[
              [text("employee"), values.employeeName], [text("loan"), selectedLoan?.description || t("accounting.loans.fallbackDescription")],
              [mode === "decrease" ? text("lossAccountLabel") : text("sourceAccount"), mode === "decrease" ? text("lossAccountName") : values.sourceAccountName], [text("amount"), formatLoanMoney(amount)],
              [text("date"), values.transactionDate],
            ].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm font-medium">{value || t("common.empty.dash")}</dd></div>)}</dl>
          </FormSection> : null}

          <FormSection className={stageClass(3)} variant="card" title={text("sections.notes")}>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="loan-increase-reference">{text("reference")}</Label>
                <Input id="loan-increase-reference" placeholder={text("optional")} {...register("referenceNumber")} />
                {fieldError("referenceNumber")}
              </div>
              <div className="space-y-2">
                <Label htmlFor="loan-increase-description">{text("notes")}</Label>
                <textarea id="loan-increase-description" rows={3} className={textareaClassName} placeholder={text("notesPlaceholder")} {...register("description")} />
                {fieldError("description")}
              </div>
            </div>
          </FormSection>

          {summaryContainer && (!guided || flow.step !== 3) ? null : (
            <FormSection className={summaryContainer ? "xl:hidden" : undefined} variant="card" icon={Banknote} title={text("sections.journal")}>{journalSummary}</FormSection>
          )}
        </fieldset>
      </FormBody>
      {summaryContainer ? createPortal(
        <CurrentTransactionSummary
          typeLabel={t(mode === "decrease" ? "accounting.dailyIncome.wizard.typeSelector.options.LOAN-DECREASE" : "accounting.dailyIncome.wizard.typeSelector.options.LOAN-INCREASE")}
          onEdit={flow.setStep}
          sections={[
            {
              title: text("sections.loan"),
              step: 1,
              rows: [
                [text("employee"), values.employeeName || t("common.empty.dash")],
                [text("loan"), selectedLoan ? selectedLoan.description || t("accounting.loans.fallbackDescription") : t("common.empty.dash")],
                ...(selectedLoan ? [[text("balanceAfter"), formatLoanMoney(mode === "decrease" ? Math.max(0, selectedLoan.balance - amount) : selectedLoan.balance + amount)] as [string, string]] : []),
              ],
            },
            {
              title: text("sections.amount"),
              step: 2,
              rows: [
                [text("journalDebit"), <JournalSummaryLine key="debit" account={debitAccount} amount={amount} />],
                [text("journalCredit"), <JournalSummaryLine key="credit" account={creditAccount} amount={amount} />],
                [text("amount"), formatLoanMoney(amount)],
                [text("date"), values.transactionDate || t("common.empty.dash")],
                ...(values.referenceNumber?.trim() ? [[text("reference"), values.referenceNumber] as [string, string]] : []),
              ],
            },
          ]}
        />,
        summaryContainer,
      ) : null}
      {guided ? <LoanEntryStepFooter kind={mode} step={flow.step} onStepChange={flow.setStep} busy={busy} typeStep={typeStep}
        onCancel={onCancel} submitLabel={text("submit")} error={errors.root?.server?.message}
        warning={noActiveLoans ? text("noActiveLoans") : null} /> : (
      <FormFooter
        error={errors.root?.server?.message}
        warning={noActiveLoans ? text("noActiveLoans") : null}
        isSubmitting={busy}
        submitLabel={text("submit")}
        onCancel={onCancel}
      />
      )}
    </form>
  );
}
