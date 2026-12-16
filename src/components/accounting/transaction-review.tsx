"use client";

import type { ReactNode } from "react";
import { getInvoiceBalanceTextClassName } from "@/components/accounting/invoice-balance-tone";
import { FormSection } from "@/components/forms/form-shell";
import { Button } from "@/components/ui/button";
import { transactionTypeLabel } from "@/lib/accounting/daily-income/journal-form";
import { formatDailyIncomeMoney } from "@/lib/accounting/daily-income/display";
import { formatAccountingMoney } from "@/lib/accounting/display";
import { isAutoClearEligible } from "@/lib/accounting/daily-income/auto-clear";
import { isAutoReconcileEligible } from "@/lib/accounting/daily-income/auto-reconcile";
import type { OriginalInvoiceAdjustment } from "@/lib/accounting/daily-income/invoice-adjustment-presets";
import {
  getInvoiceBalanceAmountLabelKey,
  getInvoiceTransactionBalancePreview,
  isInvoiceBalanceTransactionType,
} from "@/lib/accounting/daily-income/invoice-balance-preview";
import { inventoryHoldersFromValues } from "@/lib/accounting/daily-income/inventory-change";
import { isCashPaymentMethod, isCheckPaymentMethod, requiresBankAccountSelection, type DailyIncomeJournalValues } from "@/lib/accounting/daily-income/types";
import { isCashAccountSelectable } from "@/lib/accounting/daily-income/payment-accounts";
import { getTransactionStepLabelKey, hasPartiesStep, hasPaymentDetailsStep, isExpensePaidByMethod, type TransactionFormStep } from "@/lib/accounting/daily-income/transaction-workflow";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Props = {
  values: DailyIncomeJournalValues;
  compact?: boolean;
  currency?: string;
  /** Restores the saved amount when reviewing an edit of payment / discount / surcharge. */
  originalAdjustment?: OriginalInvoiceAdjustment;
  onEdit?: (step: TransactionFormStep) => void;
};

export function TransactionReview({ values: v, onEdit, compact = false, currency, originalAdjustment }: Props) {
  const { t } = useTranslation();
  const inventory = v.transactionType === "INVENTORY";
  const registerInvoice = v.transactionType === "INITIAL-PAYMENT";
  const balanceTxnType = isInvoiceBalanceTransactionType(v.transactionType) ? v.transactionType : null;
  const invoiceBalanceTxn = balanceTxnType != null;
  const paymentDetails = hasPaymentDetailsStep(v.transactionType, v.amount);
  const expensePaidByMethod = isExpensePaidByMethod(v.transactionType);
  const money = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? undefined : currency ? formatDailyIncomeMoney(value, currency) : formatAccountingMoney(value);
  const moneyOrDash = (value: number | null | undefined) => money(value) ?? t("common.empty.dash");
  const dispatched = inventory && v.inventoryDirection === "dispatched";
  const holders = dispatched ? inventoryHoldersFromValues(v) : null;
  const holderNames = holders ? [holders.vehicle?.name, ...holders.employees.map((employee) => employee.name)].filter(Boolean).join(", ") : undefined;
  const balancePreview = balanceTxnType
    ? getInvoiceTransactionBalancePreview(balanceTxnType, v.invoiceBalance, v.amount, v.invoiceId, originalAdjustment)
    : null;
  const balanceAmountLabelKey = balanceTxnType ? getInvoiceBalanceAmountLabelKey(balanceTxnType) : null;
  const invoiceDetailRows: [string, string | undefined][] = [
    ["accounting.dailyIncome.form.fields.invoice", v.autoGenerateInvoiceNumber ? t("invoices.form.autoNumber.assignedOnSave") : v.invoiceNumber],
    ["accounting.dailyIncome.form.fields.senderClient", v.includeSender ? v.senderName : undefined],
    ["accounting.dailyIncome.form.fields.receiverClient", v.includeReceiver ? v.receiverName : undefined],
  ];
  const amountRows: [string, string | undefined][] = registerInvoice
    ? [
      ["accounting.dailyIncome.form.invoiceSummary.total", money(v.invoiceCost)],
      ["accounting.dailyIncome.form.invoiceSummary.discount", money(compact ? v.invoiceDiscount : v.invoiceDiscount ?? 0)],
      ["accounting.dailyIncome.form.invoiceSummary.paid", money(v.amount)],
      ["accounting.dailyIncome.form.fields.balance", v.invoiceCost != null ? money(v.invoiceCost - (v.invoiceDiscount ?? 0) - (v.amount ?? 0)) : undefined],
    ]
    : [
      ["accounting.dailyIncome.form.fields.cost", money(v.invoiceCost)],
      ["accounting.dailyIncome.form.fields.amount", inventory || invoiceBalanceTxn ? undefined : money(v.amount)],
    ];
  const balanceImpact = invoiceBalanceTxn && balanceAmountLabelKey
    ? {
      previous: moneyOrDash(balancePreview?.previousBalance),
      previousTone: getInvoiceBalanceTextClassName(balancePreview?.previousBalance),
      change: moneyOrDash(v.amount),
      changeLabel: t(balanceAmountLabelKey),
      next: moneyOrDash(balancePreview?.newBalance),
    }
    : undefined;
  const groups: {
    step: TransactionFormStep;
    rows: [string, string | number | undefined][];
    invoiceSummary?: { invoice: [string, string | undefined]; payment: [string, string | undefined][] };
    balanceImpact?: typeof balanceImpact;
  }[] = [
    {
      step: "assignment", rows: [
        [v.invoiceResponsibility?.dailyRouteId ? "invoices.form.fields.pickupRoute" : "invoices.form.fields.supervisorEmployee", registerInvoice ? v.invoiceResponsibility?.employee?.name || v.invoiceResponsibility?.employee?.id || v.invoiceResponsibility?.dailyRouteId || t("accounting.dailyIncome.form.creatorAssignee") : undefined],
        ["accounting.dailyIncome.form.fields.assignedTo", inventory ? undefined : v.routeName || v.employeeName || v.routeId || v.employeeId || (compact ? undefined : t("accounting.dailyIncome.form.creatorAssignee"))],
        ["accounting.dailyIncome.form.fields.responsibleSupervisor", !inventory && v.routeId ? v.supervisorName || v.supervisorId : undefined],
        ["accounting.dailyIncome.form.fields.inventoryDirection", inventory && v.inventoryDirection ? t(`accounting.dailyIncome.form.inventory.${v.inventoryDirection}`) : undefined],
        ["inventory.form.fields.supplier", inventory ? v.inventorySupplierName : undefined],
        ["accounting.dailyIncome.form.fields.route", dispatched ? v.routeName || v.routeId : undefined],
        ["accounting.dailyIncome.form.fields.inventoryHolders", holderNames],
      ]
    },
    {
      step: "amounts",
      invoiceSummary: registerInvoice ? { invoice: invoiceDetailRows[0], payment: amountRows } : undefined,
      balanceImpact: registerInvoice ? undefined : balanceImpact,
      rows: [
        ...(registerInvoice ? [] : [invoiceDetailRows[0]]),
        ...(v.transactionType === "TRANSFER"
          ? [
            ["accounting.dailyIncome.form.fields.transferFrom", v.sourceAccountName],
            ["accounting.dailyIncome.form.fields.transferTo", v.accountName],
          ] as [string, string | undefined][]
          : [
            ["accounting.dailyIncome.form.fields.account", v.accountName],
            ["accounting.dailyIncome.form.fields.sourceAccount", expensePaidByMethod ? undefined : v.sourceAccountName],
          ] as [string, string | undefined][]),
        ...(registerInvoice || invoiceBalanceTxn ? [] : [...amountRows, ...invoiceDetailRows.slice(1)]),
        ...(invoiceBalanceTxn ? invoiceDetailRows.slice(1) : []),
        ["inventory.form.fields.item", inventory ? v.inventoryItemName : undefined],
        ["inventory.form.fields.quantity", inventory ? v.inventoryQuantity : undefined],
        ["accounting.dailyIncome.form.fields.unitPrice", inventory ? money(v.inventoryUnitPrice) : undefined],
        ["accounting.dailyIncome.form.fields.total", inventory ? money(v.inventoryTotal) : undefined],
        ["accounting.dailyIncome.form.fields.autoReconcile", v.autoReconcile && isAutoReconcileEligible(v) ? t("accounting.dailyIncome.form.fields.autoReconcileReviewValue") : undefined],
        ["accounting.dailyIncome.form.fields.description", !inventory && !paymentDetails ? v.description : undefined],
      ]
    },
    ...(paymentDetails ? [{
      step: "payment" as const, rows: [
        ["accounting.dailyIncome.form.fields.paymentMethod", v.paymentMethodName],
        ["accounting.dailyIncome.form.fields.bankAccount", requiresBankAccountSelection(v.transactionType, v.paymentMethodName) ? v.paymentAccountName : undefined],
        ["accounting.dailyIncome.form.fields.cashAccount", isCashAccountSelectable(v.transactionType, isCashPaymentMethod(v.paymentMethodName)) ? v.paymentAccountName : undefined],
        ["accounting.dailyIncome.form.fields.sourceAccount", expensePaidByMethod ? v.sourceAccountName : undefined],
        ["accounting.dailyIncome.form.fields.checkNumber", isCheckPaymentMethod(v.paymentMethodName) ? v.checkNumber : undefined],
        ["accounting.dailyIncome.form.fields.externalReferenceNumber", isCheckPaymentMethod(v.paymentMethodName) ? undefined : v.externalReferenceNumber],
        ["accounting.dailyIncome.form.fields.autoClear", v.autoClear && isAutoClearEligible(v) ? t("accounting.dailyIncome.form.fields.autoClearReviewValue") : undefined],
      ] as [string, string | undefined][]
    }, {
      step: "references" as const, rows: [
        ["accounting.dailyIncome.form.fields.referenceNumber", registerInvoice ? undefined : v.refNumberMode === "custom" ? v.refNumber : t("accounting.dailyIncome.form.fields.referenceNumberModeSystem")],
        ["accounting.dailyIncome.form.fields.description", v.description],
      ] as [string, string | undefined][]
    }] : []),
    ...(hasPartiesStep(v.transactionType) ? [{
      step: "parties" as const, rows: [
        ["accounting.dailyIncome.form.fields.senderClient", v.includeSender ? v.senderName : compact ? undefined : t("accounting.dailyIncome.form.fields.partySkipped")],
        ["accounting.dailyIncome.form.fields.receiverClient", v.includeReceiver ? v.receiverName : compact ? undefined : t("accounting.dailyIncome.form.fields.partySkipped")],
      ] as [string, string | undefined][]
    }] : []),
  ];
  if (compact) {
    const rows = groups.flatMap((group) => [
      ...(group.invoiceSummary ? [group.invoiceSummary.invoice, ...group.invoiceSummary.payment] : []),
      ...(group.balanceImpact && balanceAmountLabelKey
        ? [
          ["accounting.dailyIncome.form.invoiceSummary.previousBalance", group.balanceImpact.previous] as [string, string],
          [balanceAmountLabelKey, group.balanceImpact.change] as [string, string],
          ["accounting.dailyIncome.form.invoiceSummary.newBalance", group.balanceImpact.next] as [string, string],
        ]
        : []),
      ...group.rows,
    ]).filter(([, value]) => value != null && (typeof value !== "string" || value.trim() !== "") && (typeof value !== "number" || Number.isFinite(value)));
    // Sender/receiver can also occur in the parties section of the full review.
    const uniqueRows = rows.filter(([label], index) => rows.findIndex(([key]) => key === label) === index);
    return <CurrentTransactionSummary typeLabel={transactionTypeLabel(v.transactionType, t)} rows={uniqueRows.map(([label, value]) => [t(label), value])} />;
  }
  return (
    <div className="space-y-4">
      {groups.map(({ step, rows, invoiceSummary, balanceImpact: impact }) => {
        const visibleRows = rows.filter(([, value]) => value !== undefined && value !== "");
        return (
          <FormSection key={step} variant="card" title={t(getTransactionStepLabelKey(step, v.transactionType))} action={onEdit ? <Button type="button" size="sm" variant="outline" aria-label={`${t("common.actions.edit")}: ${t(getTransactionStepLabelKey(step, v.transactionType))}`} onClick={() => onEdit(step)}>{t("common.actions.edit")}</Button> : undefined}>
            <div className="space-y-4">
              {invoiceSummary ? (
                <div className="grid gap-4 sm:grid-cols-3">
                  <dl>
                    <ReviewField label={t(invoiceSummary.invoice[0])} value={invoiceSummary.invoice[1] || t("common.empty.dash")} />
                  </dl>
                  <dl className="grid grid-cols-2 gap-4 sm:col-span-2">
                    {invoiceSummary.payment.map(([label, value]) => <ReviewField key={label} label={t(label)} value={value || t("common.empty.dash")} />)}
                  </dl>
                </div>
              ) : null}
              {visibleRows.length > 0 ? (
                <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleRows.map(([label, value]) => <ReviewField key={label} label={t(label)} value={value} />)}
                </dl>
              ) : null}
              {impact ? (
                <dl
                  className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-muted/35 p-3"
                  aria-label={t("accounting.dailyIncome.form.invoiceSummary.balanceImpact")}
                >
                  <div className="min-w-0 space-y-1">
                    <dt className="text-[11px] font-medium leading-4 text-muted-foreground">{t("accounting.dailyIncome.form.invoiceSummary.previousBalance")}</dt>
                    <dd className={cn("text-sm font-semibold tabular-nums", impact.previousTone)}>{impact.previous}</dd>
                  </div>
                  <div className="min-w-0 space-y-1 text-center">
                    <dt className="text-[11px] font-medium leading-4 text-muted-foreground">{impact.changeLabel}</dt>
                    <dd className="text-sm font-semibold tabular-nums">{impact.change}</dd>
                  </div>
                  <div className="min-w-0 space-y-1 text-right">
                    <dt className="text-[11px] font-medium leading-4 text-muted-foreground">{t("accounting.dailyIncome.form.invoiceSummary.newBalance")}</dt>
                    <dd className="text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{impact.next}</dd>
                  </div>
                </dl>
              ) : null}
            </div>
          </FormSection>
        );
      })}
    </div>
  );
}

export type CurrentTransactionSummarySection = {
  title: string;
  step: number;
  rows: [string, ReactNode][];
  /** When false, hide the section Edit control even if `onEdit` is provided. Default true. */
  editable?: boolean;
};

export type CurrentTransactionBalanceImpact = {
  current: string;
  change: string;
  next: string;
  changeLabel: string;
};

export type CurrentTransactionFeaturedAmount = {
  label: string;
  value: string;
};

/** Compact unsaved-transaction summary shown in the session / loan side panel. */
export function CurrentTransactionSummary({
  typeLabel,
  rows,
  sections,
  balanceImpact,
  featuredAmount,
  onEdit,
}: {
  typeLabel: string;
  rows?: [string, ReactNode][];
  /** Grouped draft sections with optional edit jumps (loan workflows). */
  sections?: CurrentTransactionSummarySection[];
  /** Current → change → new balance strip (loan payment / increase / decrease). */
  balanceImpact?: CurrentTransactionBalanceImpact | null;
  /** Single highlighted amount (new loan principal). */
  featuredAmount?: CurrentTransactionFeaturedAmount | null;
  onEdit?: (step: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <section aria-label={t("accounting.dailyIncome.sessionPanel.currentTitle")} className="border-b bg-muted/30 px-4 py-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("accounting.dailyIncome.sessionPanel.currentTitle")}</h3>
        <span className="text-xs text-muted-foreground">{t("accounting.dailyIncome.sessionPanel.unsaved")}</span>
      </div>
      <p className="mb-3 text-xs font-medium text-muted-foreground">{typeLabel}</p>
      {sections?.length ? (
        <div className="space-y-4">
          {sections.map((section) => (
            <div key={`${section.step}:${section.title}`} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-foreground">{section.title}</h4>
                {onEdit && section.editable !== false ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    aria-label={`${t("common.actions.edit")}: ${section.title}`}
                    onClick={() => onEdit(section.step)}
                  >
                    {t("common.actions.edit")}
                  </Button>
                ) : null}
              </div>
              <dl className="space-y-2">
                {section.rows.map(([label, value]) => (
                  <div key={label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-3 text-xs">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 break-words whitespace-pre-wrap text-right font-medium tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      ) : (
        <dl className="space-y-2">
          {(rows ?? []).map(([label, value]) => (
            <div key={label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-3 text-xs">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words whitespace-pre-wrap text-right font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {featuredAmount ? (
        <div className="mt-4 border-t border-border/70 pt-4">
          <dl className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-center">
            <dt className="text-xs font-medium text-muted-foreground">{featuredAmount.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-primary">{featuredAmount.value}</dd>
          </dl>
        </div>
      ) : null}
      {balanceImpact ? (
        <div className="mt-4 space-y-2 border-t border-border/70 pt-4">
          <h4 className="text-xs font-semibold text-foreground">{t("accounting.loans.summaryImpact.title")}</h4>
          <dl
            className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-background/80 p-3"
            aria-label={t("accounting.loans.summaryImpact.title")}
          >
            <div className="min-w-0 space-y-1">
              <dt className="text-[11px] font-medium leading-4 text-muted-foreground">{t("accounting.loans.summaryImpact.currentBalance")}</dt>
              <dd className="text-sm font-semibold tabular-nums text-orange-700 dark:text-orange-400">{balanceImpact.current}</dd>
            </div>
            <div className="min-w-0 space-y-1 text-center">
              <dt className="text-[11px] font-medium leading-4 text-muted-foreground">{balanceImpact.changeLabel}</dt>
              <dd className="text-sm font-semibold tabular-nums">{balanceImpact.change}</dd>
            </div>
            <div className="min-w-0 space-y-1 text-right">
              <dt className="text-[11px] font-medium leading-4 text-muted-foreground">{t("accounting.loans.summaryImpact.newBalance")}</dt>
              <dd className="text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{balanceImpact.next}</dd>
            </div>
          </dl>
        </div>
      ) : null}
    </section>
  );
}

function ReviewField({ label, value }: { label: string; value: string | number | undefined }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words whitespace-pre-wrap text-sm font-medium">{value}</dd>
    </div>
  );
}
