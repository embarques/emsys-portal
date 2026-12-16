"use client";

import { useId, useMemo, useState } from "react";
import { ChevronDown, Minus, Pencil } from "lucide-react";

import { Input } from "@/components/ui/input";
import { isImeComposing, selectFormFieldTextOnFocus } from "@/hooks/use-form-enter-navigation";
import { formatInvoiceItemCount, formatInvoiceMoney, getPaymentLocationLabel } from "@/lib/invoices/display";
import { useTranslation } from "@/lib/i18n";
import {
  computeInvoiceBalance,
  getInvoiceFormItemCount,
  resolveLineTotal,
  type InvoiceFormValues,
} from "@/lib/invoices/types";
import { cn } from "@/lib/utils";

type Props = {
  values: InvoiceFormValues;
  className?: string;
  onDiscountChange?: (discount: string) => void;
  showPayment?: boolean;
  /** Invoice cost posted by INITIAL-PAYMENT on Daily Income, when already registered. */
  registeredCost?: number | null;
};

const summaryDividerClassName = "border-t border-border/50";

function useInvoiceTotals(values: InvoiceFormValues) {
  return useMemo(() => {
    const lineRows = values.lineItems.filter(
      (item) => item.itemName.trim() || item.itemId || resolveLineTotal(item) > 0,
    );
    const subtotal = values.lineItems.reduce((sum, item) => sum + resolveLineTotal(item), 0);
    const discount = Number(values.discount) || 0;
    const amountPaid = Number(values.amountPaid) || 0;
    const balance = computeInvoiceBalance(subtotal, discount, amountPaid);

    return { lineRows, itemCount: getInvoiceFormItemCount(values), subtotal, discount, amountPaid, balance };
  }, [values]);
}

function SummarySectionToggle({
  expanded,
  label,
  onToggle,
}: {
  expanded: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="flex min-h-8 w-full items-center justify-between gap-2 rounded-sm text-left text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
      onClick={onToggle}
      aria-expanded={expanded}
    >
      {label}
      <ChevronDown className={cn("size-4 shrink-0", expanded && "rotate-180")} aria-hidden />
    </button>
  );
}

function SummaryLineRow({
  label,
  value,
  muted = false,
  indent = false,
}: {
  label: string;
  value: string;
  muted?: boolean;
  indent?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-3 text-sm",
        indent && "pl-7",
        muted ? "text-muted-foreground" : "text-foreground",
      )}
    >
      <span className="min-w-0 flex-1">{label}</span>
      <span className="shrink-0 font-medium">{value}</span>
    </div>
  );
}

function SummaryDiscountControl({
  discountValue,
  discountAmount,
  onDiscountChange,
}: {
  discountValue: string;
  discountAmount: number;
  onDiscountChange?: (discount: string) => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const isApplied = discountAmount > 0;

  if (!onDiscountChange) {
    return (
      <SummaryLineRow
        label={t("invoices.wizard.summary.discount")}
        value={`${discountAmount > 0 ? "−" : ""}${formatInvoiceMoney(discountAmount)}`}
        muted
      />
    );
  }

  function commitDiscount(raw: string) {
    const amount = Number(raw);
    if (Number.isFinite(amount) && amount > 0) {
      onDiscountChange!(String(amount));
      setEditing(false);
      return;
    }

    onDiscountChange!("0");
    setEditing(false);
  }

  function removeDiscount() {
    onDiscountChange!("0");
    setEditing(false);
  }

  if (!isApplied && !editing) {
    return (
      <button
        type="button"
        id="invoice-wizard-discount"
        className="text-left text-sm font-medium text-primary hover:underline"
        onClick={() => setEditing(true)}
      >
        {t("invoices.wizard.summary.addDiscount")}
      </button>
    );
  }

  if (editing) {
    return (
      <div className="space-y-2">
        <span className="text-xs font-medium text-muted-foreground">
          {t("invoices.wizard.summary.discountAmount")}
        </span>
        <Input
          id="invoice-wizard-discount"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          value={discountValue}
          autoFocus
          onFocus={selectFormFieldTextOnFocus}
          onChange={(event) => onDiscountChange!(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (isImeComposing(event)) return;
              commitDiscount(discountValue);
            }
            if (event.key === "Escape") {
              event.preventDefault();
              if (isApplied) {
                setEditing(false);
              } else {
                removeDiscount();
              }
            }
          }}
          onBlur={() => commitDiscount(discountValue)}
          placeholder="0.00"
          className="h-9 bg-card"
        />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label={t("invoices.wizard.summary.removeDiscount")}
        className="flex size-5 shrink-0 items-center justify-center rounded-full bg-destructive text-white"
        onClick={removeDiscount}
      >
        <Minus className="size-3" />
      </button>
      <span className="min-w-0 flex-1 text-sm font-semibold text-foreground">
        {t("invoices.wizard.summary.discount")}
      </span>
      <span className="shrink-0 text-sm font-medium text-foreground">
        −{formatInvoiceMoney(discountAmount)}
      </span>
      <button
        type="button"
        id="invoice-wizard-discount"
        aria-label={t("invoices.wizard.summary.editDiscount")}
        className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground"
        onClick={() => setEditing(true)}
      >
        <Pencil className="size-3.5" />
      </button>
    </div>
  );
}

function InvoiceSummaryCard({
  values,
  onDiscountChange,
  showPayment = false,
  registeredCost = null,
  compact = false,
}: Props & { compact?: boolean }) {
  const { t } = useTranslation();
  const summaryId = useId();
  const [summaryOpen, setSummaryOpen] = useState(!compact);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const { lineRows, itemCount, subtotal, discount, amountPaid, balance } = useInvoiceTotals(values);
  const invoiceLabel = values.autoGenerateNumber ? values.generatedInvoiceNumber || t("invoices.form.autoNumber.onContinue") : values.invoiceNumber.trim() || t("invoices.wizard.summary.newInvoice");
  const hasRegisteredCost = registeredCost != null && Number.isFinite(registeredCost);
  const registeredCostMismatch =
    hasRegisteredCost && Math.round(Math.abs(subtotal - (registeredCost as number)) * 100) / 100 >= 0.01;
  const totalLabel = t(showPayment ? "invoices.wizard.summary.balanceDue" : "invoices.wizard.summary.total");
  const formattedBalance = formatInvoiceMoney(balance);

  return (
    <div className={compact ? undefined : "rounded-xl border border-border bg-card"}>
      <button
        type="button"
        className={cn(
          "flex w-full items-center justify-between gap-3 rounded-xl px-4 py-2 text-left hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          compact ? "min-h-12" : "min-h-11",
        )}
        onClick={() => setSummaryOpen((open) => !open)}
        aria-expanded={summaryOpen}
        aria-controls={summaryId}
      >
        <span className="text-sm font-semibold text-foreground">{t("invoices.wizard.summary.title")}</span>
        <span className="flex shrink-0 items-center gap-2">
          {compact ? (
            <span className="text-sm font-semibold tabular-nums">
              <span className="sr-only">{totalLabel} </span>{formattedBalance}
            </span>
          ) : null}
          <ChevronDown className={cn("size-4 text-muted-foreground", summaryOpen && "rotate-180")} aria-hidden />
        </span>
      </button>

      <div
        id={summaryId}
        hidden={!summaryOpen}
        className={cn(
          "space-y-3 px-4 pb-4",
          compact && "max-h-[min(32dvh,20rem)] overflow-y-auto overscroll-y-contain border-t border-border pt-3",
        )}
      >
        {summaryOpen ? (
          <>
            <div className="space-y-1 text-sm">
              <p className="font-medium wrap-anywhere text-foreground">{invoiceLabel}</p>
              {values.sender ? (
                <p className="text-muted-foreground">{values.sender.name}</p>
              ) : (
                <p className="text-muted-foreground">{t("invoices.wizard.summary.senderNotSelected")}</p>
              )}
              <p className="text-xs text-muted-foreground">
                {t("invoices.form.fields.paymentLocation")} · {values.paymentBranchName || getPaymentLocationLabel(values.paymentLocation)}
              </p>
            </div>

            {lineRows.length > 0 ? (
              <div className={cn("space-y-1 pt-1", summaryDividerClassName)}>
                <SummarySectionToggle
                  expanded={detailsOpen}
                  label={t("invoices.wizard.summary.lineItems")}
                  onToggle={() => setDetailsOpen((open) => !open)}
                />
                {detailsOpen ? (
                  <div className="space-y-2">
                    {lineRows.map((item) => (
                      <SummaryLineRow
                        key={item.id}
                        label={item.itemName.trim() || t("invoices.wizard.summary.lineItem")}
                        value={formatInvoiceMoney(resolveLineTotal(item))}
                        muted
                        indent
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className={cn("space-y-2 pt-3", summaryDividerClassName)}>
              <SummaryLineRow label={t("invoices.wizard.summary.itemCount")} value={formatInvoiceItemCount(itemCount)} />
              <SummaryLineRow label={t("invoices.wizard.summary.subtotal")} value={formatInvoiceMoney(subtotal)} />
              {hasRegisteredCost ? (
                <div className="space-y-1">
                  <SummaryLineRow
                    label={t("invoices.wizard.summary.registeredCost")}
                    value={formatInvoiceMoney(registeredCost as number)}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("invoices.wizard.summary.registeredCostHint")}
                  </p>
                  {registeredCostMismatch ? (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {t("invoices.wizard.summary.registeredCostMismatch", {
                        subtotal: formatInvoiceMoney(subtotal),
                        registered: formatInvoiceMoney(registeredCost as number),
                      })}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <SummaryDiscountControl
                discountValue={values.discount}
                discountAmount={discount}
                onDiscountChange={onDiscountChange}
              />
              <div className="text-emerald-700 dark:text-emerald-400">
                <SummaryLineRow
                  label={showPayment ? t("invoices.wizard.summary.payment") : t("invoices.wizard.summary.paid")}
                  value={formatInvoiceMoney(amountPaid)}
                />
              </div>
            </div>

            <div className={cn("flex items-center justify-between gap-3 pt-3", summaryDividerClassName)}>
              <span className="text-sm font-bold text-foreground">
                {totalLabel}
              </span>
              <span className="text-xl font-bold leading-none text-foreground tabular-nums">
                {formattedBalance}
              </span>
            </div>
          </>
        ) : null}
      </div>
      {!compact && !summaryOpen ? (
        <div className={cn("mx-4 flex items-center justify-between gap-3 pt-2 pb-3", summaryDividerClassName)}>
          <span className="text-sm font-semibold">{totalLabel}</span>
          <span className="text-lg font-bold tabular-nums">{formattedBalance}</span>
        </div>
      ) : null}
    </div>
  );
}

/** Summary beside the form when the wizard has room for both columns. */
export function InvoiceWizardSummarySidebar({
  values,
  className,
  onDiscountChange,
  showPayment,
  registeredCost,
}: Props) {
  return (
    <aside
      data-print-hide
      className={cn(
        "hidden w-72 shrink-0 flex-col overflow-y-auto border-l border-border bg-muted/20 p-4 @min-[60rem]/invoice-wizard:flex",
        className,
      )}
    >
      <InvoiceSummaryCard
        values={values}
        onDiscountChange={onDiscountChange}
        showPayment={showPayment}
        registeredCost={registeredCost}
      />
    </aside>
  );
}

/** Compact summary beneath the form in narrow workspaces. */
export function InvoiceWizardSummaryMobileBar({
  values,
  className,
  onDiscountChange,
  showPayment,
  registeredCost,
}: Props) {
  return (
    <div
      data-print-hide
      className={cn("shrink-0 border-t border-border bg-card @min-[60rem]/invoice-wizard:hidden", className)}
    >
      <InvoiceSummaryCard
        values={values}
        onDiscountChange={onDiscountChange}
        showPayment={showPayment}
        registeredCost={registeredCost}
        compact
      />
    </div>
  );
}
