import { isPaymentAccountsEnabled } from "./payment-accounts";
import type { DailyIncomeJournalValues, JournalTransactionType } from "./types";

export type TransactionFormStep = "assignment" | "amounts" | "payment" | "references" | "parties" | "review";

/** Copy follows the active task, including types that share the same form step. */
export function getTransactionStepHintKey(step: TransactionFormStep, type: JournalTransactionType): string {
  const task = type === "INVENTORY" && step !== "review"
    ? step === "assignment" ? "inventoryAssignment" : "inventoryAmounts"
    : step === "amounts" ? type === "LOAN" ? "loanDetails" : type : step;
  return `accounting.dailyIncome.wizard.stepHints.${task}`;
}

export const TRANSACTION_FIELD_IDS: Partial<Record<keyof DailyIncomeJournalValues, string>> = {
  employeeId: "journal-employee", routeId: "journal-route", supervisorId: "journal-employee-supervisor",
  inventoryHolderVehicleId: "journal-inventory-holder-vehicle",
  inventoryHolderEmployees: "journal-inventory-holder-employee",
  invoiceId: "journal-invoice", invoiceNumber: "journal-invoice-number",
  invoiceCost: "journal-invoice-cost", invoiceDiscount: "journal-invoice-discount", amount: "journal-amount",
  accountId: "journal-account", sourceAccountId: "journal-source",
  senderId: "journal-sender", receiverId: "journal-receiver",
  paymentMethodId: "journal-payment", paymentMethodName: "journal-payment",
  paymentAccountId: "journal-bank-account", paymentAccountType: "journal-bank-account",
  checkNumber: "journal-check-number", autoClear: "journal-auto-clear", refNumber: "journal-reference",
  inventoryDirection: "journal-inventory-direction", inventorySupplierId: "journal-inventory-supplier",
  inventoryItemId: "journal-inventory-item", inventoryQuantity: "journal-inventory-quantity",
  inventoryUnitPrice: "journal-inventory-unit-price", inventoryTotal: "journal-inventory-total",
  autoReconcile: "journal-auto-reconcile",
};

export const TRANSACTION_STEP_FIELDS: Record<Exclude<TransactionFormStep, "review">, (keyof DailyIncomeJournalValues)[]> = {
  assignment: ["employeeId", "routeId", "supervisorId", "inventoryDirection", "inventorySupplierId", "inventoryHolderVehicleId", "inventoryHolderEmployees"],
  amounts: ["invoiceId", "invoiceNumber", "invoiceCost", "invoiceDiscount", "amount", "accountId", "sourceAccountId", "inventoryItemId", "inventoryQuantity", "inventoryUnitPrice", "inventoryTotal", "autoReconcile"],
  payment: ["paymentMethodId", "paymentMethodName", "paymentAccountId", "paymentAccountType", "checkNumber", "autoClear", "externalReferenceNumber"],
  references: ["refNumberMode", "refNumber", "description"],
  parties: ["includeSender", "senderId", "includeReceiver", "receiverId"],
};

/**
 * Discounts and surcharges only adjust the invoice total, so they skip payment details: the request
 * always posts Cash with a system reference. Expenses do the same until the payment-accounts contract
 * is enabled; then they choose a method and the cash or bank account the money comes from.
 *
 * Unpaid invoice registration (`INITIAL-PAYMENT` with amount 0) also skips payment and references:
 * the API posts Cash automatically. Pass `amount` so the wizard can hide those steps until a payment
 * is entered. Omit `amount` when only the transaction type is known (e.g. field ownership).
 *
 * Discounts and surcharges skip payment details but still get a Reference & notes step after amounts.
 */
export function hasPaymentDetailsStep(
  type: JournalTransactionType | null,
  amount?: number | null,
): boolean {
  if (type == null || type === "INVENTORY" || isFixedCashTransactionType(type)) return false;
  if (type === "INITIAL-PAYMENT" && amount !== undefined && (Number(amount) || 0) <= 0) {
    return false;
  }
  return true;
}

/** Internal reference and notes: after payment when recording one, or after amounts for discount/surcharge. */
export function hasReferencesStep(
  type: JournalTransactionType | null,
  amount?: number | null,
): boolean {
  if (type === "DISCOUNT" || type === "SURCHARGE") return true;
  return hasPaymentDetailsStep(type, amount);
}

export function isFixedCashTransactionType(type: JournalTransactionType | null | undefined): boolean {
  return type === "DISCOUNT" || type === "SURCHARGE" || (type === "EXPENSE" && !isPaymentAccountsEnabled());
}

/** Expenses pick their source account with the payment method (payment-accounts contract). */
export function isExpensePaidByMethod(type: JournalTransactionType | null | undefined): boolean {
  return type === "EXPENSE" && isPaymentAccountsEnabled();
}

/** New invoices may name sender / receiver clients in an optional step just before review. */
export function hasPartiesStep(type: JournalTransactionType | null): boolean {
  return type === "INITIAL-PAYMENT";
}

export function getTransactionFormSteps(
  type: JournalTransactionType | null,
  amount?: number | null,
): TransactionFormStep[] {
  return [
    "assignment",
    "amounts",
    ...(hasPaymentDetailsStep(type, amount) ? ["payment" as const] : []),
    ...(hasReferencesStep(type, amount) ? ["references" as const] : []),
    ...(hasPartiesStep(type) ? ["parties" as const] : []),
    "review",
  ];
}

export function getTransactionStepFields(
  step: Exclude<TransactionFormStep, "review">,
  type: JournalTransactionType | null,
): (keyof DailyIncomeJournalValues)[] {
  const fields = TRANSACTION_STEP_FIELDS[step];
  if (isExpensePaidByMethod(type)) {
    if (step === "amounts") return fields.filter((field) => field !== "sourceAccountId");
    if (step === "payment") return [...fields, "sourceAccountId"];
  }
  if (step === "amounts" && isFixedCashTransactionType(type) && !hasReferencesStep(type)) {
    return [...fields, "description"];
  }
  return fields;
}

export function getTransactionFieldStep(field: string, type: JournalTransactionType | null = null): Exclude<TransactionFormStep, "review"> {
  if (field === "sourceAccountId" && isExpensePaidByMethod(type)) return "payment";
  const step = (Object.keys(TRANSACTION_STEP_FIELDS) as Exclude<TransactionFormStep, "review">[])
    .find((entry) => TRANSACTION_STEP_FIELDS[entry].includes(field as keyof DailyIncomeJournalValues)) ?? "payment";
  if (step === "payment" && !hasPaymentDetailsStep(type)) return "amounts";
  if (step === "references" && !hasReferencesStep(type)) return "amounts";
  return step;
}

export function getTransactionStepLabelKey(step: TransactionFormStep, type: JournalTransactionType | null): string {
  if (step === "parties") return "accounting.dailyIncome.form.sections.customers";
  if (step === "references") return "accounting.dailyIncome.form.sections.referenceAndNotes";
  if (type === "INVENTORY" && step !== "review") {
    return `accounting.dailyIncome.form.sections.${step === "assignment" ? "inventoryMovement" : "inventoryAmounts"}`;
  }
  if (step === "amounts") {
    if (type === "TRANSFER") return "accounting.dailyIncome.form.sections.transferDetails";
    return `accounting.dailyIncome.form.sections.${type && ["INITIAL-PAYMENT", "PAYMENT", "DISCOUNT", "SURCHARGE"].includes(type) ? "invoiceDetails" : "amounts"}`;
  }
  return `accounting.dailyIncome.wizard.workflow.${step}`;
}

/**
 * Default post-save continue target when no batch-from-step mark is set.
 * Always the first form step after transaction type selection (Assignment).
 */
export function getDefaultBatchContinueStep(
  _type?: JournalTransactionType,
): TransactionFormStep {
  return "assignment";
}

/**
 * Form value keys (including display companions) owned by a step for batch continue.
 * Used to keep everything before the marked batch-start step and clear the rest.
 */
const BATCH_STEP_VALUE_KEYS: Record<Exclude<TransactionFormStep, "review">, (keyof DailyIncomeJournalValues)[]> = {
  assignment: [
    "employeeId", "employeeName", "employeeGroupId", "employeeGroupName", "assigneeSource",
    "routeId", "routeName", "routeCrewId", "routeCrewName",
    "supervisorId", "supervisorName",
    "inventoryDirection", "inventorySupplierId", "inventorySupplierName",
    "inventoryHolderVehicleId", "inventoryHolderVehicleName", "inventoryHolderEmployees",
  ],
  amounts: [
    "invoiceId", "invoiceNumber", "autoGenerateInvoiceNumber", "invoiceCost", "invoiceDiscount", "invoiceBalance", "amount",
    "accountId", "accountName", "accountType",
    "sourceAccountId", "sourceAccountName", "sourceAccountType",
    "inventoryItemId", "inventoryItemName", "inventoryQuantity", "inventoryUnitPrice", "inventoryTotal", "autoReconcile",
  ],
  payment: [
    "paymentMethodId", "paymentMethodName",
    "paymentAccountId", "paymentAccountName", "paymentAccountType",
    "checkNumber", "autoClear", "clearPaymentOnSave", "externalReferenceNumber",
  ],
  references: ["refNumberMode", "refNumber", "description"],
  parties: [
    "includeSender", "senderId", "senderName",
    "includeReceiver", "receiverId", "receiverName",
  ],
};

function getBatchStepValueKeys(
  step: Exclude<TransactionFormStep, "review">,
  type: JournalTransactionType,
): (keyof DailyIncomeJournalValues)[] {
  const keys = BATCH_STEP_VALUE_KEYS[step];
  if (isExpensePaidByMethod(type)) {
    if (step === "amounts") {
      return keys.filter((field) => field !== "sourceAccountId" && field !== "sourceAccountName" && field !== "sourceAccountType");
    }
    if (step === "payment") {
      return [...keys, "sourceAccountId", "sourceAccountName", "sourceAccountType"];
    }
  }
  if (step === "amounts" && isFixedCashTransactionType(type) && !hasReferencesStep(type)) {
    return [...keys, "description"];
  }
  return keys;
}

/** Keys to copy from the saved entry when continuing a batch that restarts at `batchStartStep`. */
export function getBatchPreservedValueKeys(
  type: JournalTransactionType,
  batchStartStep: TransactionFormStep,
): (keyof DailyIncomeJournalValues)[] {
  const steps = getTransactionFormSteps(type);
  const startIndex = steps.indexOf(batchStartStep);
  if (startIndex <= 0) return [];

  const keys: (keyof DailyIncomeJournalValues)[] = [];
  for (const step of steps.slice(0, startIndex)) {
    if (step === "review") continue;
    keys.push(...getBatchStepValueKeys(step, type));
  }
  return keys;
}
