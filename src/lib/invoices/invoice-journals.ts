import type { DailyIncomeJournal } from "@/lib/accounting/daily-income/types";
import { canPrintPaymentReceipt } from "@/lib/accounting/daily-income/print-payment-receipt";
import { resolvePaymentReferenceForDisplay } from "@/lib/accounting/daily-income/check-payment-reference";
import { DEFAULT_CREATED_BY } from "@/lib/audit/constants";
import type { TranslateFn } from "@/lib/feedback/messages";
import type {
  InvoicePayment,
  InvoicePaymentClearanceStatus,
  InvoicePaymentMethod,
  InvoicePaymentTransactionType,
} from "@/lib/invoices/types";

const PAYMENT_METHOD_ALIASES: Array<{ match: string; method: InvoicePaymentMethod }> = [
  { match: "cash", method: "cash" },
  { match: "cheque", method: "check" },
  { match: "check", method: "check" },
  { match: "credit", method: "credit_card" },
  { match: "debit", method: "debit_card" },
  { match: "wire", method: "wire_transfer" },
  { match: "zelle", method: "zelle" },
  { match: "ach", method: "ach" },
];

const INVOICE_PAYMENT_TRANSACTION_TYPES = new Set<InvoicePaymentTransactionType>([
  "INITIAL-PAYMENT",
  "PAYMENT",
  "DISCOUNT",
  "SURCHARGE",
]);

export function mapJournalPaymentMethod(name?: string): InvoicePaymentMethod {
  const normalized = name?.trim().toLowerCase() ?? "";
  if (!normalized) return "other";
  const alias = PAYMENT_METHOD_ALIASES.find((entry) => normalized.includes(entry.match));
  return alias?.method ?? "other";
}

function fallbackPaymentDescription(
  transactionType: InvoicePaymentTransactionType,
  t: TranslateFn,
): string {
  switch (transactionType) {
    case "INITIAL-PAYMENT":
      return t("invoices.view.payments.fallbackDescription.initialPayment");
    case "DISCOUNT":
      return t("invoices.view.payments.fallbackDescription.discount");
    case "SURCHARGE":
      return t("invoices.view.payments.fallbackDescription.surcharge");
    default:
      return t("invoices.view.payments.fallbackDescription.payment");
  }
}

export function mapJournalToInvoicePayment(
  journal: DailyIncomeJournal,
  invoiceId: string,
  t: TranslateFn,
): InvoicePayment | null {
  if (journal.amount <= 0) return null;
  if (!INVOICE_PAYMENT_TRANSACTION_TYPES.has(journal.transactionType as InvoicePaymentTransactionType)) {
    return null;
  }

  const transactionType = journal.transactionType as InvoicePaymentTransactionType;
  const clearanceStatus = journal.clearanceStatus as InvoicePaymentClearanceStatus | undefined;

  return {
    id: journal.id,
    invoiceId,
    description:
      journal.description.trim() || fallbackPaymentDescription(transactionType, t),
    amount: journal.amount,
    paymentMethod: mapJournalPaymentMethod(journal.paymentMethod?.name),
    referenceNumber: resolvePaymentReferenceForDisplay({
      paymentReference: journal.paymentReference,
      checkNumber: journal.checkNumber,
    }),
    createdAt: journal.createdAt?.trim() || (journal.date ? `${journal.date}T12:00:00.000Z` : ""),
    createdBy: journal.employee?.name?.trim() || DEFAULT_CREATED_BY,
    transactionType,
    clearanceStatus,
  };
}

export function mapInvoiceJournalsToPayments(
  journals: DailyIncomeJournal[],
  invoiceId: string,
  t: TranslateFn,
): InvoicePayment[] {
  return journals
    .map((journal) => mapJournalToInvoicePayment(journal, invoiceId, t))
    .filter((payment): payment is InvoicePayment => payment != null);
}

export function canPrintInvoicePaymentReceipt(
  payment: Pick<InvoicePayment, "id" | "transactionType">,
): boolean {
  if (!payment.transactionType) return /^[a-f0-9]{24}$/i.test(payment.id);
  return canPrintPaymentReceipt({ transactionType: payment.transactionType })
    && /^[a-f0-9]{24}$/i.test(payment.id);
}
