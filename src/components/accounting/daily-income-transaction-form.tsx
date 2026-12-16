"use client";

import { useResponsibilityAccess } from "@/lib/accounting/daily-income/use-responsibility-access";
import { canSelectResponsibleRoute, selfResponsibility, needsCompanyPaymentLookup } from "@/lib/accounting/daily-income/responsibility";
import { normalizeDailyIncomeJournalError } from "@/lib/accounting/daily-income/journal-api-error";
import { usePaymentInvoice } from "@/lib/accounting/daily-income/use-payment-invoice";
import type { InvoicePaymentChoice } from "@/lib/accounting/daily-income/payment-invoice";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useForm } from "react-hook-form";
import { ArrowDown, ArrowLeft, ArrowRight } from "lucide-react";

import { InvoiceAdjustmentPresetButtons } from "@/components/accounting/invoice-adjustment-preset-buttons";
import { getInvoiceBalanceTextClassName } from "@/components/accounting/invoice-balance-tone";
import { PaymentAutoClearField } from "@/components/accounting/payment-auto-clear-field";
import { TransactionSectionNavigation } from "@/components/accounting/transaction-section-navigation";
import { INLINE_FIELD_ROW_CLASS_NAME } from "@/components/forms/inline-field-row";
import { TransactionReview } from "@/components/accounting/transaction-review";
import { getTransactionFieldStep, getTransactionStepHintKey, getTransactionStepFields, getTransactionStepLabelKey, hasPaymentDetailsStep, hasReferencesStep, isExpensePaidByMethod, isFixedCashTransactionType, TRANSACTION_FIELD_IDS, type TransactionFormStep } from "@/lib/accounting/daily-income/transaction-workflow";
import { applyMoneyAccount, findDefaultCashAccount, isCashAccountSelectable, listCashAccounts, listCashHierarchyRoots, listExpenseSourceAccounts, listSelectableBankAccounts, listTransferHierarchyRoots, resolveDefaultBankAccount, shouldClearMoneyAccount } from "@/lib/accounting/daily-income/payment-accounts";
import { HierarchicalAccountSelect } from "@/components/accounting/hierarchical-account-select";
import { PaymentAccountSelect } from "@/components/accounting/payment-account-select";
import { useChartAccountSelect } from "@/lib/accounting/chart-accounts/hooks/use-chart-account-select";
import { PaymentChannelFields } from "@/components/accounting/payment-channel-fields";
import { RegisterInvoiceTransactionFields } from "@/components/accounting/register-invoice-transaction-fields";
import { RegisterInventoryChangeFields } from "@/components/accounting/register-inventory-change-fields";
import { TransactionAssigneeSelect } from "@/components/accounting/transaction-assignee-select";
import { useTransactionAssigneeEntityActions } from "@/components/accounting/use-transaction-assignee-entity-actions";
import { TransactionReferenceNumberFields } from "@/components/accounting/transaction-reference-number-fields";
import { TransactionTypeSummary } from "@/components/accounting/transaction-type-summary";
import { FieldLabelRow } from "@/components/forms/field-label-row";
import { FieldMessage } from "@/components/forms/field-message";
import { FormBody, FormFooterNoticeMessage, FormSection } from "@/components/forms/form-shell";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { getInlineSelectOptions, QUICK_SELECT_OPTIONS_LIMIT, SearchableSelect } from "@/components/ui/searchable-select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { focusReviewStepEntry, focusWithoutOpeningCombobox, getNavigableFormFields, isDesktopFormNavigation, useFormEnterNavigation } from "@/hooks/use-form-enter-navigation";
import { useScrollFocusedSectionToTop } from "@/hooks/use-scroll-focused-section-to-top";
import { finalizeInventoryChangeJournal } from "@/lib/accounting/daily-income/inventory-change";
import { formatAccountingMoney } from "@/lib/accounting/display";
import { getTransactionTypeOption, getTransactionFormSecondFieldId } from "@/lib/accounting/daily-income/transaction-type-config";
import { withPinnedSelectOption } from "@/lib/accounting/daily-income/journal-form";
import { createDailyIncomeJournalSchema } from "@/lib/accounting/daily-income/schemas";
import {
  getBalanceAfterDiscount,
  getBalanceAfterSurcharge,
  getDiscountableBalance,
  getSurchargeBaseBalance,
  isSameMoneyAmount,
  type InvoiceAdjustmentKind,
  type OriginalInvoiceAdjustment,
} from "@/lib/accounting/daily-income/invoice-adjustment-presets";
import { findCashPaymentMethod, isCashPaymentMethod, isCheckPaymentMethod, matchPaymentMethod, requiresBankAccountSelection, type AccountingLookup, type ChartAccount, type DailyIncomeJournalValues, type DailyIncomeRefNumberMode, type JournalTransactionType } from "@/lib/accounting/daily-income/types";
import { moneyFormSetValueAs } from "@/lib/accounting/daily-income/money-input";
import { isBankTransaction } from "@/lib/accounting/daily-income/auto-clear";
import { getInvoicePaymentBalancePreview } from "@/lib/accounting/daily-income/invoice-balance-preview";
import { queryKeys } from "@/lib/query/query-keys";
import type { Employee } from "@/lib/employees/types";
import { useInvoiceSearch } from "@/lib/invoices/hooks/use-invoices";
import { createInvoiceSearchFilter, getInvoiceBalanceAmount, getInvoicePrimaryReceiver, getInvoiceSurcharge, getInvoiceTotal, type Invoice } from "@/lib/invoices/types";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useTranslation } from "@/lib/i18n";
import type { ActiveRoute } from "@/lib/pickup-delivery-routes/types";
import { cn } from "@/lib/utils";

import { CloseoutRolloverDialog } from "./closeout-rollover-dialog";
import { isCloseoutRequired } from "@/lib/accounting/daily-income/closeout-required";

const RIGHT_ALIGNED_AMOUNT_INPUT_CLASS_NAME =
  "w-40 text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

const CREATE_NEW_INVOICE_VALUE = "__create-new-invoice__";

const selectClassName =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50";

type Props = {
  editing?: boolean;
  summaryContainer?: HTMLElement | null;
  summaryCurrency?: string;
  onValuesChange?: (values: DailyIncomeJournalValues) => void;
  /** Create-only: Payment can search an existing invoice or create a new one. */
  invoiceDiscovery?: boolean;
  /** Keep the wizard journal type in sync when discovery switches new ↔ existing. */
  onTransactionTypeChange?: (type: JournalTransactionType) => void;
  quickEntry?: boolean;
  activeStep?: TransactionFormStep;
  onStepChange?: (step: TransactionFormStep) => void;
  onContinue?: () => void;
  transactionType: JournalTransactionType;
  initialValues: DailyIncomeJournalValues;
  employees: Employee[];
  dailyRoutes?: ActiveRoute[];
  statementDate?: string;
  statementBranchId?: number | null;
  accounts: ChartAccount[];
  bankAccounts: ChartAccount[];
  invoices: Invoice[];
  paymentMethods: AccountingLookup[];
  formId: string;
  showTypeSummary?: boolean;
  showSectionNavigation?: boolean;
  /** Section navigation: return to the transaction type step. */
  onChangeType?: () => void;
  changeTypeDisabled?: boolean;
  /** Guided wizard: back control beside the step title (same pattern as the type picker). */
  onStepBack?: () => void;
  stepBackDisabled?: boolean;
  appearance?: "default" | "phone";
  /**
   * Host is a modal dialog (payment fast-entry). Keep Add employee/route nested
   * so workspace tabs are not opened under the modal.
   */
  preferEntityDialog?: boolean;
  focusSecondFieldSignal?: number;
  /** When false, the form mounts without moving focus into any field. */
  autoFocusOnMount?: boolean;
  /** Offer the auto-clear switch (create only). */
  allowAutoClear?: boolean;
  /** Register payment: show the selected invoice's parties and totals as read-only fields. */
  showInvoiceDetails?: boolean;
  /**
   * Host-selected invoice (invoice directory / view action / deep link). Seeds the picker
   * and locks it so payment, surcharge, and discount stay on that invoice.
   */
  preselectedInvoice?: Invoice | null;
  /** Edit only: the saved discount, which the discount cap adds back to the invoice balance. */
  originalDiscount?: OriginalInvoiceAdjustment;
  /** Edit only: the saved surcharge, which is taken back out of the balance before recalculating. */
  originalSurcharge?: OriginalInvoiceAdjustment;
  /** Edit only: a saved payment already applied to this invoice. */
  originalPayment?: OriginalInvoiceAdjustment;
  /** When set, the parent shows step validation messages (e.g. in its footer) instead of the form body. */
  onStepErrorChange?: (message: string | null) => void;
  onSubmit: (values: DailyIncomeJournalValues) => void | Promise<void>;
};

/** Invoices and accounts are found by typing, so autofocus must not pop a list open. */
function focusTransactionField(field: HTMLElement) {
  if (field.getAttribute("role") === "combobox") {
    focusWithoutOpeningCombobox(field);
    return;
  }
  field.focus();
}

function RequiredLabel({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return (
    <Label htmlFor={htmlFor}>
      {children}
      <span className="text-destructive"> *</span>
    </Label>
  );
}

function isCashAccount(account: ChartAccount) {
  const searchable = [account.name, account.displayName].filter(Boolean).join(" ").toLowerCase();
  return /\bcash\b/.test(searchable) || /\befectivo\b/.test(searchable);
}

function isUserRevenueAccount(account: ChartAccount) {
  return account.type === "REVENUE" && !account.systemAccount;
}

export function DailyIncomeTransactionForm({
  editing = false,
  quickEntry = false,
  invoiceDiscovery = false,
  onTransactionTypeChange,
  activeStep,
  onStepChange,
  onContinue,
  transactionType,
  initialValues,
  employees,
  dailyRoutes = [],
  statementDate,
  statementBranchId,
  accounts,
  bankAccounts,
  invoices,
  paymentMethods,
  formId,
  showTypeSummary = false,
  showSectionNavigation = false,
  onChangeType,
  changeTypeDisabled = false,
  onStepBack,
  stepBackDisabled = false,
  appearance = "default",
  preferEntityDialog = false,
  focusSecondFieldSignal,
  autoFocusOnMount = true,
  allowAutoClear = false,
  showInvoiceDetails = false,
  preselectedInvoice = null,
  originalDiscount,
  originalSurcharge,
  originalPayment,
  onStepErrorChange,
  onSubmit,
  onValuesChange,
  summaryContainer,
  summaryCurrency,
}: Props) {
  const { t } = useTranslation();
  const { hasPermission, permissions } = useAuth();
  const canViewChartAccounts = hasPermission(
    PERMISSIONS.accountsView.name,
    PERMISSIONS.accountsView.resourceType,
  );
  const initialTransactionType = transactionType;
  const formRef = useRef<HTMLFormElement>(null);
  const savingRef = useRef(false);
  const autofocusEffectRanRef = useRef(false);
  const [pendingCloseoutValues, setPendingCloseoutValues] = useState<DailyIncomeJournalValues | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const isPhone = appearance === "phone";
  const invoiceDetailLabelClassName = "text-xs font-medium leading-4 text-muted-foreground";
  const invoiceDetailValueClassName = "break-words text-sm font-semibold leading-5 text-foreground";
  const invoiceDetailMoneyClassName = "break-words text-sm font-semibold leading-5 tabular-nums text-foreground";
  const typeOption = getTransactionTypeOption(transactionType, t);
  const handleEnterNavigation = useFormEnterNavigation();
  useScrollFocusedSectionToTop(formRef, showSectionNavigation);
  const [sourceAccountDefaultCleared, setSourceAccountDefaultCleared] = useState(false);
  const [invoiceQuery, setInvoiceQuery] = useState("");
  const [selectedInvoiceCache, setSelectedInvoiceCache] = useState<InvoicePaymentChoice | null>(() => {
    const initialInvoiceId = initialValues.invoiceId?.trim();
    if (preselectedInvoice && (!initialInvoiceId || preselectedInvoice.invoiceId === initialInvoiceId)) {
      return preselectedInvoice;
    }
    return null;
  });
  const debouncedInvoiceQuery = useDebouncedValue(invoiceQuery.trim(), 300);
  const paymentReferenceLookup = needsCompanyPaymentLookup(transactionType, invoiceDiscovery, permissions, hasPermission(PERMISSIONS.invoicesView.name, PERMISSIONS.invoicesView.resourceType));
  const paymentInvoice = usePaymentInvoice(debouncedInvoiceQuery, paymentReferenceLookup);
  const legacyInvoiceSearch = !paymentReferenceLookup || paymentInvoice.data?.unavailable === true;
  const invoiceSearch = useInvoiceSearch(createInvoiceSearchFilter(debouncedInvoiceQuery), {
    enabled: Boolean(debouncedInvoiceQuery) && legacyInvoiceSearch,
    limit: 40,
  });
  const schema = useMemo(
    () =>
      createDailyIncomeJournalSchema({
        amountRequired: t("accounting.dailyIncome.form.validation.amountRequired"),
        amountNonNegative: t("accounting.dailyIncome.form.validation.amountNonNegative"),
        amountPositive: t("accounting.dailyIncome.form.validation.amountPositive"),
        refNumberTooLong: t("accounting.dailyIncome.form.validation.refNumberTooLong"),
        refNumberRequired: t("accounting.dailyIncome.form.validation.refNumberRequired"),
        descriptionTooLong: t("accounting.dailyIncome.form.validation.descriptionTooLong"),
        costPositive: t("accounting.dailyIncome.form.validation.costPositive"),
        discountNonNegative: t("accounting.dailyIncome.form.validation.discountNonNegative"),
        discountExceedsTotal: t("accounting.dailyIncome.form.validation.discountExceedsTotal"),
        discountExceedsBalance: t("accounting.dailyIncome.form.validation.discountExceedsBalance"),
        checkNumberRequired: t("accounting.dailyIncome.form.validation.checkNumberRequired"),
        bankAccountRequired: t("accounting.dailyIncome.form.validation.bankAccountRequired"),
        employeeRequired: t("accounting.dailyIncome.form.validation.employeeRequired"),
        invoiceRequired: t("accounting.dailyIncome.form.validation.invoiceRequired"),
        paymentMethodRequired: t("accounting.dailyIncome.form.validation.paymentMethodRequired"),
        amountExceedsCost: t("accounting.dailyIncome.form.validation.amountExceedsCost"),
        senderRequired: t("accounting.dailyIncome.form.validation.senderRequired"),
        receiverRequired: t("accounting.dailyIncome.form.validation.receiverRequired"),
        amountExceedsBalance: t("accounting.dailyIncome.form.validation.amountExceedsBalance"),
        invoicePaidOff: t("accounting.dailyIncome.form.validation.invoicePaidOff"),
        accountRequired: t("accounting.dailyIncome.form.validation.accountRequired"),
        sourceAccountRequired: t("accounting.dailyIncome.form.validation.sourceAccountRequired"),
        transferSameAccount: t("accounting.dailyIncome.form.validation.transferSameAccount"),
        inventoryRequired: t("accounting.dailyIncome.form.validation.inventoryRequired"),
        inventoryItemRequired: t("accounting.dailyIncome.form.validation.inventoryItemRequired"),
        inventoryQuantityRequired: t("accounting.dailyIncome.form.validation.inventoryQuantityRequired"),
        inventoryPriceRequired: t("accounting.dailyIncome.form.validation.inventoryPriceRequired"),
        supplierRequired: t("accounting.dailyIncome.form.validation.supplierRequired"),
        supervisorRequired: t("accounting.dailyIncome.form.validation.supervisorRequired"),
        inventoryHoldersRequired: t("accounting.dailyIncome.form.validation.inventoryHoldersRequired"),
      }, { originalDiscount, originalPayment }),
    [originalDiscount, originalPayment, t],
  );

  const {
    formState: { errors },
    handleSubmit,
    trigger,
    getFieldState,
    getValues,
    register,
    reset,
    setValue,
    clearErrors,
    watch,
  } = useForm<DailyIncomeJournalValues>({
    resolver: zodResolver(schema),
    shouldFocusError: !activeStep,
    defaultValues: { ...initialValues, autoGenerateInvoiceNumber: initialValues.autoGenerateInvoiceNumber ?? initialTransactionType === "INITIAL-PAYMENT", transactionType: initialTransactionType },
  });

  useEffect(() => {
    if (!onValuesChange) return;
    onValuesChange(watch());
    const subscription = watch(() => onValuesChange(watch()));
    return () => subscription.unsubscribe();
  }, [watch, onValuesChange]);

  useEffect(() => {
    onStepErrorChange?.(stepError);
  }, [onStepErrorChange, stepError]);

  useEffect(() => {
    reset({ ...initialValues, autoGenerateInvoiceNumber: initialValues.autoGenerateInvoiceNumber ?? initialTransactionType === "INITIAL-PAYMENT", transactionType: initialTransactionType });
    setSourceAccountDefaultCleared(false);
    setInvoiceQuery("");
    const initialInvoiceId = initialValues.invoiceId?.trim();
    // Keep a just-selected invoice when discovery flips PAYMENT ↔ INITIAL-PAYMENT; the directory
    // list may not include search hits, so do not clear a matching cache entry.
    // Prefer the host-preselected invoice so invoice-directory actions paint immediately.
    setSelectedInvoiceCache((current) => {
      if (!initialInvoiceId) return null;
      if (current?.invoiceId === initialInvoiceId) return current;
      if (preselectedInvoice?.invoiceId === initialInvoiceId) return preselectedInvoice;
      // The current lookup list is read separately when rendering the selected invoice.
      return null;
    });
  }, [initialValues, initialTransactionType, preselectedInvoice, reset]);

  useEffect(() => {
    if (!focusSecondFieldSignal) return;
    const fieldId = getTransactionFormSecondFieldId(initialTransactionType);
    const timer = window.setTimeout(() => {
      const field = document.getElementById(fieldId);
      if (!field) return;
      focusTransactionField(field);
      if (field instanceof HTMLInputElement) {
        field.select();
      }
    }, 50);
    return () => window.clearTimeout(timer);
  }, [focusSecondFieldSignal, initialTransactionType]);

  // Opening the assignee dropdown on arrival hides the Employee / Daily route choice.
  const skipStepAutofocus = !autoFocusOnMount || (activeStep === "assignment" && initialTransactionType !== "INVENTORY");

  const activeStepRef = useRef(activeStep);
  const advancingStepRef = useRef<TransactionFormStep | null>(null);
  useEffect(() => {
    activeStepRef.current = activeStep;
    advancingStepRef.current = null;
  }, [activeStep]);

  // Selecting the assignee completes the Assignment step, so it advances without pressing Next.
  const continueAfterAssignee = !quickEntry && activeStep === "assignment" && onContinue
    ? () => window.setTimeout(() => {
      if (activeStepRef.current === "assignment") formRef.current?.requestSubmit();
    }, 0)
    : undefined;

  useEffect(() => {
    setStepError(null);
    const firstStep = !autofocusEffectRanRef.current;
    autofocusEffectRanRef.current = true;
    if (!autoFocusOnMount && firstStep) return;
    const timers: number[] = [];
    const focusPrefillAmount = () => {
      const form = formRef.current;
      if (!form) return false;
      // Payment / surcharge / discount with a selected invoice: land on amount, never the invoice picker.
      const amountField = form.querySelector<HTMLElement>("#journal-amount");
      if (!amountField || amountField.closest('[aria-hidden="true"], [inert], .hidden')) {
        return false;
      }
      focusTransactionField(amountField);
      if (amountField instanceof HTMLInputElement) amountField.select();
      return true;
    };
    timers.push(
      window.setTimeout(() => {
        const form = formRef.current;
        if (!form) return;
        // Review: first editable field (e.g. notes) or Save so Enter can finish the transaction.
        if (activeStep === "review") {
          focusReviewStepEntry(form, focusTransactionField);
          return;
        }
        const invoiceAlreadySelected = Boolean(
          (getValues("invoiceId") || initialValues.invoiceId || preselectedInvoice?.invoiceId)?.trim(),
        );
        const isInvoiceAmountsStep =
          activeStep === "amounts" &&
          invoiceAlreadySelected &&
          (initialTransactionType === "PAYMENT" ||
            initialTransactionType === "SURCHARGE" ||
            initialTransactionType === "DISCOUNT");
        if (isInvoiceAmountsStep) {
          if (focusPrefillAmount()) return;
          // Amount mounts under the invoice card once the preselected row is cached; retry, then
          // keep focus on the step heading — never open the invoice search combobox.
          timers.push(
            window.setTimeout(() => {
              if (!focusPrefillAmount()) {
                formRef.current?.querySelector<HTMLElement>("[data-step-heading]")?.focus();
              }
            }, 50),
          );
          return;
        }
        const navigable = getNavigableFormFields(form);
        const field = skipStepAutofocus
          ? form.querySelector<HTMLElement>("[data-step-heading]")
          : invoiceAlreadySelected
            ? navigable.find((candidate) => candidate.id !== "journal-invoice")
              ?? form.querySelector<HTMLElement>("[data-step-heading]")
            : navigable[0];
        if (field) focusTransactionField(field);
      }, 0),
    );
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [activeStep, getValues, initialTransactionType, initialValues.invoiceId, preselectedInvoice?.invoiceId, skipStepAutofocus, autoFocusOnMount]);

  useEffect(() => {
    if (!invalidField || !isDesktopFormNavigation()) return;
    const timer = window.setTimeout(() => {
      const form = formRef.current;
      if (!form) return;
      const id = TRANSACTION_FIELD_IDS[invalidField as keyof DailyIncomeJournalValues];
      const field = getNavigableFormFields(form).find((element) =>
        element.id === id || element.getAttribute("name") === invalidField,
      );
      if (!field) return;
      field.focus();
      field.scrollIntoView({ block: "nearest" });
      setInvalidField(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [invalidField, activeStep, errors]);

  const type = watch("transactionType");
  const responsibility = useResponsibilityAccess(type);
  useEffect(() => {
    if (editing || !responsibility.ready || responsibility.canAssign) return;
    const route = dailyRoutes.find((item) => item.id === getValues("routeId"));
    if (route && canSelectResponsibleRoute(route, false, responsibility.ownEmployee?.id)) return;
    for (const [key, value] of Object.entries(selfResponsibility())) {
      setValue(key as keyof ReturnType<typeof selfResponsibility>, value, { shouldValidate: false });
    }
  }, [editing, initialValues, responsibility.ready, responsibility.canAssign, responsibility.ownEmployee?.id, dailyRoutes, getValues, setValue]);
  const employeeId = watch("employeeId");
  const employeeName = watch("employeeName");
  const routeId = watch("routeId");
  const routeName = watch("routeName");
  const supervisorId = watch("supervisorId");
  const supervisorName = watch("supervisorName");
  const assigneeSource = watch("assigneeSource");
  const assigneeEntityActions = useTransactionAssigneeEntityActions({
    setValue,
    employees,
    dailyRoutes,
    statementDate,
    employeeId,
    routeId,
    preferDialog: preferEntityDialog,
  });
  const invoiceId = watch("invoiceId");
  const invoiceNumber = watch("invoiceNumber");
  const accountId = watch("accountId");
  const accountName = watch("accountName");
  const paymentAccountId = watch("paymentAccountId");
  const paymentAccountName = watch("paymentAccountName");
  const paymentAccountType = watch("paymentAccountType");
  const sourceAccountId = watch("sourceAccountId");
  const sourceAccountName = watch("sourceAccountName");
  const sourceAccountType = watch("sourceAccountType");
  const paymentMethodId = watch("paymentMethodId");
  const paymentMethodName = watch("paymentMethodName");
  const refNumberMode = watch("refNumberMode");
  const amount = watch("amount");
  const invoiceBalance = watch("invoiceBalance");
  const autoClear = watch("autoClear");
  const clearPaymentOnSave = watch("clearPaymentOnSave");
  const isCheck = isCheckPaymentMethod(paymentMethodName);
  const needsBankAccount = requiresBankAccountSelection(type, paymentMethodName);
  const invoiceResults = useMemo<InvoicePaymentChoice[]>(
    () => !debouncedInvoiceQuery ? invoices : !legacyInvoiceSearch
      ? (paymentInvoice.data?.invoice ? [paymentInvoice.data.invoice] : []) : invoiceSearch.data?.items ?? [],
    [debouncedInvoiceQuery, legacyInvoiceSearch, paymentInvoice.data, invoiceSearch.data?.items, invoices],
  );
  const selectedInvoice = useMemo(() => {
    if (!invoiceId) return undefined;
    if (selectedInvoiceCache?.invoiceId === invoiceId) return selectedInvoiceCache;
    if (preselectedInvoice?.invoiceId === invoiceId) return preselectedInvoice;
    return invoiceResults.find((item) => item.invoiceId === invoiceId)
      ?? invoices.find((item) => item.invoiceId === invoiceId);
  }, [invoiceId, invoiceResults, invoices, preselectedInvoice, selectedInvoiceCache]);
  const payableInvoiceBalance = getInvoicePaymentBalancePreview(
    selectedInvoice ? getInvoiceBalanceAmount(selectedInvoice) : invoiceBalance,
    0,
    invoiceId,
    originalPayment,
  ).previousBalance;
  const selectedInvoicePaidOff = type === "PAYMENT" && Boolean(invoiceId) && payableInvoiceBalance != null && payableInvoiceBalance <= 0;
  const expenseAccounts = useMemo(() => accounts.filter((account) => account.type === "EXPENSE"), [accounts]);
  const revenueAccounts = useMemo(() => accounts.filter(isUserRevenueAccount), [accounts]);
  const expenseSourceAccounts = useMemo(() => listExpenseSourceAccounts(accounts), [accounts]);
  const accountSelectRemote = useChartAccountSelect({
    enabled: type === "EXPENSE" || type === "SALES",
    type: type === "EXPENSE" ? "EXPENSE" : type === "SALES" ? "REVENUE" : undefined,
    pinned: { value: accountId, label: accountName },
  });
  const accountSelectAccounts = useMemo(() => {
    if (accountSelectRemote.query.trim()) {
      const remote = accountSelectRemote.accounts;
      if (type === "EXPENSE") return remote.filter((account) => account.type === "EXPENSE");
      if (type === "SALES") return remote.filter(isUserRevenueAccount);
      return remote;
    }
    if (type === "EXPENSE") return expenseAccounts;
    if (type === "SALES") return revenueAccounts;
    return accounts;
  }, [
    accountSelectRemote.accounts,
    accountSelectRemote.query,
    accounts,
    expenseAccounts,
    revenueAccounts,
    type,
  ]);
  const sourceAccountSelectAccounts = type === "EXPENSE" ? expenseSourceAccounts : accounts;
  const accountOptions = useMemo(
    () =>
      withPinnedSelectOption(
        accountSelectAccounts.map((account) => ({
          value: String(account.id),
          label: account.displayName,
          keywords: [account.displayName],
        })),
        accountId,
        accountName,
      ),
    [accountId, accountName, accountSelectAccounts],
  );
  const expenseSourceRoots = useMemo(() => listCashHierarchyRoots(accounts), [accounts]);
  const isTransfer = type === "TRANSFER";
  const transferAccounts = useMemo(() => {
    const byId = new Map<number, ChartAccount>();
    for (const account of [...listCashAccounts(accounts), ...bankAccounts]) {
      if (!account.nonPosting && !byId.has(account.id)) byId.set(account.id, account);
    }
    return [...byId.values()];
  }, [accounts, bankAccounts]);
  const transferRoots = useMemo(
    () => listTransferHierarchyRoots(accounts, bankAccounts).filter((account) => !account.nonPosting),
    [accounts, bankAccounts],
  );
  const expensePaidByMethod = isExpensePaidByMethod(type);
  const moneyAccountTarget = expensePaidByMethod ? "sourceAccount" : "paymentAccount";
  const moneyAccountId = expensePaidByMethod ? sourceAccountId : paymentAccountId;
  const moneyAccountName = expensePaidByMethod ? sourceAccountName : paymentAccountName;
  const cashAccounts = useMemo(() => listCashAccounts(accounts), [accounts]);
  const showCashAccount =
    cashAccounts.length > 0 &&
    isCashPaymentMethod(paymentMethodName) &&
    (expensePaidByMethod || isCashAccountSelectable(type, true));
  const selectableBankAccounts = useMemo(() => listSelectableBankAccounts(bankAccounts), [bankAccounts]);
  const allowInvoiceDiscovery = invoiceDiscovery && (type === "PAYMENT" || type === "INITIAL-PAYMENT");
  const creatingDiscoveredInvoice = allowInvoiceDiscovery && type === "INITIAL-PAYMENT";
  /** Invoice table/view (or deep link) already chose the record — do not let the user switch. */
  const invoiceSelectionLocked = Boolean(preselectedInvoice?.invoiceId?.trim());
  const invoiceOptions = useMemo(() => {
    const existing = withPinnedSelectOption(
      invoiceResults.map((invoice) => {
        const primaryReceiver = getInvoicePrimaryReceiver(invoice);
        const phones = [...(invoice.sender?.phones ?? []), ...(primaryReceiver?.phones ?? [])];
        const phoneKeywords = phones.flatMap((phone) =>
          [phone.number, phone.displayNumber].filter((value): value is string => Boolean(value)),
        );
        const balance = getInvoiceBalanceAmount(invoice);
        const descriptionLines = [
          t("accounting.dailyIncome.form.invoiceSummary.balancePreview", {
            amount: formatAccountingMoney(balance),
          }),
          invoice.sender?.name
            ? t("accounting.dailyIncome.form.invoiceSummary.sender", { name: invoice.sender.name })
            : null,
          primaryReceiver?.name
            ? t("accounting.dailyIncome.form.invoiceSummary.receiver", { name: primaryReceiver.name })
            : null,
        ].filter((line): line is string => Boolean(line));
        return {
          value: invoice.invoiceId,
          label: invoice.invoiceNumber,
          descriptionLines,
          keywords: [
            invoice.invoiceNumber,
            invoice.sender?.name ?? "",
            primaryReceiver?.name ?? "",
            ...phoneKeywords,
          ].filter(Boolean),
        };
      }),
      invoiceId,
      invoiceNumber,
    );
    if (!allowInvoiceDiscovery) return existing;
    return [
      {
        value: CREATE_NEW_INVOICE_VALUE,
        label: t("accounting.dailyIncome.form.placeholders.createNewInvoice"),
        descriptionLines: [t("accounting.dailyIncome.form.placeholders.createNewInvoiceDescription")],
        keywords: ["new", "create", "nueva", "crear"],
      },
      ...existing,
    ];
  }, [allowInvoiceDiscovery, invoiceId, invoiceNumber, invoiceResults, t]);
  const needsExistingInvoice = ["PAYMENT", "DISCOUNT", "SURCHARGE"].includes(type);
  const isRegisterInvoice = type === "INITIAL-PAYMENT";
  const isInventoryChange = type === "INVENTORY";
  const needsAccount = ["EXPENSE", "SALES", "TRANSFER", "LOAN"].includes(type);
  const needsPaymentMethod = needsExistingInvoice || isRegisterInvoice || type === "SALES" || expensePaidByMethod;
  const showPaymentDetails = hasPaymentDetailsStep(type, amount);
  const needsSourceAccount = (type === "TRANSFER" || type === "EXPENSE" || type === "LOAN") && !expensePaidByMethod;
  const isInvoiceAdjustment = type === "DISCOUNT" || type === "SURCHARGE";
  const showExistingInvoiceDetails =
    ((showInvoiceDetails || allowInvoiceDiscovery) && type === "PAYMENT") || isInvoiceAdjustment;
  const autoGenerateInvoiceNumber = watch("autoGenerateInvoiceNumber");
  const duplicateDiscoveredInvoice = useMemo(() => {
    if (!creatingDiscoveredInvoice || autoGenerateInvoiceNumber) return null;
    const needle = (invoiceNumber ?? "").trim().toLowerCase();
    if (!needle) return null;
    return invoices.find((invoice) => invoice.invoiceNumber.trim().toLowerCase() === needle) ?? null;
  }, [autoGenerateInvoiceNumber, creatingDiscoveredInvoice, invoiceNumber, invoices]);

  function applyExistingInvoice(invoice: InvoicePaymentChoice) {
    setSelectedInvoiceCache(invoice);
    setInvoiceQuery("");
    // Set id + balance together before validating so a prior paid-off invoice cannot leave a stale error.
    clearErrors("invoiceId");
    setValue("transactionType", "PAYMENT", { shouldDirty: true });
    setValue("invoiceId", invoice.invoiceId, { shouldDirty: true });
    setValue("invoiceNumber", invoice.invoiceNumber, { shouldDirty: true });
    setValue("autoGenerateInvoiceNumber", undefined);
    setValue("invoiceBalance", getInvoiceBalanceAmount(invoice), { shouldDirty: true });
    setValue("invoiceCost", undefined);
    setValue("invoiceDiscount", undefined);
    setValue("includeSender", false);
    setValue("includeReceiver", false);
    setValue("senderId", undefined);
    setValue("receiverId", undefined);
    void trigger(["invoiceId", "invoiceBalance"]);
    // Flush before the wizard syncs type + resets from initialValues.
    onValuesChange?.(getValues());
    onTransactionTypeChange?.("PAYMENT");
  }

  function applyCreateNewInvoice() {
    setSelectedInvoiceCache(null);
    setInvoiceQuery("");
    clearErrors("invoiceId");
    setValue("transactionType", "INITIAL-PAYMENT", { shouldDirty: true });
    setValue("invoiceId", "", { shouldDirty: true });
    setValue("invoiceNumber", "", { shouldDirty: true });
    setValue("autoGenerateInvoiceNumber", true, { shouldDirty: true });
    setValue("invoiceBalance", undefined);
    setValue("amount", undefined, { shouldDirty: true });
    void trigger(["invoiceId", "invoiceBalance", "autoGenerateInvoiceNumber"]);
    onValuesChange?.(getValues());
    onTransactionTypeChange?.("INITIAL-PAYMENT");
  }

  const invoiceSelectRow = (
    details: React.ReactNode,
    stacked = false,
    { hideLabel = false }: { hideLabel?: boolean } = {},
  ) => (
    <div className={stacked ? "min-w-0 space-y-1" : INLINE_FIELD_ROW_CLASS_NAME}>
      {hideLabel ? null : (
        <RequiredLabel htmlFor="journal-invoice">{t("accounting.dailyIncome.form.fields.invoice")}</RequiredLabel>
      )}
      <SearchableSelect
        inlineOptionsLimit={
          invoiceSelectionLocked
            ? undefined
            : activeStep && !debouncedInvoiceQuery
              ? QUICK_SELECT_OPTIONS_LIMIT
              : undefined
        }
        id="journal-invoice"
        aria-label={hideLabel ? t("accounting.dailyIncome.form.fields.invoice") : undefined}
        aria-invalid={!selectedInvoicePaidOff && Boolean(errors.invoiceId)}
        required
        value={creatingDiscoveredInvoice ? CREATE_NEW_INVOICE_VALUE : (invoiceId ?? "")}
        disabled={invoiceSelectionLocked}
        clearable={false}
        onValueChange={(next) => {
          if (invoiceSelectionLocked) return;
          if (allowInvoiceDiscovery && next === CREATE_NEW_INVOICE_VALUE) {
            applyCreateNewInvoice();
            return;
          }
          const invoice = invoiceResults.find((item) => item.invoiceId === next)
            ?? invoices.find((item) => item.invoiceId === next)
            ?? (selectedInvoiceCache?.invoiceId === next ? selectedInvoiceCache : undefined);
          if (allowInvoiceDiscovery && invoice) {
            applyExistingInvoice(invoice);
            return;
          }
          setSelectedInvoiceCache(invoice ?? null);
          setInvoiceQuery("");
          // Avoid validating invoiceId against the previous balance (stale paid-off error).
          clearErrors("invoiceId");
          setValue("invoiceId", invoice?.invoiceId ?? "");
          setValue("invoiceNumber", invoice?.invoiceNumber ?? "");
          setValue(
            "invoiceBalance",
            invoice ? getInvoiceBalanceAmount(invoice) : undefined,
          );
          if (!invoice) {
            setValue("amount", undefined, { shouldDirty: true });
          }
          void trigger(["invoiceId", "invoiceBalance", "amount"]);
        }}
        onSearchChange={invoiceSelectionLocked ? undefined : setInvoiceQuery}
        manualFiltering={!invoiceSelectionLocked}
        loading={
          !invoiceSelectionLocked &&
          Boolean(debouncedInvoiceQuery) &&
          (paymentInvoice.isFetching || invoiceSearch.isFetching)
        }
        placeholder={t(
          allowInvoiceDiscovery
            ? "accounting.dailyIncome.form.placeholders.selectInvoiceMode"
            : "accounting.dailyIncome.form.placeholders.selectInvoice",
        )}
        searchPlaceholder={t(paymentReferenceLookup ? "accounting.dailyIncome.form.placeholders.exactInvoiceNumber" : "accounting.dailyIncome.form.placeholders.searchInvoices")}
        emptyMessage={
          allowInvoiceDiscovery
            ? t("accounting.dailyIncome.form.placeholders.createNewInvoice")
            : undefined
        }
        mobileSheet
        options={invoiceOptions}
      />
      <FieldMessage
        error={selectedInvoicePaidOff ? undefined : errors.invoiceId?.message}
        className="sm:col-start-2"
      />
      {paymentReferenceLookup && debouncedInvoiceQuery && paymentInvoice.data?.unavailable ? (
        <p role="status" className="text-sm text-muted-foreground">{t("accounting.dailyIncome.form.hints.paymentLookupUnavailable")}</p>
      ) : null}
      {paymentReferenceLookup && paymentInvoice.isError ? (
        <p role="alert" className="text-sm text-destructive">{normalizeDailyIncomeJournalError(paymentInvoice.error)}</p>
      ) : null}
      {selectedInvoicePaidOff ? (
        <FormFooterNoticeMessage
          tone="error"
          className="sm:col-start-2"
          message={t("accounting.dailyIncome.form.validation.invoicePaidOff")}
        />
      ) : null}
      {details ? <div className="min-w-0 sm:col-start-2">{details}</div> : null}
    </div>
  );

  function renderAmountField(labelKey = "accounting.dailyIncome.form.fields.amount", inline = false, emphasized = false) {
    return (
      <div className={inline ? "space-y-1" : "space-y-2"}>
        <div className={inline ? "flex items-center justify-between gap-4" : "space-y-2"}>
          <RequiredLabel htmlFor="journal-amount">{t(labelKey)}</RequiredLabel>
          <Input
            id="journal-amount"
            type="number"
            min="0.01"
            step="0.01"
            placeholder={t("accounting.dailyIncome.form.placeholders.amount")}
            className={cn((inline || emphasized) && RIGHT_ALIGNED_AMOUNT_INPUT_CLASS_NAME, emphasized && "h-11 w-full text-lg font-semibold md:text-lg")}
            aria-invalid={Boolean(errors.amount)}
            aria-describedby={emphasized && errors.amount ? "journal-payment-amount-error" : undefined}
            {...register("amount", { setValueAs: moneyFormSetValueAs })}
          />
        </div>
        {errors.amount ? (
          <div id={emphasized ? "journal-payment-amount-error" : undefined}>
            <FieldMessage error={errors.amount.message} className={inline ? "justify-end" : undefined} />
          </div>
        ) : null}
      </div>
    );
  }

  function renderInvoiceAdjustmentAmountField(kind: InvoiceAdjustmentKind, stacked = false) {
    const isDiscount = kind === "DISCOUNT";
    const baseBalance = isDiscount
      ? getDiscountableBalance(invoiceBalance, invoiceId, originalDiscount)
      : getSurchargeBaseBalance(invoiceBalance, invoiceId, originalSurcharge);
    const invoiceTotal = selectedInvoice ? getInvoiceTotal(selectedInvoice) : undefined;
    const balanceAfter = baseBalance == null
      ? null
      : isDiscount
        ? getBalanceAfterDiscount(baseBalance, amount)
        : getBalanceAfterSurcharge(baseBalance, amount);
    const hint = baseBalance == null
      ? t("accounting.dailyIncome.form.adjustmentPresets.selectInvoiceFirst")
      : isDiscount && baseBalance <= 0
        ? t("accounting.dailyIncome.form.adjustmentPresets.noBalance")
        : undefined;
    const error = errors.amount?.message
      ?? (isDiscount && balanceAfter != null && balanceAfter < 0 ? t("accounting.dailyIncome.form.validation.discountExceedsBalance") : undefined);
    const maxAmount = isDiscount ? baseBalance : undefined;
    const presets = (
      <InvoiceAdjustmentPresetButtons
        key={kind}
        kind={kind}
        inline={!stacked}
        total={invoiceTotal}
        maxAmount={maxAmount}
        amount={amount}
        onSelectAmount={(next) => setValue("amount", next, { shouldDirty: true, shouldValidate: true })}
        onCustomAmount={() => {
          const input = formRef.current?.querySelector<HTMLInputElement>("#journal-amount");
          input?.focus();
          input?.select();
        }}
      />
    );
    if (stacked) {
      return renderInvoiceAmountRow(
        isDiscount
          ? "accounting.dailyIncome.form.fields.discountAmount"
          : "accounting.dailyIncome.form.fields.surchargeAmount",
        {
          error,
          hint,
          maxAmount,
          preview: { previousBalance: baseBalance ?? null, newBalance: balanceAfter },
          feedbackId: "journal-adjustment-amount-feedback",
          leading: presets,
        },
      );
    }
    return (
      <div className="space-y-4">
        <div>{presets}</div>
        <div className={INLINE_FIELD_ROW_CLASS_NAME}>
          <RequiredLabel htmlFor="journal-amount">{t("accounting.dailyIncome.form.fields.amount")}</RequiredLabel>
          <Input
            id="journal-amount"
            type="number"
            min="0.01"
            step="0.01"
            max={maxAmount != null && maxAmount > 0 ? maxAmount : undefined}
            placeholder={t("accounting.dailyIncome.form.placeholders.amount")}
            aria-invalid={Boolean(error)}
            aria-describedby="journal-adjustment-amount-feedback"
            className={cn(RIGHT_ALIGNED_AMOUNT_INPUT_CLASS_NAME, "max-sm:w-full sm:justify-self-end")}
            {...register("amount", { setValueAs: moneyFormSetValueAs })}
          />
          <div id="journal-adjustment-amount-feedback" className="sm:col-start-2">
            <FieldMessage error={error} hint={hint} className="justify-end text-right" />
          </div>
        </div>
      </div>
    );
  }
  const amountField = type === "DISCOUNT" || type === "SURCHARGE" ? renderInvoiceAdjustmentAmountField(type) : renderAmountField();
  const descriptionField = (
    <div className="space-y-2">
      <Label htmlFor="journal-description">{t("accounting.dailyIncome.form.fields.notes")}</Label>
      <textarea
        id="journal-description"
        rows={3}
        placeholder={t("accounting.dailyIncome.form.placeholders.enterDescription")}
        className={cn(selectClassName, "h-auto py-2 bg-card")}
        {...register("description")}
      />
      <FieldMessage error={errors.description?.message} />
    </div>
  );

  function invoiceDetailsCard(showParties: boolean, showAmounts: boolean) {
    if (!selectedInvoice) return null;
    const detail = (label: string, value: React.ReactNode, className?: string, id?: string) => (
      <div className={cn("min-w-0", showAmounts && showParties && "col-span-2")}>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p id={id} className={cn("truncate font-medium", className)}>{value}</p>
      </div>
    );
    const amountDetail = (label: string, amount: number, className?: string) => (
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={cn("font-medium tabular-nums", className)}>{formatAccountingMoney(amount)}</p>
      </div>
    );
    return (
      <div className={cn("flex flex-wrap items-start gap-x-6 gap-y-2 rounded-md bg-muted/70 px-3 py-2.5 text-sm", showAmounts && "justify-between")}>
        {showParties && "sender" in selectedInvoice ? (
          <>
            {detail(t("accounting.dailyIncome.form.fields.senderClient"), selectedInvoice.sender?.name || t("common.empty.dash"), undefined, "journal-invoice-sender")}
            {detail(t("accounting.dailyIncome.form.fields.receiverClient"), getInvoicePrimaryReceiver(selectedInvoice)?.name || t("common.empty.dash"), undefined, "journal-invoice-receiver")}
          </>
        ) : null}
        {showAmounts ? (
          <>
            {amountDetail(t("accounting.dailyIncome.form.invoiceSummary.total"), getInvoiceTotal(selectedInvoice))}
            {amountDetail(t("accounting.dailyIncome.form.invoiceSummary.surcharge"), getInvoiceSurcharge(selectedInvoice))}
            {amountDetail(t("accounting.dailyIncome.form.invoiceSummary.discount"), selectedInvoice.discount)}
            {amountDetail(t("accounting.dailyIncome.form.invoiceSummary.paid"), selectedInvoice.amountPaid)}
            {amountDetail(t("accounting.dailyIncome.form.invoiceSummary.balance"), getInvoiceBalanceAmount(selectedInvoice), getInvoiceBalanceTextClassName(getInvoiceBalanceAmount(selectedInvoice)))}
          </>
        ) : null}
      </div>
    );
  }

  function invoiceTextRow(
    id: string,
    label: string,
    value: string | null | undefined,
    { align = "start" }: { align?: "start" | "end" | "center" } = {},
  ) {
    return (
      <div className={cn(
        "min-w-0 space-y-1",
        align === "end" && "sm:text-right",
        align === "center" && "sm:text-center",
      )}>
        <dt className={invoiceDetailLabelClassName}>{label}</dt>
        <dd id={id} className={invoiceDetailValueClassName}>{value || t("common.empty.dash")}</dd>
      </div>
    );
  }

  function invoiceSummaryRow(id: string, label: string, amount: number | null | undefined, isBalance = false) {
    return (
      <div className="min-w-0 space-y-1">
        <dt className={invoiceDetailLabelClassName}>{label}</dt>
        <dd
          id={id}
          className={cn(
            invoiceDetailMoneyClassName,
            isBalance && getInvoiceBalanceTextClassName(amount),
          )}
        >
          {amount == null ? t("common.empty.dash") : formatAccountingMoney(amount)}
        </dd>
      </div>
    );
  }

  function renderInvoiceAmountRow(labelKey: string, options: {
    error?: string;
    hint?: string;
    maxAmount?: number;
    feedbackId?: string;
    preview?: { previousBalance: number | null; newBalance: number | null };
    /** Rendered above the amount (e.g. discount / surcharge presets). */
    leading?: React.ReactNode;
  } = {}) {
    const { error, hint, maxAmount, feedbackId = "journal-payment-amount-error", leading } = options;
    const preview = options.preview ?? getInvoicePaymentBalancePreview(
      selectedInvoice ? getInvoiceBalanceAmount(selectedInvoice) : null,
      amount,
      invoiceId,
      originalPayment,
    );
    const fullBalance = type === "PAYMENT" && preview.previousBalance != null && preview.previousBalance > 0 ? preview.previousBalance : null;
    const fullBalanceActive = fullBalance != null && isSameMoneyAmount(fullBalance, amount);
    // Wizard footer already surfaces field errors — keep aria-invalid, skip the inline duplicate.
    const showInlineError = Boolean(error) && !activeStep;
    const paymentStripValueClassName = "flex min-h-9 items-center text-2xl font-semibold tracking-tight tabular-nums";
    return (
      <div className="space-y-3 border-t border-border bg-muted/35 px-5 py-3">
        {leading ? <div className="min-w-0">{leading}</div> : null}
        <div className="space-y-2">
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,1.35fr)_minmax(0,1fr)] sm:items-start sm:gap-3">
            <div className="min-w-0 space-y-1">
              <p className={invoiceDetailLabelClassName}>{t("accounting.dailyIncome.form.invoiceSummary.balance")}</p>
              <p
                id="journal-invoice-balance"
                className={cn(paymentStripValueClassName, getInvoiceBalanceTextClassName(preview.previousBalance))}
              >
                {preview.previousBalance == null ? t("common.empty.dash") : formatAccountingMoney(preview.previousBalance)}
              </p>
            </div>
            <div className="min-w-0 space-y-1">
              <label
                htmlFor="journal-amount"
                className={cn(invoiceDetailLabelClassName, "!text-xs !font-medium !leading-4 !text-muted-foreground")}
              >
                {t(labelKey)}
                <span className="text-destructive"> *</span>
              </label>
              <Input
                id="journal-amount"
                type="number"
                min="0.01"
                step="0.01"
                max={maxAmount != null && maxAmount > 0 ? maxAmount : undefined}
                placeholder={t("accounting.dailyIncome.form.placeholders.amount")}
                aria-invalid={Boolean(error)}
                aria-describedby={showInlineError || hint ? feedbackId : undefined}
                className={cn(RIGHT_ALIGNED_AMOUNT_INPUT_CLASS_NAME, "h-9 w-full")}
                {...register("amount", { setValueAs: moneyFormSetValueAs })}
              />
              {showInlineError || hint ? (
                <div id={feedbackId} className="min-w-0">
                  <FieldMessage error={showInlineError ? error : undefined} hint={hint} />
                </div>
              ) : null}
            </div>
            <div className="min-w-0 space-y-1 sm:text-right">
              <p className={invoiceDetailLabelClassName}>{t("accounting.dailyIncome.form.invoiceSummary.newBalance")}</p>
              <p
                id="journal-invoice-new-balance"
                className={cn(paymentStripValueClassName, "text-emerald-700 sm:justify-end dark:text-emerald-400")}
              >
                {preview.newBalance == null ? t("common.empty.dash") : formatAccountingMoney(preview.newBalance)}
              </p>
            </div>
          </div>
          {fullBalance != null ? (
            <div className="grid min-w-0 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,1.35fr)_minmax(0,1fr)] sm:gap-3">
              <div className="hidden sm:block" aria-hidden="true" />
              <Button
                type="button"
                size="sm"
                variant={fullBalanceActive ? "default" : "outline"}
                aria-pressed={fullBalanceActive}
                className="h-8 w-full tabular-nums"
                onClick={() => setValue("amount", fullBalance, { shouldDirty: true, shouldValidate: true })}
              >
                {t("accounting.dailyIncome.wizard.quickFlow.fullBalance", { amount: formatAccountingMoney(fullBalance) })}
              </Button>
            </div>
          ) : null}
          {type === "PAYMENT" && paymentMethodName && !isCashPaymentMethod(paymentMethodName) && !clearPaymentOnSave ? (
            <p className="text-xs leading-4 text-muted-foreground">{t("accounting.dailyIncome.form.hints.balanceAfterClearance")}</p>
          ) : null}
        </div>
      </div>
    );
  }

  useEffect(() => {
    if (!needsPaymentMethod || paymentMethods.length === 0) return;
    if (!showPaymentDetails) {
      const cash = findCashPaymentMethod(paymentMethods);
      if (!cash || (cash.id === paymentMethodId && cash.name === paymentMethodName)) return;
      setValue("paymentMethodId", cash.id, { shouldValidate: true });
      setValue("paymentMethodName", cash.name, { shouldValidate: true });
      return;
    }
    const matched = matchPaymentMethod(paymentMethods, paymentMethodId, paymentMethodName);
    if (matched) {
      if (matched.id === paymentMethodId && matched.name === paymentMethodName) return;
      setValue("paymentMethodId", matched.id, { shouldValidate: true });
      setValue("paymentMethodName", matched.name, { shouldValidate: true });
      return;
    }
    if (paymentMethodId || paymentMethodName?.trim()) return;
    const cash = findCashPaymentMethod(paymentMethods);
    if (!cash) return;
    setValue("paymentMethodId", cash.id, { shouldValidate: true });
    setValue("paymentMethodName", cash.name, { shouldValidate: true });
  }, [needsPaymentMethod, paymentMethodId, paymentMethodName, paymentMethods, setValue, showPaymentDetails]);

  useEffect(() => {
    if (type !== "EXPENSE" || expensePaidByMethod || expenseSourceAccounts.length === 0) return;
    if (sourceAccountDefaultCleared) return;
    if (sourceAccountId) return;

    const account = expenseSourceAccounts.find(isCashAccount) ?? expenseSourceAccounts[0];
    setValue("sourceAccountId", account.id, { shouldValidate: true });
    setValue("sourceAccountName", account.displayName);
    setValue("sourceAccountType", account.type);
  }, [expensePaidByMethod, expenseSourceAccounts, setValue, sourceAccountDefaultCleared, sourceAccountId, type]);

  useEffect(() => {
    if (!showPaymentDetails || moneyAccountId) return;
    const account = needsBankAccount
      ? resolveDefaultBankAccount(bankAccounts)
      : showCashAccount
        ? findDefaultCashAccount(cashAccounts)
        : undefined;
    if (account) applyMoneyAccount(setValue, moneyAccountTarget, account);
  }, [bankAccounts, cashAccounts, moneyAccountId, moneyAccountTarget, needsBankAccount, setValue, showCashAccount, showPaymentDetails]);

  function changePaymentMethod(method: AccountingLookup | undefined) {
    if (isBankTransaction({ transactionType: type, paymentMethodName }) || isBankTransaction({ transactionType: type, paymentMethodName: method?.name })) {
      setValue("autoClear", false, { shouldDirty: true });
      setValue("clearPaymentOnSave", false, { shouldDirty: true });
    }
    // Do not validate yet — bank-account required should wait for Next / submit.
    setValue("paymentMethodId", method?.id, { shouldDirty: true });
    setValue("paymentMethodName", method?.name ?? "", { shouldDirty: true });
    const nextNeedsBank = requiresBankAccountSelection(type, method?.name);
    if (expensePaidByMethod) {
      if (shouldClearMoneyAccount(nextNeedsBank, sourceAccountType)) applyMoneyAccount(setValue, "sourceAccount", undefined);
    } else if (!nextNeedsBank || paymentAccountType !== "BANK") {
      setValue("paymentAccountId", undefined, { shouldDirty: true });
      setValue("paymentAccountName", undefined, { shouldDirty: true });
      setValue("paymentAccountType", undefined, { shouldDirty: true });
    }
    if (isCheckPaymentMethod(method?.name) || isCashPaymentMethod(method?.name)) {
      setValue("externalReferenceNumber", "", { shouldDirty: true });
    }
    if (!isCheckPaymentMethod(method?.name)) {
      setValue("checkNumber", undefined, { shouldDirty: true });
    }
    clearErrors(["paymentAccountId", "sourceAccountId", "checkNumber"]);
  }

  async function submitEntry(values: DailyIncomeJournalValues) {
    try {
      await onSubmit(values);
    } catch (error) {
      if (!isCloseoutRequired(error)) throw error;
      setPendingCloseoutValues(structuredClone(values));
    }
  }
  const submitTransaction = handleSubmit(async (values) => {
    if (values.transactionType === "INVENTORY") {
      const item = values.inventoryItemName?.trim() || values.inventoryItemId || "";
      const quantity = values.inventoryQuantity ?? 0;
      const autoDescription =
        values.inventoryDirection === "received"
          ? values.inventorySupplierName?.trim()
            ? t("accounting.dailyIncome.form.inventory.receivedDescription", {
              item,
              quantity,
              supplier: values.inventorySupplierName.trim(),
            })
            : t("accounting.dailyIncome.form.inventory.receivedDescriptionNoSupplier", { item, quantity })
          : t("accounting.dailyIncome.form.inventory.dispatchedDescription", { item, quantity });
      const finalized = finalizeInventoryChangeJournal(
        { ...values, description: values.description.trim() || autoDescription },
        { accounts, paymentMethods },
      );
      await submitEntry(finalized);
      await queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all });
      return;
    }
    await submitEntry(values);
  }, (validationErrors) => {
    const field = Object.keys(validationErrors)[0];
    if (field) {
      setInvalidField(field);
      if (!quickEntry) onStepChange?.(getTransactionFieldStep(field, type));
    }
  });

  const referenceFields = (
    <TransactionReferenceNumberFields
      mode={isFixedCashTransactionType(type) ? "system" : refNumberMode}
      disabled={isFixedCashTransactionType(type)}
      refNumberRegister={register("refNumber")}
      error={errors.refNumber?.message}
      onModeChange={(mode: DailyIncomeRefNumberMode) => {
        setValue("refNumberMode", mode, { shouldValidate: true });
        if (mode === "system") setValue("refNumber", "", { shouldValidate: true });
      }}
    />
  );

  const assignmentSection = (
    <FormSection
      className={activeStep && activeStep !== "assignment" ? "hidden" : undefined}
      variant={activeStep ? "plain" : "card"}
      title={activeStep ? undefined : t("accounting.dailyIncome.form.sections.assignment")}
    >
      <TransactionAssigneeSelect
        canAssignResponsibility={responsibility.canAssign}
        ownEmployeeId={responsibility.ownEmployee?.id}
        readOnly={editing && !responsibility.canAssign}
        inlineOptionsLimit={activeStep ? QUICK_SELECT_OPTIONS_LIMIT : undefined}
        guided={Boolean(activeStep)}
        singleColumn
        employees={employees}
        dailyRoutes={dailyRoutes}
        statementBranchId={statementBranchId}
        employeeId={employeeId}
        employeeName={employeeName}
        routeId={routeId}
        routeName={routeName}
        supervisorId={supervisorId}
        supervisorName={supervisorName}
        assigneeSource={assigneeSource}
        error={errors.employeeId?.message ?? errors.routeId?.message}
        supervisorError={errors.supervisorId?.message}
        setValue={setValue}
        onAddEmployee={assigneeEntityActions.onAddEmployee}
        onEditEmployee={assigneeEntityActions.onEditEmployee}
        onAddRoute={assigneeEntityActions.onAddRoute}
        onEditRoute={assigneeEntityActions.onEditRoute}
        onAssigneeComplete={continueAfterAssignee}
      />
      {assigneeEntityActions.entityDialogs}
    </FormSection>
  );

  const cashAccountField = showCashAccount ? (
    <PaymentAccountSelect
      inlineOptionsLimit={activeStep ? QUICK_SELECT_OPTIONS_LIMIT : undefined}
      id={expensePaidByMethod ? "journal-source" : "journal-cash-account"}
      kind="cash"
      accounts={cashAccounts}
      pathSource={accounts}
      value={moneyAccountId}
      valueName={moneyAccountName}
      label={expensePaidByMethod ? t("accounting.dailyIncome.form.fields.expenseCashAccount") : undefined}
      required={expensePaidByMethod}
      error={expensePaidByMethod ? errors.sourceAccountId?.message : undefined}
      hint={expensePaidByMethod ? null : t("accounting.dailyIncome.form.hints.cashAccount")}
      onChange={(account) => applyMoneyAccount(setValue, moneyAccountTarget, account)}
    />
  ) : null;

  const paymentSection = showPaymentDetails ? (
    <FormSection className={activeStep && activeStep !== "payment" ? "hidden" : undefined} variant={activeStep ? "plain" : "card"} title={activeStep ? undefined : t("accounting.dailyIncome.form.sections.paymentDetails")}>
      <div className="grid gap-4 sm:grid-cols-2">
        <PaymentChannelFields
          inlineOptionsLimit={activeStep ? QUICK_SELECT_OPTIONS_LIMIT : undefined}
          guided={Boolean(activeStep)}
          paymentMethods={paymentMethods}
          paymentMethodId={paymentMethodId}
          paymentMethodName={paymentMethodName}
          required={needsPaymentMethod}
          error={errors.paymentMethodId?.message}
          cashField={needsBankAccount ? null : cashAccountField}
          onMethodChange={changePaymentMethod}
        />

        {needsBankAccount ? (
          <PaymentAccountSelect
            inlineOptionsLimit={activeStep ? QUICK_SELECT_OPTIONS_LIMIT : undefined}
            id={expensePaidByMethod ? "journal-source" : "journal-bank-account"}
            kind="bank"
            className="space-y-2 min-w-0 sm:col-start-1"
            accounts={selectableBankAccounts}
            pathSource={bankAccounts}
            value={moneyAccountId}
            valueName={moneyAccountName}
            label={expensePaidByMethod ? t("accounting.dailyIncome.form.fields.expenseBankAccount") : undefined}
            required
            error={expensePaidByMethod ? errors.sourceAccountId?.message : errors.paymentAccountId?.message}
            onChange={(account) => {
              applyMoneyAccount(setValue, moneyAccountTarget, account);
              if (isBankTransaction({ transactionType: type, paymentMethodName })) {
                setValue("autoClear", false, { shouldDirty: true });
                setValue("clearPaymentOnSave", false, { shouldDirty: true });
              }
            }}
          />
        ) : null}

        {isCheck ? (
          <div className="space-y-2 min-w-0">
            <FieldLabelRow>
              <RequiredLabel htmlFor="journal-check-number">
                {t("accounting.dailyIncome.form.fields.checkNumber")}
              </RequiredLabel>
            </FieldLabelRow>
            <Input
              id="journal-check-number"
              placeholder={t("accounting.dailyIncome.form.placeholders.enterCheckNumber")}
              autoComplete="off"
              {...register("checkNumber")}
            />
            <FieldMessage error={errors.checkNumber?.message} hint={t("accounting.dailyIncome.form.fields.checkNumberHint")} />
          </div>
        ) : null}

        {!isCheck && !isCashPaymentMethod(paymentMethodName) ? <div className="space-y-2 min-w-0">
          <FieldLabelRow>
            <Label htmlFor="journal-external-reference">{t("accounting.dailyIncome.form.fields.externalReferenceNumber")}</Label>
          </FieldLabelRow>
          <Input
            id="journal-external-reference"
            autoComplete="off"
            placeholder={t("accounting.dailyIncome.form.placeholders.externalReferenceNumber")}
            {...register("externalReferenceNumber")}
          />
          <FieldMessage hint={t("accounting.dailyIncome.form.fields.externalReferenceHint")} />
        </div> : null}

        {allowAutoClear ? (
          <PaymentAutoClearField
            transactionType={type}
            amount={amount}
            paymentMethodName={paymentMethodName}
            paymentClearanceChecked={Boolean(clearPaymentOnSave)}
            onPaymentClearanceCheckedChange={(checked) => setValue("clearPaymentOnSave", checked, { shouldDirty: true })}
            checked={Boolean(autoClear)}
            onCheckedChange={(checked) => setValue("autoClear", checked, { shouldDirty: true })}
          />
        ) : null}
      </div>
    </FormSection>
  ) : null;

  return (
    <>
    {summaryContainer ? createPortal(
      <TransactionReview
        values={watch()}
        compact
        currency={summaryCurrency}
        originalAdjustment={type === "DISCOUNT" ? originalDiscount : type === "SURCHARGE" ? originalSurcharge : type === "PAYMENT" ? originalPayment : undefined}
      />,
      summaryContainer,
    ) : null}
    <form
      id={formId}
      ref={formRef}
      noValidate
      data-form-autofocus={skipStepAutofocus ? "off" : undefined}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!quickEntry && activeStep && activeStep !== "review") {
          // An auto-advance and an Enter/Next submit can overlap; only one may leave the step.
          if (advancingStepRef.current === activeStep) return;
          advancingStepRef.current = activeStep;
          const fields = getTransactionStepFields(activeStep, type);
          const valid = await trigger(fields, { shouldFocus: true });
          if (valid) {
            setStepError(null);
            onContinue?.();
          } else {
            advancingStepRef.current = null;
            setInvalidField(fields.find((field) => getFieldState(field).error) ?? null);
            const firstError = fields.map((field) => getFieldState(field).error).find(Boolean);
            setStepError(firstError?.message ?? null);
          }
          return;
        }
        if (savingRef.current) return;
        savingRef.current = true;
        try {
          await submitTransaction(event);
        } finally {
          savingRef.current = false;
        }
      }}
      onKeyDown={handleEnterNavigation}
      className={cn("flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden", isPhone && "bg-background")}
    >
      {showSectionNavigation ? (
        <TransactionSectionNavigation
          formRef={formRef}
          title={t(`accounting.dailyIncome.wizard.typeSelector.options.${transactionType}`)}
          onBack={onChangeType}
          backDisabled={changeTypeDisabled}
        />
      ) : null}
      <FormBody
        workflow={!isPhone && activeStep !== "review"}
        className={cn(
          activeStep && "[&_[data-form-section]>div>div>h3]:normal-case [&_[data-form-section]>div>div>h3]:tracking-normal [&_[data-form-section]>div>div>h3]:text-sm [&_[data-form-section]_label]:text-sm [&_[data-form-section]_label]:text-foreground",
          activeStep && "bg-muted/35",
          activeStep && !isPhone && "lg:p-8",
          isPhone &&
          "space-y-5 overflow-x-hidden bg-muted/35 px-4 py-5 [&_input:not([role=combobox])]:h-12 [&_input:not([role=combobox])]:rounded-xl [&_input:not([role=combobox])]:text-base [&_[data-slot=searchable-select-trigger]]:h-12 [&_[data-slot=searchable-select-trigger]]:min-h-12 [&_[data-slot=searchable-select-trigger]]:rounded-xl [&_[data-slot=searchable-select-trigger]]:text-base [&_label]:text-base [&_textarea]:min-h-28 [&_textarea]:rounded-xl [&_textarea]:text-base",
        )}
      >
        <div
          className={cn(
            activeStep === "assignment" || activeStep === "payment" || activeStep === "references"
              ? "space-y-5 rounded-xl border border-border bg-card p-5 shadow-sm"
              : activeStep === "amounts" && showExistingInvoiceDetails
                ? "space-y-5 overflow-hidden rounded-xl border border-border bg-card px-5 pb-0 pt-5 shadow-sm"
                : "contents",
          )}
        >
        {activeStep ? (
          <header className={cn(
            "max-w-2xl space-y-2",
            !(
              activeStep === "assignment"
              || activeStep === "payment"
              || activeStep === "references"
              || (activeStep === "amounts" && showExistingInvoiceDetails)
            ) && "mb-2 sm:mb-4",
          )}>
            <div className={cn("flex min-w-0 items-center gap-1", onStepBack && "-ml-2")}>
              {onStepBack ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("common.actions.previous")}
                  disabled={stepBackDisabled}
                  onClick={onStepBack}
                >
                  <ArrowLeft className="size-4" />
                </Button>
              ) : null}
              <h2
                data-step-heading
                tabIndex={-1}
                className="text-2xl font-semibold tracking-tight outline-none"
              >
                {t(getTransactionStepLabelKey(activeStep, type))}
              </h2>
            </div>
            {t(getTransactionStepHintKey(activeStep, type)) ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t(getTransactionStepHintKey(activeStep, type))}
              </p>
            ) : null}
          </header>
        ) : null}
        {stepError && !onStepErrorChange ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{stepError}</p> : null}
        {showTypeSummary && isPhone ? (
          <div className="space-y-1">
            <h2 className="text-3xl font-bold tracking-normal text-foreground">{typeOption.label}</h2>
            <p className="text-base text-muted-foreground">{typeOption.description}</p>
          </div>
        ) : showTypeSummary ? (
          <TransactionTypeSummary type={transactionType} />
        ) : null}

        {activeStep === "review" ? (
          <TransactionReview
            values={watch()}
            onEdit={onStepChange}
            originalAdjustment={type === "DISCOUNT" ? originalDiscount : type === "SURCHARGE" ? originalSurcharge : type === "PAYMENT" ? originalPayment : undefined}
          />
        ) : null}
        {isRegisterInvoice ? (
          <>
            {allowInvoiceDiscovery && (!activeStep || activeStep === "amounts") ? (
              <FormSection
                className={cn(activeStep && activeStep !== "amounts" && "hidden")}
                variant={activeStep ? "plain" : "card"}
                title={activeStep ? undefined : t("accounting.dailyIncome.form.sections.invoiceDetails")}
              >
                {invoiceSelectRow(null, true)}
                {duplicateDiscoveredInvoice ? (
                  <FormFooterNoticeMessage
                    tone="warning"
                    className="mt-3"
                    message={t("accounting.dailyIncome.form.placeholders.invoiceAlreadyExists", {
                      number: duplicateDiscoveredInvoice.invoiceNumber,
                    })}
                    action={
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => applyExistingInvoice(duplicateDiscoveredInvoice)}
                      >
                        {t("accounting.dailyIncome.form.placeholders.useExistingInvoice")}
                      </Button>
                    }
                  />
                ) : null}
              </FormSection>
            ) : null}
            <RegisterInvoiceTransactionFields
              grouped
              guided
              manualInvoiceTotals
              quickEntry={quickEntry}
              activeStep={activeStep}
              employees={employees}
              dailyRoutes={dailyRoutes}
              statementBranchId={statementBranchId}
              allowDailyRoute
              allowAutoClear={allowAutoClear}
              accounts={accounts}
              bankAccounts={bankAccounts}
              paymentMethods={paymentMethods}
              errors={errors}
              register={register}
              setValue={setValue}
              watch={watch}
              trigger={trigger}
              clearErrors={clearErrors}
              onAddEmployee={assigneeEntityActions.onAddEmployee}
              onEditEmployee={assigneeEntityActions.onEditEmployee}
              onAddRoute={assigneeEntityActions.onAddRoute}
              onEditRoute={assigneeEntityActions.onEditRoute}
              onAssigneeComplete={continueAfterAssignee}
            />
            {assigneeEntityActions.entityDialogs}
          </>
        ) : isInventoryChange ? (
          <RegisterInventoryChangeFields
            activeStep={activeStep}
            dailyRoutes={dailyRoutes}
            statementDate={statementDate}
            statementBranchId={statementBranchId}
            allowAutoReconcile={allowAutoClear}
            errors={errors}
            setValue={setValue}
            watch={watch}
          />
        ) : (
          <div className={cn("space-y-5", activeStep === "references" && "hidden")}>
            {assignmentSection}
            {activeStep ? null : paymentSection}
            {showExistingInvoiceDetails ? (
              <FormSection className={cn("[&_label]:min-h-0 [&_label]:text-xs [&_label]:font-medium [&_label]:leading-4 [&_label]:text-muted-foreground", !activeStep && "p-4", activeStep && activeStep !== "amounts" && "hidden")} variant={activeStep ? "plain" : "card"} title={activeStep ? undefined : t("accounting.dailyIncome.form.sections.invoiceDetails")}>
                <div className="@container">
                  {selectedInvoice ? (
                    <div className={cn(
                      "min-w-0 overflow-hidden",
                      activeStep
                        ? "-mx-5"
                        : "rounded-xl border border-border bg-card shadow-xs",
                    )}>
                      <dl className={cn(
                        "grid min-w-0 gap-x-8 gap-y-3",
                        activeStep ? "px-5 pb-4 pt-0" : "px-4 py-4",
                        "sender" in selectedInvoice ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1",
                      )}>
                        {invoiceTextRow(
                          "journal-invoice-number",
                          t("accounting.dailyIncome.form.fields.invoice"),
                          selectedInvoice.invoiceNumber || invoiceNumber,
                        )}
                        {"sender" in selectedInvoice ? (
                          <>
                            {invoiceTextRow(
                              "journal-invoice-sender",
                              t("accounting.dailyIncome.form.fields.senderClient"),
                              selectedInvoice?.sender?.name,
                            )}
                            {invoiceTextRow(
                              "journal-invoice-receiver",
                              t("accounting.dailyIncome.form.fields.receiverClient"),
                              selectedInvoice ? getInvoicePrimaryReceiver(selectedInvoice)?.name : null,
                            )}
                          </>
                        ) : null}
                      </dl>
                      {selectedInvoicePaidOff ? (
                        <div className="border-t border-border px-5 py-3">
                          <FormFooterNoticeMessage
                            tone="error"
                            message={t("accounting.dailyIncome.form.validation.invoicePaidOff")}
                          />
                        </div>
                      ) : null}
                      <dl className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3 border-y border-border bg-muted/35 px-5 py-3 tabular-nums">
                        {invoiceTextRow("journal-invoice-total", t("accounting.dailyIncome.form.sections.invoiceAmount"), selectedInvoice ? formatAccountingMoney(getInvoiceTotal(selectedInvoice)) : null)}
                        {invoiceSummaryRow("journal-invoice-surcharge", t("accounting.dailyIncome.form.invoiceSummary.surcharge"), selectedInvoice ? getInvoiceSurcharge(selectedInvoice) : 0)}
                        {invoiceSummaryRow("journal-invoice-discount", t("accounting.dailyIncome.form.invoiceSummary.discount"), selectedInvoice?.discount ?? null)}
                        {invoiceSummaryRow("journal-invoice-paid", t("accounting.dailyIncome.form.invoiceSummary.paid"), selectedInvoice?.amountPaid ?? null)}
                        {invoiceSummaryRow(
                          "journal-invoice-current-balance",
                          t("accounting.dailyIncome.form.invoiceSummary.balance"),
                          selectedInvoice ? getInvoiceBalanceAmount(selectedInvoice) : null,
                          true,
                        )}
                      </dl>
                      {selectedInvoicePaidOff ? null : isInvoiceAdjustment
                        ? renderInvoiceAdjustmentAmountField(type, true)
                        : renderInvoiceAmountRow("accounting.dailyIncome.form.fields.paymentAmount", { error: errors.amount?.message })}
                    </div>
                  ) : (
                    invoiceSelectRow(null, true)
                  )}
                </div>
              </FormSection>
            ) : (
            <FormSection
              className={activeStep && activeStep !== "amounts" ? "hidden" : undefined}
              variant="card"
              title={t(needsExistingInvoice ? "accounting.dailyIncome.form.sections.invoiceDetails" : isTransfer ? "accounting.dailyIncome.form.sections.transferDetails" : "accounting.dailyIncome.form.sections.amounts")}
              action={
                canViewChartAccounts && (needsAccount || needsSourceAccount || isTransfer) ? (
                  <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs font-medium">
                    <Link href="/accounting/accounts">{t("accounting.dailyIncome.form.actions.manageAccounts")}</Link>
                  </Button>
                ) : undefined
              }
            >
              {isTransfer ? (
                <div className="grid gap-4">
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-start sm:gap-3">
                    <HierarchicalAccountSelect
                      inlineOptionsLimit={activeStep ? QUICK_SELECT_OPTIONS_LIMIT : undefined}
                      id="journal-source"
                      accounts={transferAccounts}
                      roots={transferRoots}
                      excludeIds={accountId != null ? [accountId] : []}
                      value={sourceAccountId}
                      valueName={sourceAccountName}
                      label={t("accounting.dailyIncome.form.fields.transferFrom")}
                      required
                      error={errors.sourceAccountId?.message}
                      hint={t("accounting.dailyIncome.form.hints.transferFrom")}
                      placeholder={t("accounting.dailyIncome.form.placeholders.selectTransferFrom")}
                      searchPlaceholder={t("accounting.dailyIncome.form.placeholders.searchAccounts")}
                      remoteSearch
                      onChange={(account) => {
                        setValue("sourceAccountId", account?.id, { shouldValidate: true });
                        setValue("sourceAccountName", account?.displayName ?? "");
                        setValue("sourceAccountType", account?.type);
                      }}
                    />
                    <span aria-hidden="true" className="flex justify-center text-muted-foreground sm:mt-8">
                      <ArrowDown className="size-4 sm:hidden" />
                      <ArrowRight className="hidden size-4 sm:block" />
                    </span>
                    <HierarchicalAccountSelect
                      inlineOptionsLimit={activeStep ? QUICK_SELECT_OPTIONS_LIMIT : undefined}
                      id="journal-account"
                      accounts={transferAccounts}
                      roots={transferRoots}
                      excludeIds={sourceAccountId != null ? [sourceAccountId] : []}
                      value={accountId}
                      valueName={accountName}
                      label={t("accounting.dailyIncome.form.fields.transferTo")}
                      required
                      error={errors.accountId?.message}
                      hint={t("accounting.dailyIncome.form.hints.transferTo")}
                      placeholder={t("accounting.dailyIncome.form.placeholders.selectTransferTo")}
                      searchPlaceholder={t("accounting.dailyIncome.form.placeholders.searchAccounts")}
                      remoteSearch
                      onChange={(account) => {
                        setValue("accountId", account?.id, { shouldValidate: true });
                        setValue("accountName", account?.displayName ?? "");
                        setValue("accountType", account?.type);
                      }}
                    />
                  </div>
                  {amountField}
                </div>
              ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {needsExistingInvoice ? (
                  <div className="min-w-0 sm:col-span-2">
                    {invoiceSelectRow(invoiceDetailsCard(false, true))}
                  </div>
                ) : null}

                <div className="grid grid-cols-1 gap-4 sm:col-span-2">
                  {needsSourceAccount ? (
                    <HierarchicalAccountSelect
                      inlineOptionsLimit={activeStep ? QUICK_SELECT_OPTIONS_LIMIT : undefined}
                      id="journal-source"
                      accounts={sourceAccountSelectAccounts}
                      roots={type === "EXPENSE" ? expenseSourceRoots : sourceAccountSelectAccounts.filter((account) => !account.parentAccount?.id)}
                      value={sourceAccountId}
                      valueName={sourceAccountName}
                      label={t("accounting.dailyIncome.form.fields.sourceAccount")}
                      required
                      error={errors.sourceAccountId?.message}
                      hint={type === "EXPENSE" ? t("accounting.dailyIncome.form.hints.expenseSourceAccount") : t("accounting.dailyIncome.form.hints.sourceAccount")}
                      placeholder={t("accounting.dailyIncome.form.placeholders.selectSourceAccount")}
                      searchPlaceholder={t("accounting.dailyIncome.form.placeholders.searchAccounts")}
                      remoteSearch
                      onChange={(account) => {
                        setSourceAccountDefaultCleared(!account);
                        setValue("sourceAccountId", account?.id, { shouldValidate: true });
                        setValue("sourceAccountName", account?.displayName ?? "");
                        setValue("sourceAccountType", account?.type);
                      }}
                    />
                  ) : null}

                  {needsAccount ? (
                    <div className="space-y-2">
                      <FieldLabelRow
                        showClear={
                          accountId != null &&
                          getInlineSelectOptions({
                            inlineOptionsLimit: activeStep ? QUICK_SELECT_OPTIONS_LIMIT : undefined,
                            options: accountOptions,
                            value: String(accountId),
                            placeholder: t("accounting.dailyIncome.form.placeholders.selectAccount"),
                          }) !== null
                        }
                        onClear={() => {
                          setValue("accountId", undefined, { shouldValidate: true });
                          setValue("accountName", "");
                          setValue("accountType", undefined);
                          window.requestAnimationFrame(() => document.getElementById("journal-account")?.focus());
                        }}
                      >
                        <RequiredLabel htmlFor="journal-account">{t("accounting.dailyIncome.form.fields.account")}</RequiredLabel>
                      </FieldLabelRow>
                      <SearchableSelect
                        inlineOptionsLimit={activeStep ? QUICK_SELECT_OPTIONS_LIMIT : undefined}
                        clearable={false}
                        id="journal-account"
                        value={accountId != null ? String(accountId) : ""}
                        onValueChange={(next) => {
                          const account =
                            accountSelectAccounts.find((item) => item.id === Number(next)) ??
                            accountSelectRemote.accounts.find((item) => item.id === Number(next));
                          setValue("accountId", account?.id, { shouldValidate: true });
                          setValue("accountName", account?.displayName ?? "");
                          setValue("accountType", account?.type);
                        }}
                        placeholder={t("accounting.dailyIncome.form.placeholders.selectAccount")}
                        searchPlaceholder={t("accounting.dailyIncome.form.placeholders.searchAccounts")}
                        selectAllOnFocus
                        mobileSheet
                        manualFiltering
                        loading={accountSelectRemote.loading}
                        onSearchChange={accountSelectRemote.onSearchChange}
                        options={accountOptions}
                      />
                      <FieldMessage error={errors.accountId?.message} hint={type === "EXPENSE" ? t("accounting.dailyIncome.form.hints.expenseAccount") : undefined} />
                    </div>
                  ) : null}

                  {amountField}
                </div>

              </div>
              )}
            </FormSection>
            )}
            {activeStep ? paymentSection : null}
          </div>
        )}
        <FormSection
          className={activeStep && activeStep !== (hasReferencesStep(type, amount) ? "references" : "amounts") ? "hidden" : undefined}
          variant={activeStep ? "plain" : "card"}
          title={activeStep ? undefined : t("accounting.dailyIncome.form.sections.referenceAndNotes")}
        >
          <div className="space-y-4">
            {referenceFields}
            {descriptionField}
          </div>
        </FormSection>
        {allowAutoClear && isInventoryChange && (!activeStep || activeStep === "review") ? <PaymentAutoClearField
          transactionType={type} amount={amount} paymentMethodName={paymentMethodName}
          checked={Boolean(autoClear)} onCheckedChange={checked => setValue("autoClear", checked, {shouldDirty: true})}
        /> : null}
        </div>
      </FormBody>
    </form>
    {pendingCloseoutValues != null ? (
      <CloseoutRolloverDialog
        open
        onOpenChange={(open) => { if (!open) setPendingCloseoutValues(null); }}
        onReady={async () => {
          const values = pendingCloseoutValues;
          setPendingCloseoutValues(null);
          if (values) await submitEntry(values);
        }}
      />
    ) : null}
    </>
  );
}
