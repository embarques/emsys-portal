import {
  getBalanceAfterDiscount,
  getBalanceAfterSurcharge,
  getDiscountableBalance,
  getSurchargeBaseBalance,
  type OriginalInvoiceAdjustment,
} from "./invoice-adjustment-presets";

export type InvoiceBalanceTransactionType = "PAYMENT" | "DISCOUNT" | "SURCHARGE";

export type InvoiceBalancePreview = {
  previousBalance: number | null;
  newBalance: number | null;
};

/** Project the balance after a payment is applied, including clearance when required. */
export function getInvoicePaymentBalancePreview(
  balance: number | null | undefined,
  amount: number | undefined,
  invoiceId?: string,
  originalPayment?: OriginalInvoiceAdjustment,
): InvoiceBalancePreview {
  if (balance == null || !Number.isFinite(balance)) {
    return { previousBalance: null, newBalance: null };
  }
  const restored = originalPayment && originalPayment.invoiceId === invoiceId ? originalPayment.amount : 0;
  const previousCents = Math.round(balance * 100) + Math.round(restored * 100);
  return {
    previousBalance: previousCents / 100,
    newBalance: amount != null && !Number.isFinite(amount)
      ? null
      : (previousCents - Math.round((amount ?? 0) * 100)) / 100,
  };
}

/** Previous / new balance for payment, discount, or surcharge review and amount previews. */
export function getInvoiceTransactionBalancePreview(
  type: InvoiceBalanceTransactionType,
  balance: number | null | undefined,
  amount: number | undefined,
  invoiceId?: string,
  original?: OriginalInvoiceAdjustment,
): InvoiceBalancePreview {
  if (type === "PAYMENT") {
    return getInvoicePaymentBalancePreview(balance, amount, invoiceId, original);
  }

  if (type === "DISCOUNT") {
    const previousBalance = getDiscountableBalance(balance ?? undefined, invoiceId, original);
    if (previousBalance == null) return { previousBalance: null, newBalance: null };
    return {
      previousBalance,
      newBalance: amount != null && !Number.isFinite(amount)
        ? null
        : getBalanceAfterDiscount(previousBalance, amount),
    };
  }

  const previousBalance = getSurchargeBaseBalance(balance ?? undefined, invoiceId, original);
  if (previousBalance == null) return { previousBalance: null, newBalance: null };
  return {
    previousBalance,
    newBalance: amount != null && !Number.isFinite(amount)
      ? null
      : getBalanceAfterSurcharge(previousBalance, amount),
  };
}

export function isInvoiceBalanceTransactionType(
  type: string | undefined,
): type is InvoiceBalanceTransactionType {
  return type === "PAYMENT" || type === "DISCOUNT" || type === "SURCHARGE";
}

/** Localized label key for the transaction amount on payment / discount / surcharge review. */
export function getInvoiceBalanceAmountLabelKey(type: InvoiceBalanceTransactionType) {
  if (type === "PAYMENT") return "accounting.dailyIncome.form.fields.paymentAmount";
  if (type === "DISCOUNT") return "accounting.dailyIncome.form.fields.discountAmount";
  return "accounting.dailyIncome.form.fields.surchargeAmount";
}
