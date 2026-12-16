import { z } from "zod";

import {
  isCheckPaymentMethod,
  requiresBankAccount,
  requiresBankAccountSelection,
} from "@/lib/accounting/daily-income/types";
import { isExpensePaidByMethod, isFixedCashTransactionType } from "@/lib/accounting/daily-income/transaction-workflow";
import { isInvalidCashExpenseSource } from "./payment-accounts";
import { resolveDailyIncomeAssigneeSource } from "@/lib/accounting/daily-income/assignee";
import { getBalanceAfterDiscount, getDiscountableBalance, type OriginalInvoiceAdjustment } from "@/lib/accounting/daily-income/invoice-adjustment-presets";
import { getInvoicePaymentBalancePreview } from "@/lib/accounting/daily-income/invoice-balance-preview";

export type DailyIncomeStatementSchemaMessages = {
  dateRequired: string;
  branchRequired: string;
  currencyRequired: string;
  rateNonNegative: string;
};

export type DailyIncomeJournalSchemaMessages = {
  amountRequired: string;
  amountNonNegative: string;
  amountPositive: string;
  refNumberTooLong: string;
  refNumberRequired: string;
  descriptionTooLong: string;
  costPositive: string;
  discountNonNegative: string;
  discountExceedsTotal: string;
  discountExceedsBalance: string;
  checkNumberRequired: string;
  bankAccountRequired: string;
  employeeRequired: string;
  invoiceRequired: string;
  paymentMethodRequired: string;
  amountExceedsCost: string;
  senderRequired: string;
  receiverRequired: string;
  amountExceedsBalance: string;
  invoicePaidOff: string;
  accountRequired: string;
  sourceAccountRequired: string;
  transferSameAccount?: string;
  inventoryRequired: string;
  inventoryItemRequired: string;
  inventoryQuantityRequired: string;
  inventoryPriceRequired: string;
  supplierRequired: string;
  supervisorRequired: string;
  inventoryHoldersRequired: string;
};

export function createDailyIncomeStatementSchema(messages: DailyIncomeStatementSchemaMessages) {
  return z.object({
    date: z.string().min(1, messages.dateRequired),
    branchId: z.number().positive(messages.branchRequired),
    branchCode: z.string(),
    branchName: z.string().min(1, messages.branchRequired),
    currency: z.string().min(1, messages.currencyRequired),
    rate: z.number().positive(messages.rateNonNegative),
  });
}

export type DailyIncomeJournalSchemaOptions = {
  originalDiscount?: OriginalInvoiceAdjustment;
  /** Edit only: restores the pre-payment balance when the saved payment already reduced it. */
  originalPayment?: OriginalInvoiceAdjustment;
};

export function createDailyIncomeJournalSchema(
  messages: DailyIncomeJournalSchemaMessages,
  options: DailyIncomeJournalSchemaOptions = {},
) {
  return z
    .object({
      invoiceResponsibility: z.object({
        employee: z.object({ id: z.number(), name: z.string() }).optional(),
        dailyRouteId: z.string().optional(),
      }).optional(),
      transactionType: z.enum([
        "INITIAL-PAYMENT",
        "PAYMENT",
        "DISCOUNT",
        "SURCHARGE",
        "EXPENSE",
        "SALES",
        "INVENTORY",
        "TRANSFER",
        "LOAN",
        "LOAN-PAYMENT",
        "LOAN-DECREASE",
      ]).refine((type) => type !== "LOAN-PAYMENT" && type !== "LOAN-DECREASE", { message: "accounting.dailyIncome.errors.useLoanPaymentWorkflow" }),
      amount: z
        .number({ error: messages.amountRequired })
        .nonnegative(messages.amountNonNegative)
        .optional(),
      refNumber: z.string().trim().max(20, messages.refNumberTooLong),
      refNumberMode: z.enum(["system", "custom"]).optional(),
      externalReferenceNumber: z.string().trim().optional(),
      description: z.string().trim().max(500, messages.descriptionTooLong),
      employeeId: z.number().optional(),
      employeeName: z.string().optional(),
      employeeGroupId: z.string().optional(),
      employeeGroupName: z.string().optional(),
      assigneeSource: z.enum(["creator", "employee", "route"]).optional(),
      routeId: z.string().optional(),
      routeName: z.string().optional(),
      routeCrewId: z.string().optional(),
      routeCrewName: z.string().optional(),
      supervisorId: z.number().optional(),
      supervisorName: z.string().optional(),
      accountId: z.number().optional(),
      accountName: z.string().optional(),
      accountType: z.string().optional(),
      paymentAccountId: z.number().optional(),
      paymentAccountName: z.string().optional(),
      paymentAccountType: z.string().optional(),
      sourceAccountId: z.number().optional(),
      sourceAccountName: z.string().optional(),
      sourceAccountType: z.string().optional(),
      invoiceId: z.string().optional(),
      invoiceNumber: z.string().optional(),
      autoGenerateInvoiceNumber: z.boolean().optional(),
      invoiceCost: z.number().positive(messages.costPositive).optional(),
      invoiceDiscount: z.number().nonnegative(messages.discountNonNegative).optional(),
      invoiceBalance: z.number().optional(),
      includeSender: z.boolean().optional(),
      includeReceiver: z.boolean().optional(),
      senderId: z.string().optional(),
      senderName: z.string().optional(),
      receiverId: z.string().optional(),
      receiverName: z.string().optional(),
      paymentMethodId: z.number().optional(),
      paymentMethodName: z.string().optional(),
      checkNumber: z.string().optional(),
      autoClear: z.boolean().optional(),
      clearPaymentOnSave: z.boolean().optional(),
      autoReconcile: z.boolean().optional(),
      inventoryDirection: z.enum(["received", "dispatched"]).optional(),
      inventoryItemId: z.string().optional(),
      inventoryItemName: z.string().optional(),
      inventoryQuantity: z.number().optional(),
      inventoryUnitPrice: z.number().optional(),
      inventoryTotal: z.number().optional(),
      inventorySupplierId: z.string().optional(),
      inventorySupplierName: z.string().optional(),
      inventoryHolderVehicleId: z.string().optional(),
      inventoryHolderVehicleName: z.string().optional(),
      inventoryHolderEmployees: z.array(z.object({ id: z.number(), name: z.string() })).optional(),
    })
    .superRefine((values, context) => {
      if (values.refNumberMode === "custom" && !values.refNumber.trim() && !isFixedCashTransactionType(values.transactionType)) {
        context.addIssue({
          code: "custom",
          path: ["refNumber"],
          message: messages.refNumberRequired,
        });
      }

      if (values.transactionType === "INVENTORY") {
        if (!values.inventoryDirection) {
          context.addIssue({
            code: "custom",
            path: ["inventoryDirection"],
            message: messages.inventoryRequired,
          });
        }
        if (!values.inventoryItemId?.trim()) {
          context.addIssue({
            code: "custom",
            path: ["inventoryItemId"],
            message: messages.inventoryItemRequired,
          });
        }
        if (!values.inventoryQuantity || values.inventoryQuantity <= 0) {
          context.addIssue({
            code: "custom",
            path: ["inventoryQuantity"],
            message: messages.inventoryQuantityRequired,
          });
        }
        if (values.inventoryTotal == null || values.inventoryTotal <= 0) {
          context.addIssue({
            code: "custom",
            path: ["inventoryTotal"],
            message: messages.inventoryPriceRequired,
          });
        }
        if (values.inventoryDirection === "received" && !values.inventorySupplierId?.trim()) {
          context.addIssue({
            code: "custom",
            path: ["inventorySupplierId"],
            message: messages.supplierRequired,
          });
        }
        if (
          values.inventoryDirection === "dispatched" &&
          !values.inventoryHolderVehicleId?.trim() &&
          !(values.inventoryHolderEmployees ?? []).some((employee) => employee.id > 0)
        ) {
          context.addIssue({
            code: "custom",
            path: ["inventoryHolderEmployees"],
            message: messages.inventoryHoldersRequired,
          });
        }
        return;
      }

      const assigneeSource = resolveDailyIncomeAssigneeSource(values);
      if (assigneeSource === "employee" && !values.employeeId) {
        context.addIssue({ code: "custom", path: ["employeeId"], message: messages.employeeRequired });
      }
      if (assigneeSource === "route" && !values.routeId?.trim()) {
        context.addIssue({ code: "custom", path: ["routeId"], message: messages.employeeRequired });
      }

      if (values.routeId?.trim() && !values.supervisorId) {
        context.addIssue({ code: "custom", path: ["supervisorId"], message: messages.supervisorRequired });
      }

      // INITIAL-PAYMENT allows blank/$0 (unpaid registration). Other types require a positive amount.
      if (values.amount == null && values.transactionType !== "INITIAL-PAYMENT") {
        context.addIssue({
          code: "custom",
          path: ["amount"],
          message: messages.amountRequired,
        });
      }
      if (values.transactionType !== "INITIAL-PAYMENT" && (values.amount ?? 0) <= 0) {
        context.addIssue({
          code: "custom",
          path: ["amount"],
          message: messages.amountPositive,
        });
      }

      const paymentDetailsRequired = (values.amount ?? 0) > 0 && !isFixedCashTransactionType(values.transactionType);
      const expensePaidByMethod = isExpensePaidByMethod(values.transactionType);

      if (
        paymentDetailsRequired &&
        isCheckPaymentMethod(values.paymentMethodName) &&
        !values.checkNumber?.trim()
      ) {
        context.addIssue({
          code: "custom",
          path: ["checkNumber"],
          message: messages.checkNumberRequired,
        });
      }

      if (
        expensePaidByMethod &&
        requiresBankAccount(values.paymentMethodName) &&
        values.sourceAccountId &&
        values.sourceAccountType !== "BANK"
      ) {
        context.addIssue({ code: "custom", path: ["sourceAccountId"], message: messages.bankAccountRequired });
      }

      if (
        paymentDetailsRequired &&
        !expensePaidByMethod &&
        requiresBankAccountSelection(values.transactionType, values.paymentMethodName) &&
        (!values.paymentAccountId || values.paymentAccountType !== "BANK")
      ) {
        context.addIssue({
          code: "custom",
          path: ["paymentAccountId"],
          message: messages.bankAccountRequired,
        });
      }

      if (values.transactionType === "INITIAL-PAYMENT") {
        // Match InvoiceNumberModeFields: unset/true = system generated; only "Enter your own" requires a number.
        if (values.autoGenerateInvoiceNumber === false && !values.invoiceNumber?.trim()) {
          context.addIssue({ code: "custom", path: ["invoiceNumber"], message: messages.invoiceRequired });
        }
        if (!values.invoiceCost || values.invoiceCost <= 0) {
          context.addIssue({ code: "custom", path: ["invoiceCost"], message: messages.costPositive });
        }
        if (values.invoiceCost != null && (values.invoiceDiscount ?? 0) > values.invoiceCost) {
          context.addIssue({ code: "custom", path: ["invoiceDiscount"], message: messages.discountExceedsTotal });
        }
        if (paymentDetailsRequired && !values.paymentMethodId) {
          context.addIssue({
            code: "custom",
            path: ["paymentMethodId"],
            message: messages.paymentMethodRequired,
          });
        }
        if (
          values.invoiceCost != null &&
          values.amount != null &&
          values.amount > Math.max(0, values.invoiceCost - (values.invoiceDiscount ?? 0))
        ) {
          context.addIssue({
            code: "custom",
            path: ["amount"],
            message: messages.amountExceedsCost,
          });
        }
        if (values.includeSender && !values.senderId?.trim()) {
          context.addIssue({ code: "custom", path: ["senderId"], message: messages.senderRequired });
        }
        if (values.includeReceiver && !values.receiverId?.trim()) {
          context.addIssue({ code: "custom", path: ["receiverId"], message: messages.receiverRequired });
        }
        return;
      }

      if (values.transactionType === "PAYMENT") {
        const payableBalance = getInvoicePaymentBalancePreview(
          values.invoiceBalance,
          0,
          values.invoiceId,
          options.originalPayment,
        ).previousBalance;
        if (!values.invoiceId) {
          context.addIssue({ code: "custom", path: ["invoiceId"], message: messages.invoiceRequired });
        } else if (payableBalance != null && payableBalance <= 0) {
          context.addIssue({
            code: "custom",
            path: ["invoiceId"],
            message: messages.invoicePaidOff,
          });
        }
        if (!values.paymentMethodId) {
          context.addIssue({
            code: "custom",
            path: ["paymentMethodId"],
            message: messages.paymentMethodRequired,
          });
        }
        if (payableBalance != null && values.amount != null && values.amount > payableBalance) {
          context.addIssue({
            code: "custom",
            path: ["amount"],
            message: messages.amountExceedsBalance,
          });
        }
        return;
      }

      const invoiceRelated = ["DISCOUNT", "SURCHARGE"].includes(values.transactionType);
      if (invoiceRelated && !values.invoiceId) {
        context.addIssue({ code: "custom", path: ["invoiceId"], message: messages.invoiceRequired });
      }
      if (values.transactionType === "DISCOUNT" && values.amount != null) {
        const discountable = getDiscountableBalance(values.invoiceBalance, values.invoiceId, options.originalDiscount);
        if (discountable != null && getBalanceAfterDiscount(discountable, values.amount) < 0) {
          context.addIssue({ code: "custom", path: ["amount"], message: messages.discountExceedsBalance });
        }
      }
      if ((values.transactionType === "SALES" || expensePaidByMethod) && !values.paymentMethodId) {
        context.addIssue({
          code: "custom",
          path: ["paymentMethodId"],
          message: messages.paymentMethodRequired,
        });
      }

      const accountRelated = ["EXPENSE", "SALES", "TRANSFER", "LOAN"].includes(values.transactionType);
      if (accountRelated && !values.accountId) {
        context.addIssue({ code: "custom", path: ["accountId"], message: messages.accountRequired });
      }

      const sourceAccountRelated = ["EXPENSE", "TRANSFER", "LOAN"].includes(values.transactionType);
      if (values.transactionType === "EXPENSE" &&
        (isFixedCashTransactionType(values.transactionType) || !requiresBankAccount(values.paymentMethodName)) &&
        values.sourceAccountId != null && isInvalidCashExpenseSource(values.sourceAccountId, values.sourceAccountType)) {
        context.addIssue({ code: "custom", path: ["sourceAccountId"], message: "accounting.dailyIncome.errors.cashExpenseSourceInvalid" });
      }
      if (sourceAccountRelated && !values.sourceAccountId) {
        context.addIssue({
          code: "custom",
          path: ["sourceAccountId"],
          message: messages.sourceAccountRequired,
        });
      }

      if (values.transactionType === "TRANSFER" && values.accountId && values.accountId === values.sourceAccountId) {
        context.addIssue({
          code: "custom",
          path: ["accountId"],
          message: messages.transferSameAccount ?? "Choose a different account to transfer to.",
        });
      }
    });
}

const defaultStatementMessages: DailyIncomeStatementSchemaMessages = {
  dateRequired: "Date is required.",
  branchRequired: "Branch is required.",
  currencyRequired: "Currency is required.",
  rateNonNegative: "Rate cannot be negative.",
};

const defaultJournalMessages: DailyIncomeJournalSchemaMessages = {
  amountRequired: "Amount is required.",
  amountNonNegative: "Amount cannot be negative.",
  amountPositive: "Amount must be greater than zero.",
  refNumberTooLong: "Reference number is too long.",
  refNumberRequired: "Enter a reference number, or choose system generated.",
  descriptionTooLong: "Description is too long.",
  costPositive: "Cost must be greater than zero.",
  discountNonNegative: "Discount cannot be negative.",
  discountExceedsTotal: "Discount cannot exceed the total.",
  discountExceedsBalance: "Discount cannot exceed the invoice balance.",
  checkNumberRequired: "Check number is required.",
  bankAccountRequired: "Select a bank account for this payment method.",
  employeeRequired: "Select an employee or a daily route.",
  invoiceRequired: "Invoice is required.",
  paymentMethodRequired: "Payment method is required.",
  amountExceedsCost: "Amount cannot exceed cost.",
  senderRequired: "Sender client is required.",
  receiverRequired: "Receiver client is required.",
  amountExceedsBalance: "Amount cannot exceed the invoice balance.",
  invoicePaidOff: "This invoice is paid off. Verify the invoice number or select a different one.",
  accountRequired: "Account is required.",
  sourceAccountRequired: "Source account is required.",
  inventoryRequired: "Select received or dispatched.",
  inventoryItemRequired: "Item is required.",
  inventoryQuantityRequired: "Quantity must be greater than zero.",
  inventoryPriceRequired: "Enter a unit price or total.",
  supplierRequired: "Supplier is required.",
  supervisorRequired: "Select the daily-route supervisor responsible for this transaction.",
  inventoryHoldersRequired: "Select a vehicle or at least one employee responsible for this inventory.",
};

export const dailyIncomeStatementSchema = createDailyIncomeStatementSchema(defaultStatementMessages);
export const dailyIncomeJournalSchema = createDailyIncomeJournalSchema(defaultJournalMessages);

export { createChartAccountSchema } from "@/lib/accounting/chart-accounts/schemas/chart-account.schema";
